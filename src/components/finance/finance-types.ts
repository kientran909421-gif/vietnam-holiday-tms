import type { RateRow } from "@/lib/form-options";

export interface Payment {
  id: string;
  receiptNo: string;
  currencyCode: string;
  originalAmount: string;
  vndAmount: string;
  paymentDate: string;
  paymentMethod: string;
  status: string;
  booking: { code: string };
}

export interface Expense {
  id: string;
  voucherNo: string;
  category: string;
  expenseStage: "PLANNED" | "ACTUAL";
  vndAmount: string;
  incurredDate: string;
  departure: { code: string; isLocked: boolean };
  supplier?: { name: string } | null;
  guide?: { fullName: string } | null;
}

interface Debt {
  id: string;
  currencyCode: string;
  outstandingOriginal: string;
  outstandingVnd: string;
  dueDate: string | null;
  status: string;
  isOverdue: boolean;
}

export interface Receivable extends Debt {
  booking: { code: string };
  customer?: { fullName: string } | null;
  travelAgent?: { companyName: string } | null;
}

export interface Payable extends Debt {
  supplier: { name: string };
  departure: { code: string };
}

export interface Refund {
  id: string;
  refundNo: string;
  currencyCode: string;
  originalAmount: string;
  cancellationFeeOriginal: string;
  reason: string;
  status: string;
  booking: { id: string; code: string; paidAmountOriginal: string };
}

export interface Advance {
  id: string;
  code: string;
  issuedAmountVnd: string;
  spentAmountVnd: string;
  collectedAmountVnd: string;
  returnedAmountVnd: string;
  status: string;
  issuedAt: string;
  guide: { fullName: string };
  departure: { code: string; isLocked: boolean };
}

export interface Settlement {
  id: string;
  code: string;
  tourName: string;
  otherIncomeVnd: number;
  status: string;
  isLocked: boolean;
  revenueVnd: number;
  plannedCostVnd: number;
  actualCostVnd: number;
  actualProfitVnd: number;
}

export interface FinanceData {
  canViewProfit: boolean;
  summary: {
    totalRevenueVnd: number;
    totalCollectedVnd: number;
    netCashInVnd: number;
    totalRefundedVnd: number;
    plannedCostVnd: number | null;
    actualCostVnd: number | null;
    actualProfitVnd: number | null;
    totalArVnd: number;
    totalApVnd: number | null;
  };
  bookings: Array<{
    id: string;
    code: string;
    currencyCode: string;
    exchangeRate: string;
    balanceDueOriginal: string;
    status: string;
  }>;
  payments: Payment[];
  expenses: Expense[];
  receivables: Receivable[];
  payables: Payable[];
  settlements: Settlement[];
  suppliers: Array<{ id: string; name: string }>;
  refunds: Refund[];
  advances: Advance[];
  exchangeRates: Array<RateRow & { id: string; effectiveFrom: string }>;
  guideAssignments: Array<{
    departureId: string;
    guide: { id: string; fullName: string };
    departure: { code: string };
  }>;
  expenseDepartures: Array<{ id: string; code: string; tour: { name: string } }>;
  actions: {
    isCashier: boolean;
    canEdit: boolean;
    canCreateExpense: boolean;
    canSettle: boolean;
    canUnlock: boolean;
  };
}

/** The form that is open, with the record it works on. */
export type FinanceDialog =
  | { type: "payment" }
  | { type: "expense" }
  | { type: "advance" }
  | { type: "rate" }
  | { type: "void"; payment: Payment }
  | { type: "paySupplier"; payable: Payable }
  | { type: "approveRefund"; refund: Refund }
  | { type: "rejectRefund"; refund: Refund }
  | { type: "payRefund"; refund: Refund }
  | { type: "settleAdvance"; advance: Advance }
  | { type: "unlock"; settlement: Settlement };
