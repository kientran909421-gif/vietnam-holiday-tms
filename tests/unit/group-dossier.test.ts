import { describe, expect, it } from "vitest";
import { parseDate, parsePassengerTable } from "@/lib/departures/passenger-import";
import { groupRooms, overfullRooms, roomSummary } from "@/lib/departures/rooms";
import { buildSchedule } from "@/lib/departures/schedule";
import {
  buildSettlement,
  type SettlementExpense,
  type SettlementOrder,
} from "@/lib/departures/settlement";

const order = (id: string, payer: "COMPANY" | "GUIDE"): SettlementOrder => ({
  id,
  name: id,
  quantity: 1,
  nights: 1,
  unitCostVnd: 0,
  payer,
});
const cost = (over: Partial<SettlementExpense>): SettlementExpense => ({
  id: Math.random().toString(),
  category: "OTHER",
  expenseStage: "ACTUAL",
  vndAmount: 0,
  originalAmount: over.vndAmount ?? 0,
  currencyCode: "VND",
  paidByGuide: false,
  serviceOrderId: null,
  assignmentId: null,
  plannedExpenseId: null,
  isBudget: false,
  description: "",
  ...over,
});

describe("group settlement", () => {
  const input = {
    tourRevenueVnd: 100_000_000,
    partnerSharePercent: 50,
    orders: [order("lunch", "GUIDE"), order("hotel", "COMPANY")],
    expenses: [
      cost({ category: "RESTAURANT", serviceOrderId: "lunch", expenseStage: "PLANNED", vndAmount: 5_000_000 }),
      cost({ category: "RESTAURANT", serviceOrderId: "lunch", vndAmount: 4_800_000, paidByGuide: true }),
      cost({ category: "HOTEL", serviceOrderId: "hotel", expenseStage: "PLANNED", vndAmount: 40_000_000 }),
      cost({ category: "HOTEL", serviceOrderId: "hotel", vndAmount: 40_000_000 }),
      cost({ id: "p", category: "TRANSPORT", assignmentId: "bus", expenseStage: "PLANNED", vndAmount: 20_000_000 }),
      cost({ category: "TICKET", expenseStage: "PLANNED", isBudget: true, vndAmount: 1_000_000 }),
    ],
    incomes: [
      { vndAmount: 8_000_000, collectedByGuide: true },
      { vndAmount: 2_000_000, collectedByGuide: false },
    ],
    advances: [{ issuedAmountVnd: 3_000_000 }],
  };
  const s = buildSettlement(input);

  it("puts planned and real cost of one service on one line of the right section", () => {
    const meals = s.sections.find((x) => x.key === "MEALS")!;
    expect(meals.lines).toHaveLength(1);
    expect(meals).toMatchObject({ plannedVnd: 5_000_000, actualVnd: 4_800_000, guideActualVnd: 4_800_000 });
    expect(s.sections.map((x) => x.key)).toEqual(["MEALS", "HOTELS", "TICKETS", "OTHERS", "TRANSPORT"]);
  });

  it("counts lines without a real cost, but not the unused quotation budget", () => {
    expect(s.missingActual).toBe(1);
  });

  it("adds the other income to the revenue and shares only a profit", () => {
    expect(s.revenueVnd).toBe(110_000_000);
    expect(s.grossProfitVnd).toBe(65_200_000);
    expect(s.partnerShareVnd).toBe(32_600_000);
    expect(s.netProfitVnd).toBe(32_600_000);
    const loss = buildSettlement({ ...input, tourRevenueVnd: 0 });
    expect(loss.grossProfitVnd).toBeLessThan(0);
    expect(loss.partnerShareVnd).toBe(0);
  });

  it("works out what the guide gives back", () => {
    expect(s.guide).toMatchObject({
      advancedVnd: 3_000_000,
      collectedVnd: 8_000_000,
      spentVnd: 4_800_000,
      balanceVnd: 6_200_000,
      plannedVnd: 5_000_000,
      suggestedAdvanceVnd: 0,
    });
  });

  it("joins a separate cost with the planned cost it confirms", () => {
    const r = buildSettlement({
      ...input,
      orders: [],
      expenses: [
        cost({ id: "plan", expenseStage: "PLANNED", vndAmount: 100 }),
        cost({ id: "real", plannedExpenseId: "plan", vndAmount: 90 }),
      ],
    });
    expect(r.sections.flatMap((x) => x.lines)).toHaveLength(1);
    expect(r.missingActual).toBe(0);
  });
});

describe("rooming", () => {
  const guest = (passengerId: string, roomLabel: string | null, roomPreference: string | null = null) => ({
    passengerId,
    roomLabel,
    roomPreference,
  });

  it("puts guests with the same label in one room and pairs the others", () => {
    const rooms = groupRooms([
      guest("a", "TWN 1"),
      guest("b", "twn  1"),
      guest("c", null, "DBL"),
      guest("d", null, "DBL"),
      guest("e", null, "DBL"),
      guest("f", "SGL"),
      guest("g", null),
    ]);
    expect(roomSummary(rooms)).toBe("1 SGL - 1 TWN - 2 DBL");
    expect(rooms[0].passengerIds).toEqual(["a", "b"]);
  });

  it("reports a room with too many guests", () => {
    expect(overfullRooms(groupRooms([guest("a", "SGL 1"), guest("b", "SGL 1")]))).toHaveLength(1);
  });
});

describe("passenger list pasted from Excel", () => {
  const table = [
    "DANH SÁCH PHÒNG",
    "STT\tLoại phòng\tTên tiếng Trung\tTên tiếng Anh\tNgày sinh\tGiới tính\tSố hộ chiếu\tGhi chú",
    "1\tTWN 1\t測試一\tTEST ONE\t05/03/1960\tF\ta0000001\t",
    "2\t\t測試二\tTEST TWO\t1/12/1962\tF\ta0000002\tĂn chay",
    "3\tSGL 1\t測試三\tTEST THREE\t1970-01-31\tM\ta0000003\tT/L",
    "TỔNG\t\t3\t\t\t\t\t",
  ].join("\r\n");

  it("reads the columns by title, fills merged rooms and finds the tour leader", () => {
    const { passengers, errors } = parsePassengerTable(table);
    expect(errors).toEqual([]);
    expect(passengers).toHaveLength(3);
    expect(passengers[1]).toMatchObject({
      fullName: "測試二",
      passportName: "TEST TWO",
      roomLabel: "TWN 1",
      dateOfBirth: "1962-12-01",
      gender: "F",
      dietaryNotes: "Ăn chay",
    });
    expect(passengers[2]).toMatchObject({ passengerType: "TOUR_LEADER", gender: "M", roomLabel: "SGL 1" });
  });

  it("reports wrong dates, repeated passports and a missing title row", () => {
    const bad = parsePassengerTable(table.replace("05/03/1960", "31/02/1960").replace("a0000002", "A0000001"));
    expect(bad.errors).toHaveLength(2);
    expect(parsePassengerTable("1\tNguyễn Văn A").errors).toHaveLength(1);
    expect(parseDate("13/13/2000")).toBeNull();
  });
});

describe("group program", () => {
  it("uses the tour itinerary until the group has its own, one entry per day", () => {
    const itinerary = [{ dayNumber: 2, title: "Hạ Long", description: null }];
    expect(buildSchedule(3, null, itinerary).map((d) => d.title)).toEqual(["", "Hạ Long", ""]);
    expect(buildSchedule(2, [{ title: "Hà Nội" }], itinerary).map((d) => d.title)).toEqual(["Hà Nội", ""]);
  });
});
