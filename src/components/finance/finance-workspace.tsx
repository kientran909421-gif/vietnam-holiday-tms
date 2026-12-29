"use client";

import * as React from "react";
import Link from "next/link";
import { Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { errorText, RequestError, sendJson } from "@/lib/client-api";
import {
  DEPARTURE_STATUS_LABELS,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  REFUND_STATUS_LABELS,
} from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { formatCompactVnd, formatCurrency } from "@/lib/utils";
import { FinanceDialogs } from "./finance-dialogs";
import type { FinanceData, FinanceDialog, Settlement } from "./finance-types";

type TabId =
  | "payments"
  | "receivables"
  | "expenses"
  | "payables"
  | "refunds"
  | "advances"
  | "settlements"
  | "rates";

const hidden = "Ẩn theo quyền";
const money = (value: number | null) => (value === null ? hidden : formatCompactVnd(value));
const label = (labels: Record<string, string>, key: string) => labels[key] ?? key;

export function FinanceWorkspace() {
  const { businessLine } = useBusinessLine();
  const { data, loading, error, reload } = useApiData<FinanceData>(
    `/api/finance/overview?businessLine=${businessLine}`
  );
  const [tab, setTab] = React.useState<TabId>("payments");
  const [dialog, setDialog] = React.useState<FinanceDialog | null>(null);

  async function settle(s: Settlement, acknowledgeWarnings = false) {
    if (
      !acknowledgeWarnings &&
      !confirm(`Khóa sổ quyết toán chuyến ${s.code}? Sau khi khóa không thể sửa chi phí.`)
    ) {
      return;
    }
    try {
      await sendJson("POST", "/api/finance/settlement", { departureId: s.id, acknowledgeWarnings });
      reload();
    } catch (e) {
      const warnings = e instanceof RequestError ? (e.data.warnings as string[] | undefined) : null;
      if (!warnings) return alert(errorText(e));
      if (confirm(`Chuyến ${s.code} còn vấn đề:\n\n${warnings.join("\n")}\n\nVẫn khóa sổ?`)) {
        await settle(s, true);
      }
    }
  }

  async function deleteExpense(id: string, voucherNo: string) {
    if (!confirm(`Xóa khoản chi ${voucherNo}?`)) return;
    try {
      await sendJson("DELETE", `/api/finance/expenses/${id}`);
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  if (loading) return <Skeleton className="h-72 w-full" />;
  if (error || !data)
    return <ErrorState message={error || "Không có dữ liệu tài chính"} onRetry={reload} />;

  const { summary, actions } = data;
  const tabs: Array<{ id: TabId; label: string; show: boolean }> = [
    { id: "payments", label: `Phiếu thu (${data.payments.length})`, show: true },
    { id: "receivables", label: `Khách nợ (${data.receivables.length})`, show: true },
    { id: "expenses", label: `Chi phí (${data.expenses.length})`, show: true },
    {
      id: "payables",
      label: `Nợ nhà cung cấp (${data.payables.length})`,
      show: data.canViewProfit,
    },
    { id: "refunds", label: `Hoàn tiền (${data.refunds.length})`, show: true },
    { id: "advances", label: `Tạm ứng HDV (${data.advances.length})`, show: true },
    {
      id: "settlements",
      label: `Quyết toán (${data.settlements.length})`,
      show: data.canViewProfit,
    },
    { id: "rates", label: "Tỷ giá", show: true },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Quản trị Tài chính & Quyết toán</h1>
          <p className="text-xs text-muted-foreground">
            Thu, chi, công nợ, hoàn tiền, tạm ứng và khóa sổ quyết toán từng chuyến
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.isCashier && (
            <Button variant="outline" onClick={() => setDialog({ type: "advance" })}>
              <Plus className="h-4 w-4" />
              Tạm ứng HDV
            </Button>
          )}
          {actions.canCreateExpense && (
            <Button variant="outline" onClick={() => setDialog({ type: "expense" })}>
              <Plus className="h-4 w-4" />
              Ghi nhận Chi phí
            </Button>
          )}
          {actions.isCashier && (
            <Button onClick={() => setDialog({ type: "payment" })}>
              <Plus className="h-4 w-4" />
              Ghi nhận Phiếu thu
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure title="Doanh thu bán tour" value={money(summary.totalRevenueVnd)} />
        <Figure
          title="Thực thu sau hoàn tiền và phí"
          value={money(summary.netCashInVnd)}
          note={`Đã thu ${money(summary.totalCollectedVnd)}, đã hoàn ${money(
            summary.totalRefundedVnd
          )}`}
        />
        <Figure
          title="Lợi nhuận thực tế"
          value={money(summary.actualProfitVnd)}
          note={`Chi phí dự kiến ${money(summary.plannedCostVnd)}, thực tế ${money(
            summary.actualCostVnd
          )}`}
        />
        <Figure
          title="Khách còn nợ"
          value={money(summary.totalArVnd)}
          note={`Còn nợ nhà cung cấp ${money(summary.totalApVnd)}`}
        />
      </div>

      <div className="flex gap-2 overflow-x-auto border-b">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                tab === t.id
                  ? "border-accent text-foreground"
                  : "border-transparent text-muted-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      <Card>
        <CardContent className="p-4">
          {tab === "payments" && (
            <Rows empty="Chưa có phiếu thu" items={data.payments}>
              {(p) => (
                <Row
                  key={p.id}
                  title={`${p.receiptNo} • ${p.booking.code}`}
                  note={`${p.paymentDate.slice(0, 10)} • ${label(PAYMENT_METHODS, p.paymentMethod)}`}
                >
                  <Amount
                    main={formatCurrency(Number(p.originalAmount), p.currencyCode)}
                    note={
                      p.currencyCode === "VND"
                        ? undefined
                        : `Quy đổi ${formatCompactVnd(Number(p.vndAmount))}`
                    }
                    struck={p.status === "VOIDED"}
                  />
                  {p.status === "VOIDED" ? (
                    <Badge variant="destructive">Đã hủy</Badge>
                  ) : (
                    actions.isCashier &&
                    actions.canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ type: "void", payment: p })}
                      >
                        Hủy phiếu
                      </Button>
                    )
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "receivables" && (
            <Rows empty="Không có công nợ khách hàng" items={data.receivables}>
              {(r) => (
                <Row
                  key={r.id}
                  title={`${r.booking.code} • ${
                    r.travelAgent?.companyName ?? r.customer?.fullName ?? "Khách lẻ"
                  }`}
                  note={`Hạn thu: ${r.dueDate?.slice(0, 10) ?? "chưa đặt"}`}
                >
                  <DebtBadge overdue={r.isOverdue} status={r.status} />
                  <Amount main={formatCurrency(Number(r.outstandingOriginal), r.currencyCode)} />
                </Row>
              )}
            </Rows>
          )}

          {tab === "expenses" && (
            <Rows
              empty="Chưa có khoản chi"
              note="Chi phí dự kiến tự sinh khi đặt dịch vụ hoặc phân công HDV và xe."
              items={data.expenses}
            >
              {(e) => (
                <Row
                  key={e.id}
                  title={`${e.voucherNo} • ${e.departure.code} • ${label(
                    EXPENSE_CATEGORIES,
                    e.category
                  )}`}
                  note={`${e.incurredDate.slice(0, 10)}${
                    e.supplier || e.guide ? ` • ${e.supplier?.name ?? e.guide?.fullName}` : ""
                  }`}
                >
                  <Badge variant={e.expenseStage === "ACTUAL" ? "accent" : "secondary"}>
                    {e.expenseStage === "ACTUAL" ? "Thực tế" : "Dự kiến"}
                  </Badge>
                  <Amount main={formatCurrency(Number(e.vndAmount))} />
                  {actions.canEdit && data.canViewProfit && !e.departure.isLocked && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Xóa ${e.voucherNo}`}
                      onClick={() => deleteExpense(e.id, e.voucherNo)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "payables" && (
            <Rows empty="Không còn nợ nhà cung cấp" items={data.payables}>
              {(p) => (
                <Row
                  key={p.id}
                  title={`${p.supplier.name} • ${p.departure.code}`}
                  note={`Hạn trả: ${p.dueDate?.slice(0, 10) ?? "chưa đặt"}`}
                >
                  <DebtBadge overdue={p.isOverdue} status={p.status} />
                  <Amount main={formatCurrency(Number(p.outstandingOriginal), p.currencyCode)} />
                  {actions.isCashier && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDialog({ type: "paySupplier", payable: p })}
                    >
                      Trả tiền
                    </Button>
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "refunds" && (
            <Rows
              empty="Chưa có yêu cầu hoàn tiền"
              note="Hủy Booking đã thu tiền sẽ tự tạo yêu cầu tại đây."
              items={data.refunds}
            >
              {(r) => (
                <Row key={r.id} title={`${r.refundNo} • ${r.booking.code}`} note={r.reason}>
                  <Badge variant={r.status === "PAID" ? "success" : "warning"}>
                    {label(REFUND_STATUS_LABELS, r.status)}
                  </Badge>
                  <Amount
                    main={formatCurrency(Number(r.originalAmount), r.currencyCode)}
                    note={
                      Number(r.cancellationFeeOriginal) > 0
                        ? `Phí hủy ${formatCurrency(
                            Number(r.cancellationFeeOriginal),
                            r.currencyCode
                          )}`
                        : undefined
                    }
                  />
                  {r.status === "PENDING" && actions.canSettle && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDialog({ type: "approveRefund", refund: r })}
                      >
                        Duyệt
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ type: "rejectRefund", refund: r })}
                      >
                        Từ chối
                      </Button>
                    </>
                  )}
                  {r.status === "APPROVED" && actions.isCashier && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDialog({ type: "payRefund", refund: r })}
                    >
                      Đã chi tiền
                    </Button>
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "advances" && (
            <Rows empty="Chưa có phiếu tạm ứng" items={data.advances}>
              {(a) => (
                <Row
                  key={a.id}
                  title={`${a.code} • ${a.guide.fullName}`}
                  note={`${a.departure.code} • ${a.issuedAt.slice(0, 10)}`}
                >
                  <Badge variant={a.status === "SETTLED" ? "success" : "warning"}>
                    {a.status === "SETTLED" ? "Đã hoàn ứng" : "Chưa hoàn ứng"}
                  </Badge>
                  <Amount
                    main={formatCurrency(Number(a.issuedAmountVnd))}
                    note={
                      a.status === "SETTLED"
                        ? `Đã chi ${formatCompactVnd(Number(a.spentAmountVnd))}, thu hộ ${formatCompactVnd(
                            Number(a.collectedAmountVnd)
                          )}, trả lại ${formatCompactVnd(
                            Number(a.returnedAmountVnd)
                          )}`
                        : undefined
                    }
                  />
                  {a.status !== "SETTLED" && actions.isCashier && actions.canEdit && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDialog({ type: "settleAdvance", advance: a })}
                    >
                      Hoàn ứng
                    </Button>
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "settlements" && (
            <Rows empty="Chưa có chuyến để quyết toán" items={data.settlements}>
              {(s) => (
                <Row
                  key={s.id}
                  title={`${s.code}: ${s.tourName}`}
                  note={`Doanh thu ${money(s.revenueVnd)} • Dự toán ${money(
                    s.plannedCostVnd
                  )} • Thực tế ${money(s.actualCostVnd)}`}
                >
                  <Amount main={money(s.actualProfitVnd)} note="Lãi thực tế" />
                  <Link href={`/operations/${s.id}`} className="text-xs text-accent hover:underline">
                    Hồ sơ đoàn
                  </Link>
                  <Badge variant={s.isLocked ? "success" : "secondary"}>
                    {label(DEPARTURE_STATUS_LABELS, s.status)}
                  </Badge>
                  {s.status === "COMPLETED" && !s.isLocked && actions.canSettle && (
                    <Button size="sm" variant="outline" onClick={() => settle(s)}>
                      <Lock className="h-3.5 w-3.5" />
                      Chốt sổ
                    </Button>
                  )}
                  {s.isLocked && actions.canUnlock && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDialog({ type: "unlock", settlement: s })}
                    >
                      <LockOpen className="h-3.5 w-3.5" />
                      Mở khóa
                    </Button>
                  )}
                </Row>
              )}
            </Rows>
          )}

          {tab === "rates" && (
            <>
              {actions.canEdit && actions.canSettle && (
                <Button size="sm" variant="outline" onClick={() => setDialog({ type: "rate" })}>
                  <Plus className="h-3.5 w-3.5" />
                  Cập nhật tỷ giá
                </Button>
              )}
              <Rows empty="Chưa có tỷ giá" items={data.exchangeRates}>
                {(r) => (
                  <Row
                    key={r.id}
                    title={`1 ${r.fromCurrency}`}
                    note={`Áp dụng từ ${r.effectiveFrom.slice(0, 10)}`}
                  >
                    <span>
                      Mua {Number(r.buyRate).toLocaleString("vi-VN")} ₫ • Bán{" "}
                      {Number(r.sellRate).toLocaleString("vi-VN")} ₫
                    </span>
                  </Row>
                )}
              </Rows>
            </>
          )}
        </CardContent>
      </Card>

      {dialog && (
        <FinanceDialogs
          dialog={dialog}
          data={data}
          onDone={reload}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function Figure({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{title}</p>
        <p className="mt-1 text-lg font-semibold">{value}</p>
        {note && <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

function Rows<T>({
  items,
  empty,
  note = "",
  children,
}: {
  items: T[];
  empty: string;
  note?: string;
  children: (item: T) => React.ReactNode;
}) {
  if (items.length === 0) return <EmptyState title={empty} description={note} />;
  return <div className="divide-y text-xs">{items.map(children)}</div>;
}

function Row({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="text-muted-foreground">{note}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

function Amount({ main, note, struck }: { main: string; note?: string; struck?: boolean }) {
  return (
    <div className="text-right">
      <p className={struck ? "text-muted-foreground line-through" : "font-semibold"}>{main}</p>
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
}

function DebtBadge({ overdue, status }: { overdue: boolean; status: string }) {
  if (status === "PAID") return <Badge variant="success">Đã thanh toán</Badge>;
  return (
    <Badge variant={overdue ? "destructive" : "secondary"}>{overdue ? "Quá hạn" : "Trong hạn"}</Badge>
  );
}
