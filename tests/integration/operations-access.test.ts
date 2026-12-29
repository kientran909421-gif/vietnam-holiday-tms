import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { RBAC_MATRIX } from "@/lib/auth/rbac";
import { hashPassword } from "@/lib/auth/password";
import * as assignments from "@/app/api/operations/assignments/route";
import * as departures from "@/app/api/operations/departures/route";
import * as departure from "@/app/api/operations/departures/[id]/route";
import * as departureStatus from "@/app/api/operations/departures/[id]/status/route";
import * as orders from "@/app/api/service-orders/route";
import * as quotations from "@/app/api/quotations/route";
import * as versions from "@/app/api/quotations/[id]/versions/route";
import * as approve from "@/app/api/quotations/[id]/approve/route";
import * as convert from "@/app/api/quotations/[id]/convert/route";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import * as agents from "@/app/api/agents/route";
import * as agent from "@/app/api/agents/[id]/route";
import * as suppliers from "@/app/api/suppliers/route";
import * as supplier from "@/app/api/suppliers/[id]/route";
import * as guides from "@/app/api/guides/route";
import * as guideRoute from "@/app/api/guides/[id]/route";
import * as vehicles from "@/app/api/vehicles/route";
import * as vehicleRoute from "@/app/api/vehicles/[id]/route";
import * as tours from "@/app/api/tours/route";
import * as tourRoute from "@/app/api/tours/[id]/route";
import * as tasks from "@/app/api/tasks/route";
import * as documents from "@/app/api/documents/route";
import * as dashboard from "@/app/api/dashboard/route";
import * as analytics from "@/app/api/reports/analytics/route";
import * as search from "@/app/api/search/route";
import * as notifications from "@/app/api/notifications/route";
import * as login from "@/app/api/auth/login/route";
import * as logoutRoute from "@/app/api/auth/logout/route";
import * as changePassword from "@/app/api/auth/change-password/route";
import * as resetPassword from "@/app/api/settings/users/reset-password/route";
import {
  call,
  day,
  logout,
  makeBooking,
  makeCustomer,
  makeGuide,
  makeSupplier,
  makeTour,
  makeUser,
  makeVehicle,
  ok,
  plannedTotal,
  refused,
  uid,
  type TestUser,
} from "./helpers";

let admin: TestUser, salesMgr: TestUser, sales: TestUser, otherSales: TestUser;
let opsMgr: TestUser, opsStaff: TestUser, guideUser: TestUser;

beforeAll(async () => {
  admin = await makeUser("SUPER_ADMIN", "ADMIN");
  salesMgr = await makeUser("SALES_MGR");
  sales = await makeUser("SALES_STAFF");
  otherSales = await makeUser("SALES_STAFF", "SALES_INB");
  opsMgr = await makeUser("OPS_MGR", "OPS");
  opsStaff = await makeUser("OPS_STAFF", "OPS");
  guideUser = await makeUser("GUIDE", "OPS");
});

const assign = (body: object, as = opsMgr) => call(assignments.POST, { as, body });

function quote(tourId: string, customerId: string, over = {}) {
  return {
    title: "Báo giá thử nghiệm",
    businessLine: "DOMESTIC",
    tourId,
    customerId,
    departureDate: day(20),
    returnDate: day(22),
    validUntil: day(0),
    currencyCode: "VND",
    exchangeRate: 1,
    pricingMode: "MARKUP",
    targetProfitPercent: 20,
    payingPax: 10,
    focPax: 0,
    items: [
      {
        category: "HOTEL",
        description: "Khách sạn",
        costBasis: "PER_GROUP",
        quantity: 1,
        unitCostOriginal: 10_000_000,
        currencyCode: "VND",
        exchangeRate: 1,
      },
      {
        category: "TRANSPORT",
        description: "Xe",
        costBasis: "PER_GROUP",
        quantity: 1,
        unitCostOriginal: 6_000_000,
        currencyCode: "VND",
        exchangeRate: 1,
      },
    ],
    ...over,
  };
}

describe("dispatch", () => {
  it("adds up several guides and vehicles and removes only the cost of the one taken off", async () => {
    const b = await makeBooking(sales, { adultCount: 35 });
    const dep = b.departureId!;
    const [g1, g2, v1, v2] = await Promise.all([
      makeGuide(),
      makeGuide(),
      makeVehicle(16),
      makeVehicle(29),
    ]);
    const first = ok(await assign({ type: "GUIDE", departureId: dep, guideId: g1.id }));
    ok(await assign({ type: "GUIDE", departureId: dep, guideId: g2.id }));
    expect(await plannedTotal(dep)).toBe(6_000_000);
    expect(ok(await assign({ type: "VEHICLE", departureId: dep, vehicleId: v1.id })).warning).toContain("16");
    expect(ok(await assign({ type: "VEHICLE", departureId: dep, vehicleId: v2.id })).warning).toBeNull();
    expect(await plannedTotal(dep)).toBe(18_000_000);
    ok(
      await call(assignments.DELETE, {
        as: opsMgr,
        method: "DELETE",
        query: `?type=GUIDE&id=${first.assignment.id}`,
      })
    );
    expect(await plannedTotal(dep)).toBe(15_000_000);
  });

  it("never sends one guide to two overlapping tours", async () => {
    const guide = await makeGuide();
    const [a, b] = [await makeBooking(sales), await makeBooking(sales)];
    const replies = await Promise.all(
      [a, b].map((x) => assign({ type: "GUIDE", departureId: x.departureId, guideId: guide.id }))
    );
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("hands a departure to a staff member, who then sees only that one", async () => {
    const [mine, other] = [await makeBooking(sales), await makeBooking(sales)];
    const patch = (as: TestUser, opsStaffId: string) =>
      call(departure.PATCH, { as, id: mine.departureId!, method: "PATCH", body: { opsStaffId } });
    refused(await patch(opsStaff, opsStaff.employeeId), 403);
    refused(await patch(opsMgr, sales.employeeId), 400);
    ok(await patch(opsMgr, opsStaff.employeeId));
    const list = ok(await call(departures.GET, { as: opsStaff }));
    const ids = list.departures.map((d: { id: string }) => d.id);
    expect(ids).toContain(mine.departureId);
    expect(ids).not.toContain(other.departureId);
    const guide = await makeGuide();
    refused(
      await assign({ type: "GUIDE", departureId: other.departureId, guideId: guide.id }, opsStaff),
      403
    );
  });

  it("does not cancel a departure that still has travellers", async () => {
    const b = await makeBooking(sales);
    refused(
      await call(departureStatus.PATCH, {
        as: opsMgr,
        id: b.departureId!,
        method: "PATCH",
        body: { status: "CANCELLED" },
      }),
      409
    );
  });
});

describe("quotations and service orders", () => {
  it("goes from draft to booking, uses the budget step by step and gives it back", async () => {
    const tour = await makeTour();
    const client = await makeCustomer(sales);
    const q = ok(
      await call(quotations.POST, { as: sales, body: quote(tour.id, client.id) })
    ).quotation;
    const act = (as: TestUser, action: string) =>
      call(approve.POST, { as, id: q.id, body: { action, reason: "kiểm thử" } });

    refused(await call(convert.POST, { as: sales, id: q.id, body: {} }), 400);
    ok(await act(sales, "SUBMIT"));
    refused(await act(sales, "APPROVE"), 403);
    ok(await act(salesMgr, "APPROVE"));

    // Editing after approval must send it back for approval.
    ok(
      await call(versions.POST, { as: sales, id: q.id, body: quote(tour.id, client.id, {
          payingPax: 12,
          agentDetails: { singleSupplement: 81, days: [{ title: "河內", program: "接機" }] },
        }) })
    );
    refused(await call(convert.POST, { as: sales, id: q.id, body: {} }), 400);
    ok(await act(sales, "SUBMIT"));
    ok(await act(salesMgr, "APPROVE"));
    // Valid until today: still convertible for the whole day in Vietnam.
    ok(await call(convert.POST, { as: sales, id: q.id, body: {} }));

    const b = await prisma.booking.findFirstOrThrow({ where: { quotationId: q.id } });
    const dep = b.departureId!;
    expect(b.totalPax).toBe(12);
    const sheet = await prisma.operationSheet.findUniqueOrThrow({ where: { departureId: dep } });
    expect(sheet.dailyScheduleSnapshot).toMatchObject([{ titleZh: "河內", programZh: "接機" }]);
    expect(await plannedTotal(dep)).toBe(16_000_000);

    const hotel = await makeSupplier();
    const order = (unitCostOriginal: number) =>
      call(orders.POST, {
        as: opsMgr,
        body: {
          departureId: dep,
          bookingId: b.id,
          supplierId: hotel.id,
          serviceCategory: "HOTEL",
          serviceDateFrom: day(20),
          serviceDateTo: day(21),
          quantity: 1,
          unitCostOriginal,
        },
      });
    const first = ok(await order(4_000_000)).order;
    expect(first.bookingId).toBe(b.id);
    expect(await plannedTotal(dep)).toBe(16_000_000);
    ok(await order(7_000_000));
    expect(await plannedTotal(dep)).toBe(17_000_000);

    const patch = (status: string) =>
      call(orders.PATCH, { as: opsMgr, method: "PATCH", body: { id: first.id, status } });
    refused(await patch("COMPLETED"), 409);
    ok(await patch("CANCELLED"));
    refused(await patch("CONFIRMED"), 409);
    expect(await plannedTotal(dep)).toBe(17_000_000);
  });

  it("refuses an expired quotation", async () => {
    const tour = await makeTour();
    const client = await makeCustomer(sales);
    const q = ok(
      await call(quotations.POST, { as: sales, body: quote(tour.id, client.id) })
    ).quotation;
    await prisma.quotation.update({
      where: { id: q.id },
      data: { status: "APPROVED", validUntil: new Date(`${day(-1)}T00:00:00Z`) },
    });
    refused(await call(convert.POST, { as: sales, id: q.id, body: {} }), 400);
  });
});

describe("data scope", () => {
  it("keeps other people's records out of every list", async () => {
    const b = await makeBooking(sales);
    const has = (list: Array<{ id: string }>, id: string | null) => list.some((x) => x.id === id);
    const customersSeen = ok(await call(customers.GET, { as: otherSales })).customers;
    expect(has(customersSeen, b.customerId)).toBe(false);
    const quoteLookups = ok(await call(quotations.GET, { as: otherSales })).customers;
    expect(has(quoteLookups, b.customerId)).toBe(false);
    const deps = ok(await call(departures.GET, { as: otherSales })).departures;
    expect(has(deps, b.departureId)).toBe(false);
    const found = ok(await call(search.GET, { as: otherSales, query: `?q=${b.code}` }));
    expect(JSON.stringify(found)).not.toContain(b.id);
    const mine = ok(await call(search.GET, { as: sales, query: `?q=${b.code}` }));
    expect(JSON.stringify(mine)).toContain(b.id);
    expect(ok(await call(suppliers.GET, { as: otherSales })).serviceOrders).toBeUndefined();
    const people = ok(await call(tasks.GET, { as: otherSales })).employees;
    expect(people.map((e: { id: string }) => e.id)).toEqual([otherSales.employeeId]);
  });

  it("shows a guide only assigned departures, without prices", async () => {
    const guide = await makeGuide(guideUser.userId);
    const b = await makeBooking(sales, { departureDate: day(40), returnDate: day(41) });
    const before = ok(await call(departures.GET, { as: guideUser }));
    expect(before.departures).toHaveLength(0);
    ok(await assign({ type: "GUIDE", departureId: b.departureId, guideId: guide.id }));
    const after = ok(await call(departures.GET, { as: guideUser }));
    expect(after.departures).toHaveLength(1);
    expect(JSON.stringify(after.departures)).not.toMatch(/plannedCostVnd|totalFeeVnd/);
    expect(ok(await call(guides.GET, { as: guideUser })).guides).toHaveLength(1);
  });

  it("ties documents to the record they belong to", async () => {
    const b = await makeBooking(sales);
    const body = {
      title: "Hợp đồng",
      category: "CONTRACT",
      entityType: "Booking",
      entityId: b.id,
      fileName: "hop-dong.pdf",
      fileUrl: "https://files.example.test/hop-dong.pdf",
      fileSizeBytes: 1000,
      mimeType: "application/pdf",
    };
    refused(await call(documents.POST, { as: otherSales, body }), 403);
    const doc = ok(await call(documents.POST, { as: sales, body })).document;
    const ids = async (as: TestUser) =>
      ok(await call(documents.GET, { as })).documents.map((d: { id: string }) => d.id);
    expect(await ids(sales)).toContain(doc.id);
    expect(await ids(otherSales)).not.toContain(doc.id);
  });

  it("answers every role on every list without a server error", async () => {
    const gets = {
      dashboard, analytics, customers, agents, tours, quotations, departures, orders, guides,
      vehicles, suppliers, tasks, documents, notifications,
    };
    for (const role of Object.keys(RBAC_MATRIX) as Array<keyof typeof RBAC_MATRIX>) {
      const user = await makeUser(role, "OPS");
      for (const [name, route] of Object.entries(gets)) {
        const reply = await call(route.GET, { as: user });
        expect([200, 403], `${role} ${name}: ${JSON.stringify(reply.body.error)}`).toContain(reply.status);
      }
    }
    const own = ok(await call(dashboard.GET, { as: sales, query: `?from=${day(-30)}&to=${day(60)}` }));
    expect(JSON.stringify(own)).toContain('"actualCost":null');
  });
});

describe("editing records", () => {
  it("updates each kind of record and respects who owns it", async () => {
    const patch = (route: { PATCH: Parameters<typeof call>[0] }, as: TestUser, id: string, body: object) =>
      call(route.PATCH, { as, id, method: "PATCH", body });
    const client = await makeCustomer(sales);
    refused(await patch(customer, otherSales, client.id, { fullName: "Đổi tên" }), 403);
    ok(await patch(customer, sales, client.id, { fullName: "Tên mới", email: "" }));
    refused(await patch(customer, sales, client.id, { assignedSalesId: otherSales.employeeId }), 403);

    const ag = ok(
      await call(agents.POST, {
        as: salesMgr,
        body: { companyName: `Agent ${uid()}`, country: "Korea", market: "SOUTH_KOREA", contactName: "Kim" },
      })
    ).agent;
    ok(await patch(agent, salesMgr, ag.id, { creditLimitVnd: 1_000_000, contactPhone: "123" }));
    const saved = await prisma.travelAgent.findUniqueOrThrow({
      where: { id: ag.id },
      include: { contacts: true },
    });
    expect(Number(saved.creditLimitVnd)).toBe(1_000_000);
    expect(saved.contacts[0]).toMatchObject({ fullName: "Kim", phone: "123" });

    ok(await patch(supplier, opsMgr, (await makeSupplier()).id, { isActive: false }));
    ok(
      await patch(guideRoute, opsMgr, (await makeGuide()).id, {
        status: "INACTIVE",
        languages: [{ languageCode: "en", proficiency: "FLUENT" }],
      })
    );
    const linked = await makeGuide();
    const guideUser = await makeUser("GUIDE", "OPS");
    const link = { loginEmail: guideUser.email };
    refused(await patch(guideRoute, opsMgr, linked.id, link), 403);
    refused(await patch(guideRoute, admin, linked.id, { loginEmail: opsMgr.email }), 400);
    ok(await patch(guideRoute, admin, linked.id, link));
    refused(await patch(guideRoute, admin, (await makeGuide()).id, link), 409);
    ok(await patch(guideRoute, opsMgr, linked.id, { phone: "0900000009" }));
    const savedGuide = await prisma.guide.findUniqueOrThrow({ where: { id: linked.id } });
    expect(savedGuide).toMatchObject({ userId: guideUser.userId, guideType: linked.guideType });
    ok(await patch(vehicleRoute, opsMgr, (await makeVehicle(16)).id, { status: "MAINTENANCE" }));
    const tour = await makeTour();
    refused(await patch(tourRoute, opsMgr, tour.id, { minPax: 50, maxPax: 10 }), 400);
    ok(
      await patch(tourRoute, opsMgr, tour.id, {
        name: "Tên tour mới",
        itineraryDays: [{ dayNumber: 1, title: "Ngày 1" }],
      })
    );
    const row = await prisma.tour.findUniqueOrThrow({ where: { id: tour.id }, include: { versions: true } });
    expect(row.name).toBe("Tên tour mới");
    // Fields left out of the request keep their value instead of going back to a default.
    expect(row.maxPax).toBe(40);
    expect(row.status).toBe("ACTIVE");
    expect(row.versions).toHaveLength(1);
  });
});

describe("accounts", () => {
  it("logs in, changes the password and revokes old sessions", async () => {
    const [oldPw, newPw] = [`Aa1-${uid()}-${uid()}`, `Bb2-${uid()}-${uid()}`];
    const user = await makeUser("SALES_STAFF");
    await prisma.user.update({
      where: { id: user.userId },
      data: { passwordHash: await hashPassword(oldPw) },
    });
    const signIn = (password: string) => {
      logout();
      return call(login.POST, { body: { email: user.email, password } });
    };
    refused(await signIn("sai-mat-khau"), 401);
    ok(await signIn(oldPw));
    refused(
      await call(changePassword.POST, { body: { currentPassword: "sai", newPassword: newPw } }),
      400
    );
    const jar = (globalThis as unknown as { testCookies: Map<string, string> }).testCookies;
    const stolen = new Map(jar);
    ok(await call(changePassword.POST, { body: { currentPassword: oldPw, newPassword: newPw } }));
    ok(await call(customers.GET));
    for (const [k, v] of stolen) jar.set(k, v);
    refused(await call(customers.GET), 401);

    refused(await signIn(oldPw), 401);
    ok(await signIn(newPw));
    const copy = new Map(jar);
    ok(await call(logoutRoute.POST, { method: "POST", body: {} }));
    for (const [k, v] of copy) jar.set(k, v);
    refused(await call(customers.GET), 401);

    ok(
      await call(resetPassword.POST, {
        as: admin,
        body: { userId: user.userId, newPassword: `Cc3-${uid()}-${uid()}` },
      })
    );
    refused(await signIn(newPw), 401);
  });
});
