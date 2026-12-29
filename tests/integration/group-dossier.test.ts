import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import * as assignments from "@/app/api/operations/assignments/route";
import * as departure from "@/app/api/operations/departures/[id]/route";
import * as actuals from "@/app/api/operations/departures/[id]/actuals/route";
import * as flights from "@/app/api/operations/departures/[id]/flights/route";
import * as incomes from "@/app/api/operations/departures/[id]/incomes/route";
import * as invoices from "@/app/api/operations/departures/[id]/invoices/route";
import * as sheet from "@/app/api/operations/departures/[id]/sheet/route";
import * as orders from "@/app/api/service-orders/route";
import * as passengers from "@/app/api/bookings/[id]/passengers/route";
import * as expense from "@/app/api/finance/expenses/[id]/route";
import * as advances from "@/app/api/finance/advances/route";
import * as advance from "@/app/api/finance/advances/[id]/route";
import * as settlement from "@/app/api/finance/settlement/route";
import * as overview from "@/app/api/finance/overview/route";
import * as company from "@/app/api/settings/company/route";
import * as guides from "@/app/api/guides/route";
import * as guideRoute from "@/app/api/guides/[id]/route";
import {
  call,
  day,
  makeBooking,
  makeGuide,
  makeSupplier,
  makeUser,
  ok,
  refused,
  shiftDeparture,
  uid,
  type TestUser,
} from "./helpers";

let admin: TestUser, sales: TestUser, opsMgr: TestUser, opsStaff: TestUser;
let accountant: TestUser, guideUser: TestUser, otherGuide: TestUser;

beforeAll(async () => {
  admin = await makeUser("SUPER_ADMIN", "ADMIN");
  sales = await makeUser("SALES_STAFF");
  opsMgr = await makeUser("OPS_MGR", "OPS");
  opsStaff = await makeUser("OPS_STAFF", "OPS");
  accountant = await makeUser("ACCOUNTANT", "ADMIN");
  guideUser = await makeUser("GUIDE", "OPS");
  otherGuide = await makeUser("GUIDE", "OPS");
});

const dossier = async (as: TestUser, id: string) => ok(await call(departure.GET, { as, id }));

async function makeOrder(dep: string, over: object) {
  const supplier = await makeSupplier();
  return ok(
    await call(orders.POST, {
      as: opsMgr,
      body: {
        departureId: dep,
        supplierId: supplier.id,
        serviceCategory: "HOTEL",
        serviceDateFrom: day(10),
        serviceDateTo: day(12),
        quantity: 1,
        unitCostOriginal: 1_000_000,
        ...over,
      },
    })
  ).order;
}

describe("group dossier", () => {
  it("runs a group from the order to the closed books", async () => {
    const b = await makeBooking(sales, { totalAmountOriginal: 50_000_000 });
    const id = b.departureId!;
    const guide = await makeGuide(guideUser.userId);
    ok(await call(assignments.POST, { as: opsMgr, body: { type: "GUIDE", departureId: id, guideId: guide.id } }));

    const hotel = await makeOrder(id, { quantity: 5, nights: 2, serviceName: "Phòng Deluxe" });
    expect(Number(hotel.plannedCostVnd)).toBe(10_000_000);
    const lunch = await makeOrder(id, {
      serviceCategory: "RESTAURANT",
      quantity: 10,
      unitCostOriginal: 200_000,
      payer: "GUIDE",
      mealType: "LUNCH",
      menu: "Cơm\nCanh",
    });

    ok(
      await call(incomes.POST, {
        as: accountant,
        id,
        body: { incomeType: "TIP", quantity: 30, unitAmount: 150, currencyCode: "TWD", exchangeRate: 800, collectedByGuide: true },
      })
    );
    const a = ok(
      await call(advances.POST, { as: accountant, body: { departureId: id, guideId: guide.id, issuedAmountVnd: 1_000_000 } })
    ).advance;

    const plan = await dossier(accountant, id);
    expect(plan.settlement).toMatchObject({ plannedCostVnd: 15_000_000, actualCostVnd: 0, missingActual: 3 });
    expect(plan.guideBalance.balanceVnd).toBe(4_600_000);

    type Line = { plannedExpenseId: string; plannedVnd: number; paidByGuide: boolean };
    const lines = plan.settlement.sections
      .flatMap((s: { lines: Line[] }) => s.lines)
      .map((l: Line) => ({
        plannedExpenseId: l.plannedExpenseId,
        originalAmount: l.plannedVnd,
        paidByGuide: l.paidByGuide,
      }));
    ok(await call(actuals.POST, { as: accountant, id, body: { lines } }));
    refused(await call(actuals.POST, { as: accountant, id, body: { lines } }), 409);

    // Only what the company pays is a debt to the supplier.
    const debts = await prisma.supplierPayable.findMany({ where: { departureId: id } });
    expect(debts.map((x) => Number(x.outstandingVnd))).toEqual([10_000_000]);
    refused(
      await call(orders.PATCH, { as: opsMgr, method: "PATCH", body: { id: lunch.id, status: "CANCELLED" } }),
      409
    );

    const settle = (body: object) =>
      call(advance.PATCH, {
        as: accountant,
        id: a.id,
        method: "PATCH",
        body: { spentAmountVnd: 2_000_000, collectedAmountVnd: 3_600_000, incurredDate: day(0), ...body },
      });
    refused(await settle({}), 409);
    expect(Number(ok(await settle({ createExpense: false })).advance.returnedAmountVnd)).toBe(2_600_000);

    const done = await dossier(accountant, id);
    expect(done.settlement).toMatchObject({
      actualCostVnd: 15_000_000,
      revenueVnd: 53_600_000,
      grossProfitVnd: 38_600_000,
      missingActual: 0,
    });
    const meal = await prisma.expense.findFirstOrThrow({
      where: { serviceOrderId: lunch.id, expenseStage: "ACTUAL" },
    });
    refused(await call(expense.DELETE, { as: accountant, id: meal.id, method: "DELETE" }), 409);

    await shiftDeparture(id, -5, -3);
    await prisma.departure.update({ where: { id }, data: { status: "COMPLETED" } });
    const close = (acknowledgeWarnings = false) =>
      call(settlement.POST, { as: accountant, body: { departureId: id, acknowledgeWarnings } });
    expect(refused(await close(), 409)).toContain("1 dịch vụ công ty thanh toán chưa có hóa đơn");
    const invoice = {
      category: "HOTEL",
      description: "Tiền phòng",
      sellerName: `Khách sạn ${uid()}`,
      invoiceNo: "123",
      invoiceDate: day(-3),
      netAmountVnd: 9_259_259,
      vatAmountVnd: 740_741,
      serviceOrderId: hotel.id,
    };
    const saved = ok(await call(invoices.POST, { as: accountant, id, body: invoice })).invoice;
    expect(Number(saved.totalVnd)).toBe(10_000_000);
    refused(await call(invoices.POST, { as: accountant, id, body: invoice }), 409);
    const warning = refused(await close(), 409);
    expect(warning).not.toContain("hóa đơn");
    expect(warning).not.toContain("HDV");
    ok(await close(true));

    refused(await call(invoices.DELETE, { as: accountant, id, method: "DELETE", query: `?invoiceId=${saved.id}` }), 409);
    const books = ok(await call(overview.GET, { as: accountant })).settlements;
    expect(books.find((x: { id: string }) => x.id === id).actualProfitVnd).toBe(38_600_000);
  });

  it("lets a wrong real cost be removed and entered again", async () => {
    const id = (await makeBooking(sales)).departureId!;
    const order = await makeOrder(id, {});
    const planned = await prisma.expense.findFirstOrThrow({ where: { serviceOrderId: order.id } });
    const confirm = (paidByGuide: boolean) =>
      call(actuals.POST, {
        as: accountant,
        id,
        body: { lines: [{ plannedExpenseId: planned.id, originalAmount: 900_000, paidByGuide }] },
      });
    refused(await confirm(true), 409); // no guide yet
    ok(await confirm(false));
    const real = await prisma.expense.findFirstOrThrow({
      where: { serviceOrderId: order.id, expenseStage: "ACTUAL" },
    });
    refused(await call(expense.DELETE, { as: accountant, id: planned.id, method: "DELETE" }), 409);
    ok(await call(expense.DELETE, { as: accountant, id: real.id, method: "DELETE" }));
    expect(await prisma.supplierPayable.count({ where: { departureId: id } })).toBe(0);
    ok(await confirm(false));
  });

  it("shows each role only what it may see", async () => {
    const b = await makeBooking(sales, { departureDate: day(60), returnDate: day(62) });
    const id = b.departureId!;
    const guide = await prisma.guide.findFirstOrThrow({ where: { userId: guideUser.userId } });
    await prisma.guide.update({ where: { id: guide.id }, data: { idCardNumber: "001000000001" } });
    ok(await call(assignments.POST, { as: opsMgr, body: { type: "GUIDE", departureId: id, guideId: guide.id } }));
    await makeOrder(id, { unitCostOriginal: 7_777_777 });
    await makeOrder(id, { unitCostOriginal: 3_333_333, payer: "GUIDE" });

    refused(await call(departure.GET, { as: opsStaff, id }), 404);
    refused(await call(departure.GET, { as: otherGuide, id }), 404);
    ok(await call(departure.PATCH, { as: opsMgr, id, method: "PATCH", body: { opsStaffId: opsStaff.employeeId } }));
    const staff = await dossier(opsStaff, id);
    expect(staff.settlement.plannedCostVnd).toBeGreaterThan(0);
    expect(staff.settlement.grossProfitVnd).toBeNull();
    expect(staff.departure.bookings[0].totalAmountVnd).toBeUndefined();

    const seller = JSON.stringify(await dossier(sales, id));
    expect(seller).not.toMatch(/7777777|3333333|001000000001/);
    const own = await dossier(guideUser, id);
    expect(own.settlement).toBeNull();
    expect(own.guideLines).toHaveLength(1);
    expect(JSON.stringify(own)).not.toMatch(/7777777|50000000/);
    const reader = await makeUser("READ_ONLY", "OPS");
    expect(JSON.stringify(ok(await call(guides.GET, { as: reader })))).not.toContain("001000000001");
    refused(await call(incomes.POST, { as: sales, id, body: {} }), 403);
    refused(await call(sheet.PATCH, { as: guideUser, id, method: "PATCH", body: { days: [] } }), 403);
  });

  it("keeps the company's own code, the flights and the program", async () => {
    const [x, y] = [await makeBooking(sales), await makeBooking(sales)];
    const id = x.departureId!;
    const code = `AB_HAN_${uid()}`;
    const rename = (dep: string, body: object) =>
      call(departure.PATCH, { as: opsMgr, id: dep, method: "PATCH", body });
    ok(await rename(id, { code: code.toLowerCase(), partnerSharePercent: 50 }));
    refused(await rename(y.departureId!, { code }), 409);
    refused(await rename(id, { code: "mã đoàn" }), 400);

    const flight = {
      direction: "ARRIVAL",
      airline: "Test Air",
      flightNumber: "xx123",
      airportCode: "TPE",
      arrivalAirport: "HAN",
      flightDate: day(10),
      departureTime: "08:15",
      arrivalTime: "10:20",
    };
    refused(await call(flights.POST, { as: opsMgr, id, body: { ...flight, arrivalTime: "25:00" } }), 400);
    const saved = ok(await call(flights.POST, { as: opsMgr, id, body: flight })).flight;
    ok(
      await call(sheet.PATCH, {
        as: opsMgr,
        id,
        method: "PATCH",
        body: { days: [{ title: "Hà Nội", program: "Đón đoàn", titleZh: "河內" }], generalNotes: "Mang bảng tên" },
      })
    );
    const d = await dossier(opsMgr, id);
    expect(d.departure.code).toBe(code);
    expect(d.partnerSharePercent).toBe(50);
    expect(d.departure.flightDetails[0]).toMatchObject({ flightNumber: "XX123", arrivalTime: "10:20" });
    expect(d.departure.flightDetails[0].flightDatetime).toContain("T08:15");
    expect(d.schedule).toHaveLength(3);
    expect(d.schedule[0].titleZh).toBe("河內");
    expect(d.generalNotes).toBe("Mang bảng tên");
    ok(await call(flights.DELETE, { as: opsMgr, id, method: "DELETE", query: `?flightId=${saved.id}` }));
  });
});

describe("passenger list", () => {
  const guest = (n: number, over = {}) => ({
    fullName: `Khách ${n}`,
    passportName: `GUEST ${n}`,
    idCardOrPassport: `T${1000 + n}`,
    roomLabel: `TWN ${Math.ceil(n / 2)}`,
    ...over,
  });

  it("imports, replaces and edits the list and keeps the rooms in step", async () => {
    const b = await makeBooking(sales, { adultCount: 4 });
    const send = (body: object) => call(passengers.POST, { as: sales, id: b.id, body });
    const list = () =>
      prisma.bookingPassenger.findMany({
        where: { bookingId: b.id },
        include: { passenger: true },
        orderBy: { passenger: { createdAt: "asc" } },
      });
    ok(await send({ passengers: [1, 2, 3, 4].map((n) => guest(n)) }));
    expect((await list()).map((p) => p.passenger.fullName)).toEqual(["Khách 1", "Khách 2", "Khách 3", "Khách 4"]);
    expect(await prisma.roomAllocation.count({ where: { bookingId: b.id } })).toBe(2);

    refused(await send(guest(5)), 409);
    refused(await send({ replace: true, passengers: [guest(1), guest(1)] }), 409);
    expect(await list()).toHaveLength(4); // a refused list changes nothing
    ok(await send({ replace: true, passengers: [guest(1), guest(2), guest(3, { passengerType: "TOUR_LEADER" })] }));

    const third = (await list())[2];
    ok(
      await call(passengers.PATCH, {
        as: sales,
        id: b.id,
        method: "PATCH",
        body: { ...guest(3), id: third.id, roomLabel: "sgl 1", dateOfBirth: "1970-02-03" },
      })
    );
    const rooms = await prisma.roomAllocation.findMany({ where: { bookingId: b.id } });
    expect(rooms.map((r) => r.roomType).sort()).toEqual(["SGL", "TWN"]);
    const other = await makeUser("SALES_STAFF", "SALES_INB");
    const remove = (as: TestUser) =>
      call(passengers.DELETE, { as, id: b.id, method: "DELETE", query: `?passengerId=${third.id}` });
    refused(await remove(other), 403);
    ok(await remove(sales));
    expect(await list()).toHaveLength(2);
    expect(await prisma.passenger.count({ where: { id: third.passengerId } })).toBe(0);
  });
});

describe("company and guide details", () => {
  it("saves the company profile for those who may change settings", async () => {
    refused(await call(company.PATCH, { as: opsMgr, method: "PATCH", body: { legalName: "X" } }), 403);
    ok(await call(company.PATCH, { as: admin, method: "PATCH", body: { legalName: "Công ty thử nghiệm" } }));
    expect(ok(await call(company.GET, { as: admin })).company.legalName).toBe("Công ty thử nghiệm");
  });

  it("refuses an ID number with a missing digit and clears an empty date", async () => {
    const guide = await makeGuide();
    const patch = (body: object) => call(guideRoute.PATCH, { as: opsMgr, id: guide.id, method: "PATCH", body });
    refused(await patch({ idCardNumber: "00100000001" }), 400);
    ok(await patch({ idCardNumber: "001000000001", dateOfBirth: "1990-05-06", foreignName: "阮" }));
    ok(await patch({ dateOfBirth: "" }));
    const saved = await prisma.guide.findUniqueOrThrow({ where: { id: guide.id } });
    expect(saved).toMatchObject({ idCardNumber: "001000000001", dateOfBirth: null, foreignName: "阮" });
  });
});
