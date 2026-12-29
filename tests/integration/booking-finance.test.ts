import { randomUUID } from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import * as bookingList from "@/app/api/bookings/route";
import * as bookingDetail from "@/app/api/bookings/[id]/route";
import * as passengers from "@/app/api/bookings/[id]/passengers/route";
import * as payments from "@/app/api/finance/payments/route";
import * as voidPayment from "@/app/api/finance/payments/[id]/void/route";
import * as refunds from "@/app/api/finance/refunds/route";
import * as refund from "@/app/api/finance/refunds/[id]/route";
import * as expenses from "@/app/api/finance/expenses/route";
import * as expense from "@/app/api/finance/expenses/[id]/route";
import * as payablePayments from "@/app/api/finance/payables/[id]/payments/route";
import * as advances from "@/app/api/finance/advances/route";
import * as advance from "@/app/api/finance/advances/[id]/route";
import * as rates from "@/app/api/finance/exchange-rates/route";
import * as actuals from "@/app/api/operations/departures/[id]/actuals/route";
import * as settlement from "@/app/api/finance/settlement/route";
import * as unlock from "@/app/api/finance/settlement/unlock/route";
import * as overview from "@/app/api/finance/overview/route";
import * as assignments from "@/app/api/operations/assignments/route";
import * as departureStatus from "@/app/api/operations/departures/[id]/status/route";
import {
  call,
  day,
  makeBooking,
  makeCustomer,
  makeGuide,
  makeSupplier,
  makeTour,
  makeUser,
  ok,
  pay,
  paymentBody,
  refused,
  shiftDeparture,
  type TestUser,
} from "./helpers";

let admin: TestUser, director: TestUser, sales: TestUser, otherSales: TestUser;
let accountant: TestUser, opsMgr: TestUser;

beforeAll(async () => {
  admin = await makeUser("SUPER_ADMIN", "ADMIN");
  director = await makeUser("DIRECTOR", "BOD");
  sales = await makeUser("SALES_STAFF");
  otherSales = await makeUser("SALES_STAFF");
  accountant = await makeUser("ACCOUNTANT", "FIN");
  opsMgr = await makeUser("OPS_MGR", "OPS");
});

const reload = (id: string) =>
  prisma.booking.findUniqueOrThrow({
    where: { id },
    include: { receivable: true, departure: true, refunds: true },
  });
const setStatus = (as: TestUser, id: string, status: string) =>
  call(bookingDetail.PATCH, { as, id, method: "PATCH", body: { status, reason: "kiểm thử" } });

describe("booking", () => {
  it("refuses statuses that must follow money or the tour", async () => {
    const b = await makeBooking(sales);
    for (const status of ["FULLY_PAID", "PARTIALLY_PAID", "REFUNDED", "OPERATING", "COMPLETED"]) {
      refused(await setStatus(sales, b.id, status), 409);
    }
    expect((await reload(b.id)).status).toBe("CONFIRMED");
  });

  it("shows a booking only inside the user's scope", async () => {
    const b = await makeBooking(sales);
    refused(await call(bookingDetail.GET, { as: otherSales, id: b.id }), 403);
    ok(await call(bookingDetail.GET, { as: accountant, id: b.id }));
    const list = ok(await call(bookingList.GET, { as: otherSales }));
    expect(list.bookings).toHaveLength(0);
    const own = ok(await call(bookingDetail.GET, { as: sales, id: b.id }));
    expect(own.financialSummary.plannedCostVnd).toBeNull();
  });

  it("does not let sales book for somebody else's customer", async () => {
    const customer = await makeCustomer(otherSales);
    const tour = await makeTour();
    refused(
      await call(bookingList.POST, {
        as: sales,
        body: {
          businessLine: "DOMESTIC",
          tourId: tour.id,
          customerId: customer.id,
          departureDate: day(5),
          returnDate: day(6),
          adultCount: 2,
          totalAmountOriginal: 1,
        },
      }),
      400
    );
  });

  it("never sells more seats than the departure has, even at the same moment", async () => {
    const tour = await makeTour({ maxPax: 20 });
    const first = await makeBooking(sales, { tourId: tour.id });
    const customer = await makeCustomer(sales);
    const body = {
      businessLine: "DOMESTIC",
      tourId: tour.id,
      customerId: customer.id,
      departureId: first.departureId,
      departureDate: day(10),
      returnDate: day(12),
      adultCount: 6,
      totalAmountOriginal: 1_000_000,
    };
    const replies = await Promise.all([1, 2, 3].map(() => call(bookingList.POST, { as: sales, body })));
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await reload(first.id)).departure?.bookedPax).toBe(16);
  });

  it("frees seats and debt on cancel and asks for a refund", async () => {
    const b = await makeBooking(sales);
    await pay(accountant, b.id, 20_000_000);
    ok(await setStatus(sales, b.id, "CANCELLED"));
    const after = await reload(b.id);
    expect(after.departure?.bookedPax).toBe(0);
    expect(after.departure?.status).toBe("CANCELLED");
    expect(Number(after.receivable?.outstandingVnd)).toBe(0);
    expect(after.refunds).toHaveLength(1);
    expect(Number(after.refunds[0].originalAmount)).toBe(20_000_000);
  });

  it("frees seats on delete and refuses to delete a paid booking", async () => {
    const free = await makeBooking(sales);
    ok(await call(bookingDetail.DELETE, { as: admin, id: free.id, method: "DELETE" }));
    const dep = await prisma.departure.findUniqueOrThrow({ where: { id: free.departureId! } });
    expect(dep.bookedPax).toBe(0);
    const paid = await makeBooking(sales);
    await pay(accountant, paid.id, 1_000_000);
    refused(await call(bookingDetail.DELETE, { as: admin, id: paid.id, method: "DELETE" }), 409);
  });

  it("keeps seats, total and debt consistent when edited", async () => {
    const b = await makeBooking(sales);
    await pay(accountant, b.id, 20_000_000);
    ok(
      await call(bookingDetail.PATCH, {
        as: sales,
        id: b.id,
        method: "PATCH",
        body: { reason: "thêm khách", adultCount: 12, totalAmountOriginal: 60_000_000 },
      })
    );
    const after = await reload(b.id);
    expect(after.departure?.bookedPax).toBe(12);
    expect(Number(after.receivable?.outstandingVnd)).toBe(40_000_000);
    refused(
      await call(bookingDetail.PATCH, {
        as: sales,
        id: b.id,
        method: "PATCH",
        body: { reason: "giảm giá", totalAmountOriginal: 10_000_000 },
      }),
      409
    );
  });

  it("limits the passenger list to the booked pax", async () => {
    const b = await makeBooking(sales, { adultCount: 1 });
    const body = { fullName: "Nguyễn Văn A", passengerType: "ADULT" };
    ok(await call(passengers.POST, { as: sales, id: b.id, body }));
    refused(await call(passengers.POST, { as: sales, id: b.id, body }), 409);
  });
});

describe("receipts and refunds", () => {
  it("records money once per key and sets the booking status itself", async () => {
    const b = await makeBooking(sales);
    const body = paymentBody(b.id, 20_000_000);
    ok(await call(payments.POST, { as: accountant, body }));
    ok(await call(payments.POST, { as: accountant, body }));
    expect(await prisma.payment.count({ where: { bookingId: b.id } })).toBe(1);
    expect((await reload(b.id)).status).toBe("PARTIALLY_PAID");
    await pay(accountant, b.id, 30_000_000);
    const after = await reload(b.id);
    expect(after.status).toBe("FULLY_PAID");
    expect(after.receivable?.status).toBe("PAID");
  });

  it("refuses a VND amount with a rate and a future date", async () => {
    const b = await makeBooking(sales);
    refused(
      await call(payments.POST, { as: accountant, body: paymentBody(b.id, 1, { exchangeRate: 25_000 }) }),
      400
    );
    refused(
      await call(payments.POST, { as: accountant, body: paymentBody(b.id, 1, { paymentDate: day(2) }) }),
      400
    );
  });

  it("voids a receipt and gives the debt back", async () => {
    const b = await makeBooking(sales);
    const p = await pay(accountant, b.id, 50_000_000);
    refused(await call(voidPayment.POST, { as: opsMgr, id: p.id, body: { reason: "nhập sai" } }), 403);
    ok(await call(voidPayment.POST, { as: accountant, id: p.id, body: { reason: "nhập sai" } }));
    const after = await reload(b.id);
    expect(after.status).toBe("CONFIRMED");
    expect(Number(after.receivable?.outstandingVnd)).toBe(50_000_000);
    refused(await call(voidPayment.POST, { as: accountant, id: p.id, body: { reason: "nhập sai" } }), 409);
  });

  it("takes a refund through approval and payout", async () => {
    const b = await makeBooking(sales);
    const p = await pay(accountant, b.id, 20_000_000);
    ok(await setStatus(sales, b.id, "CANCELLED"));
    const [r] = (await reload(b.id)).refunds;
    const act = (as: TestUser, body: object) =>
      call(refund.PATCH, { as, id: r.id, method: "PATCH", body });

    refused(await act(accountant, { action: "PAY", refundedAt: day(0) }), 409);
    refused(await act(director, { action: "APPROVE", cancellationFeeOriginal: 30_000_000 }), 400);
    ok(await act(director, { action: "APPROVE", cancellationFeeOriginal: 5_000_000 }));
    refused(await call(voidPayment.POST, { as: accountant, id: p.id, body: { reason: "nhập sai" } }), 409);
    refused(await act(director, { action: "PAY", refundedAt: day(0) }), 403);
    ok(await act(accountant, { action: "PAY", refundedAt: day(0) }));
    const after = await reload(b.id);
    expect(after.status).toBe("REFUNDED");
    expect(Number(after.refunds[0].vndAmount)).toBe(15_000_000);
    refused(await call(refunds.POST, { as: accountant, body: { bookingId: b.id, reason: "lần hai" } }), 409);
  });
});

describe("costs, payables and advances", () => {
  it("pays a supplier in parts, never more than owed, once per key", async () => {
    const b = await makeBooking(sales);
    const supplier = await makeSupplier();
    const created = ok(
      await call(expenses.POST, {
        as: accountant,
        body: {
          departureId: b.departureId,
          supplierId: supplier.id,
          category: "HOTEL",
          currencyCode: "usd",
          exchangeRate: 25_000,
          originalAmount: 100,
          incurredDate: day(0),
        },
      })
    ).expense;
    expect(created.currencyCode).toBe("USD");
    const payable = await prisma.supplierPayable.findFirstOrThrow({ where: { expenseId: created.id } });
    const body = {
      idempotencyKey: randomUUID(),
      originalAmount: 40,
      exchangeRate: 25_500,
      paymentDate: day(0),
    };
    const payOut = (over = {}) =>
      call(payablePayments.POST, { as: accountant, id: payable.id, body: { ...body, ...over } });
    ok(await payOut());
    ok(await payOut());
    refused(await payOut({ idempotencyKey: randomUUID(), originalAmount: 61 }), 409);
    let now = await prisma.supplierPayable.findUniqueOrThrow({ where: { id: payable.id } });
    expect(Number(now.outstandingOriginal)).toBe(60);
    expect(Number(now.outstandingVnd)).toBe(1_500_000);
    refused(await call(expense.DELETE, { as: accountant, id: created.id, method: "DELETE" }), 409);
    ok(await payOut({ idempotencyKey: randomUUID(), originalAmount: 60 }));
    now = await prisma.supplierPayable.findUniqueOrThrow({ where: { id: payable.id } });
    expect(now.status).toBe("PAID");
  });

  it("deletes an unpaid cost and saves a new exchange rate", async () => {
    const b = await makeBooking(sales);
    const created = ok(
      await call(expenses.POST, {
        as: accountant,
        body: { departureId: b.departureId, category: "RESTAURANT", originalAmount: 5, incurredDate: day(0) },
      })
    ).expense;
    ok(await call(expense.DELETE, { as: accountant, id: created.id, method: "DELETE" }));
    ok(
      await call(rates.POST, {
        as: accountant,
        body: { fromCurrency: "usd", buyRate: 25_200, sellRate: 25_600 },
      })
    );
  });
});

describe("settlement", () => {
  it("closes the books only when the tour is really finished, and can reopen them", async () => {
    const b = await makeBooking(sales);
    const dep = b.departureId!;
    const guide = await makeGuide();
    const settle = (as: TestUser, over = {}) =>
      call(settlement.POST, { as, body: { departureId: dep, ...over } });
    const move = (status: string) =>
      call(departureStatus.PATCH, { as: opsMgr, id: dep, method: "PATCH", body: { status } });

    refused(await settle(accountant), 409);
    ok(
      await call(assignments.POST, {
        as: opsMgr,
        body: { type: "GUIDE", departureId: dep, guideId: guide.id },
      })
    );
    const adv = ok(
      await call(advances.POST, {
        as: accountant,
        body: { departureId: dep, guideId: guide.id, issuedAmountVnd: 10_000_000 },
      })
    ).advance;

    refused(await move("SETTLED"), 409);
    refused(await move("COMPLETED"), 409);
    ok(await move("CONFIRMED"));
    refused(await move("OPERATING"), 409);
    await shiftDeparture(dep, -3, -1);
    ok(await move("OPERATING"));
    expect((await reload(b.id)).status).toBe("OPERATING");
    ok(await move("COMPLETED"));
    expect((await reload(b.id)).status).toBe("COMPLETED");

    expect(refused(await settle(accountant), 409)).toContain("tạm ứng");
    ok(
      await call(advance.PATCH, {
        as: accountant,
        id: adv.id,
        method: "PATCH",
        body: { spentAmountVnd: 8_000_000, incurredDate: day(-1) },
      })
    );
    const warned = await settle(accountant);
    refused(warned, 409);
    // The customer's debt, and the guide's planned fee that has no real cost yet.
    expect(warned.body.warnings).toHaveLength(2);
    const fee = await prisma.expense.findFirstOrThrow({
      where: { departureId: dep, category: "GUIDE", expenseStage: "PLANNED" },
    });
    const line = { plannedExpenseId: fee.id, originalAmount: 3_000_000, paidByGuide: false };
    ok(await call(actuals.POST, { as: accountant, id: dep, body: { lines: [line] } }));
    expect((await settle(accountant)).body.warnings).toHaveLength(1);
    ok(await settle(accountant, { acknowledgeWarnings: true }));

    refused(
      await call(expenses.POST, {
        as: accountant,
        body: { departureId: dep, category: "RESTAURANT", originalAmount: 1, incurredDate: day(0) },
      }),
      409
    );
    // The customer can still pay the rest after the books are closed.
    await pay(accountant, b.id, 50_000_000);
    expect(Number((await reload(b.id)).receivable?.outstandingVnd)).toBe(0);

    refused(
      await call(unlock.POST, { as: accountant, body: { departureId: dep, reason: "sửa chi phí" } }),
      403
    );
    ok(await call(unlock.POST, { as: director, body: { departureId: dep, reason: "sửa chi phí" } }));
    ok(await settle(accountant));
  });

  it("hides company costs from sales in the finance overview", async () => {
    const mine = await makeBooking(sales);
    const reply = ok(await call(overview.GET, { as: sales }));
    expect(reply.summary?.plannedCostVnd ?? null).toBeNull();
    expect(reply.expenses).toHaveLength(0);
    expect(reply.bookings.some((x: { id: string }) => x.id === mine.id)).toBe(true);
    const theirs = ok(await call(overview.GET, { as: otherSales }));
    expect(theirs.bookings).toHaveLength(0);
    ok(await call(overview.GET, { as: accountant }));
  });
});
