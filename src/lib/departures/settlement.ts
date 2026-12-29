import type { ExpenseCategory } from "@prisma/client";
import { round2 } from "@/lib/validation";

/** The five cost groups of the company's settlement sheet, in its order. */
export const SETTLEMENT_SECTIONS = [
  { key: "MEALS", label: "Dịch vụ ăn uống", labelZh: "餐廳", categories: ["RESTAURANT"] },
  { key: "HOTELS", label: "Dịch vụ phòng nghỉ", labelZh: "住宿飯店", categories: ["HOTEL"] },
  { key: "TICKETS", label: "Vé tham quan và dịch vụ", labelZh: "景點", categories: ["TICKET", "FLIGHT"] },
  {
    key: "OTHERS",
    label: "Chi phí khác",
    labelZh: "其他費用",
    categories: ["GUIDE", "OPERATION", "ADVANCE", "INCIDENT", "OTHER"],
  },
  { key: "TRANSPORT", label: "Xe", labelZh: "座車", categories: ["TRANSPORT"] },
] as const satisfies ReadonlyArray<{
  key: string;
  label: string;
  labelZh: string;
  categories: readonly ExpenseCategory[];
}>;

export interface SettlementExpense {
  id: string;
  category: ExpenseCategory;
  expenseStage: "PLANNED" | "ACTUAL";
  vndAmount: number;
  originalAmount: number;
  currencyCode: string;
  paidByGuide: boolean;
  serviceOrderId: string | null;
  assignmentId: string | null;
  plannedExpenseId: string | null;
  /** Left over from the quotation: no service was ordered for it. */
  isBudget: boolean;
  description: string;
}

export interface SettlementOrder {
  id: string;
  name: string;
  quantity: number;
  nights: number;
  unitCostVnd: number;
  payer: "COMPANY" | "GUIDE";
}

export interface SettlementLine {
  key: string;
  category: ExpenseCategory;
  name: string;
  quantity: number | null;
  nights: number | null;
  unitCostVnd: number | null;
  plannedVnd: number;
  /** Null until the real cost is entered. */
  actualVnd: number | null;
  paidByGuide: boolean;
  /** Planned cost to confirm, when the line has one. */
  plannedExpenseId: string | null;
  /** Amount of that planned cost in its own currency. */
  plannedOriginal: number;
  currencyCode: string;
  isBudget: boolean;
  actualExpenseIds: string[];
}

export interface SettlementInput {
  tourRevenueVnd: number;
  partnerSharePercent: number;
  orders: SettlementOrder[];
  expenses: SettlementExpense[];
  incomes: Array<{ vndAmount: number; collectedByGuide: boolean }>;
  advances: Array<{ issuedAmountVnd: number }>;
}

const sum = (values: number[]) => round2(values.reduce((s, v) => s + v, 0));

/**
 * One line per service order, guide or vehicle assignment and separate cost, with its planned
 * and real amount, then the profit and what the guide and the company owe each other.
 */
export function buildSettlement(input: SettlementInput) {
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const lines = new Map<string, SettlementLine>();

  for (const e of input.expenses) {
    const order = e.serviceOrderId ? orders.get(e.serviceOrderId) : undefined;
    const key = order
      ? `order:${order.id}`
      : e.assignmentId
        ? `assign:${e.assignmentId}`
        : `cost:${e.plannedExpenseId ?? e.id}`;
    let line = lines.get(key);
    if (!line) {
      line = {
        key,
        category: e.category,
        name: order?.name ?? e.description,
        quantity: order?.quantity ?? null,
        nights: order?.nights ?? null,
        unitCostVnd: order?.unitCostVnd ?? null,
        plannedVnd: 0,
        actualVnd: null,
        paidByGuide: order ? order.payer === "GUIDE" : e.paidByGuide,
        plannedExpenseId: null,
        plannedOriginal: 0,
        currencyCode: e.currencyCode,
        isBudget: e.isBudget,
        actualExpenseIds: [],
      };
      lines.set(key, line);
    }
    if (e.expenseStage === "PLANNED") {
      line.plannedVnd = round2(line.plannedVnd + e.vndAmount);
      line.plannedExpenseId = e.id;
      line.plannedOriginal = e.originalAmount;
      line.currencyCode = e.currencyCode;
    } else {
      line.actualVnd = round2((line.actualVnd ?? 0) + e.vndAmount);
      line.actualExpenseIds.push(e.id);
      line.paidByGuide = e.paidByGuide;
    }
  }

  const all = [...lines.values()];
  const sections = SETTLEMENT_SECTIONS.map((s) => {
    const own = all.filter((l) => (s.categories as readonly string[]).includes(l.category));
    return {
      key: s.key,
      label: s.label,
      labelZh: s.labelZh,
      lines: own,
      plannedVnd: sum(own.map((l) => l.plannedVnd)),
      actualVnd: sum(own.map((l) => l.actualVnd ?? 0)),
      guidePlannedVnd: sum(own.filter((l) => l.paidByGuide).map((l) => l.plannedVnd)),
      guideActualVnd: sum(own.filter((l) => l.paidByGuide).map((l) => l.actualVnd ?? 0)),
    };
  });

  const plannedCostVnd = sum(sections.map((s) => s.plannedVnd));
  const actualCostVnd = sum(sections.map((s) => s.actualVnd));
  const otherIncomeVnd = sum(input.incomes.map((i) => i.vndAmount));
  const revenueVnd = round2(input.tourRevenueVnd + otherIncomeVnd);
  const grossProfitVnd = round2(revenueVnd - actualCostVnd);
  // A loss is not shared: the partner only takes part of a profit.
  const partnerShareVnd = round2(Math.max(0, grossProfitVnd) * (input.partnerSharePercent / 100));

  const guidePlannedVnd = sum(sections.map((s) => s.guidePlannedVnd));
  const guideSpentVnd = sum(sections.map((s) => s.guideActualVnd));
  const guideCollectedVnd = sum(
    input.incomes.filter((i) => i.collectedByGuide).map((i) => i.vndAmount)
  );
  const advancedVnd = sum(input.advances.map((a) => a.issuedAmountVnd));

  return {
    sections,
    plannedCostVnd,
    actualCostVnd,
    tourRevenueVnd: input.tourRevenueVnd,
    otherIncomeVnd,
    revenueVnd,
    grossProfitVnd,
    partnerSharePercent: input.partnerSharePercent,
    partnerShareVnd,
    netProfitVnd: round2(grossProfitVnd - partnerShareVnd),
    missingActual: all.filter((l) => l.plannedVnd > 0 && l.actualVnd === null && !l.isBudget).length,
    guide: {
      plannedVnd: guidePlannedVnd,
      /** What the guide needs in hand: planned spending minus the money they will collect. */
      suggestedAdvanceVnd: Math.max(0, round2(guidePlannedVnd - guideCollectedVnd)),
      advancedVnd,
      collectedVnd: guideCollectedVnd,
      spentVnd: guideSpentVnd,
      /** Above zero the guide returns money, below zero the company pays the guide. */
      balanceVnd: round2(advancedVnd + guideCollectedVnd - guideSpentVnd),
    },
  };
}

export type SettlementResult = ReturnType<typeof buildSettlement>;
