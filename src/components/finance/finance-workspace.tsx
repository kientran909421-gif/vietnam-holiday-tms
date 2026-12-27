"use client";

import * as React from "react";
import { Lock, Plus } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { formatCompactVnd, formatCurrency } from "@/lib/utils";

interface FinanceData {
  summary: {
    totalRevenueVnd: number;
    totalCollectedVnd: number;
    plannedCostVnd: number;
    actualCostVnd: number;
    estimatedProfitVnd: number;
    actualProfitVnd: number;
    totalArVnd: number;
    totalApVnd: number;
  };
  bookings: Array<{ id: string; code: string; currencyCode: string; balanceDueOriginal: string }>;
  payments: Array<{
    id: string;
    receiptNo: string;
    currencyCode: string;
    originalAmount: string;
    vndAmount: string;
    fxGainLossVnd: string;
    paymentDate: string;
    paymentMethod: string;
    booking: { code: string };
  }>;
  expenses: Array<{
    id: string;
    voucherNo: string;
    category: string;
    expenseStage: "PLANNED" | "ACTUAL";
    vndAmount: string;
    incurredDate: string;
    departure: { code: string };
    supplier?: { name: string } | null;
  }>;
  settlements: Array<{
    id: string;
    code: string;
    tourName: string;
    status: string;
    isLocked: boolean;
    revenueVnd: number;
    plannedCostVnd: number;
    actualCostVnd: number;
    varianceVnd: number;
    actualProfitVnd: number;
  }>;
  suppliers: Array<{ id: string; name: string }>;
}

export function FinanceWorkspace() {
  const { businessLine } = useBusinessLine();
  const [data, setData] = React.useState<FinanceData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<"payments" | "expenses" | "settlements">("payments");
  const [payOpen, setPayOpen] = React.useState(false);
  const [expOpen, setExpOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [payForm, setPayForm] = React.useState({
    bookingId: "",
    paymentType: "DEPOSIT",
    paymentMethod: "BANK_TRANSFER",
    currencyCode: "VND",
    originalAmount: "",
    exchangeRate: "1",
    paymentDate: new Date().toISOString().slice(0, 10),
    referenceNo: "",
  });

  const [expForm, setExpForm] = React.useState({
    departureId: "",
    supplierId: "",
    category: "HOTEL",
    expenseStage: "ACTUAL",
    currencyCode: "VND",
    originalAmount: "",
    exchangeRate: "1",
    incurredDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance/overview?businessLine=${businessLine}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải tài chính");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    load();
  }, [load]);

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/finance/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payForm),
      });
      if (res.ok) {
        setPayOpen(false);
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/finance/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...expForm, supplierId: expForm.supplierId || null }),
      });
      if (res.ok) {
        setExpOpen(false);
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  async function settleDeparture(departureId: string) {
    if (!confirm("Khóa sổ quyết toán chuyến tour này? Sau khi khóa không thể sửa chi phí.")) return;
    const res = await fetch("/api/finance/settlement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ departureId }),
    });
    if (res.ok) load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Quản trị Tài chính & Quyết toán</h1>
          <p className="text-xs text-muted-foreground">
            Phân tách doanh thu bán tour, thực thu, chi phí dự kiến vs thực tế, chênh lệch tỷ giá và khóa sổ quyết toán
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setExpOpen(true)}>
            <Plus className="h-4 w-4" />
            Ghi nhận Chi phí
          </Button>
          <Button onClick={() => setPayOpen(true)}>
            <Plus className="h-4 w-4" />
            Ghi nhận Phiếu thu
          </Button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Doanh thu bán tour</p>
                <p className="mt-1 text-lg font-semibold">{formatCompactVnd(data.summary.totalRevenueVnd)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Tiền thực thu (Cash-in)</p>
                <p className="mt-1 text-lg font-semibold text-accent">
                  {formatCompactVnd(data.summary.totalCollectedVnd)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Chi phí Dự kiến / Thực tế</p>
                <p className="mt-1 text-sm font-semibold">
                  {formatCompactVnd(data.summary.plannedCostVnd)} /{" "}
                  {formatCompactVnd(data.summary.actualCostVnd)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Lợi nhuận Thực tế</p>
                <p className="mt-1 text-lg font-semibold text-success">
                  {formatCompactVnd(data.summary.actualProfitVnd)}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex gap-2 border-b">
            {[
              { id: "payments", label: `Phiếu thu (${data.payments.length})` },
              { id: "expenses", label: `Chi phí (${data.expenses.length})` },
              { id: "settlements", label: `Quyết toán Tour (${data.settlements.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`border-b-2 px-4 py-2 text-sm font-medium ${
                  tab === t.id
                    ? "border-accent text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "payments" && (
            <Card>
              <CardHeader>
                <CardTitle>Lịch sử thu tiền (Multi-currency & FX)</CardTitle>
              </CardHeader>
              <CardContent>
                {data.payments.length === 0 ? (
                  <EmptyState title="Chưa có phiếu thu" description="Nhấn 'Ghi nhận Phiếu thu' khi khách đặt cọc hoặc thanh toán." />
                ) : (
                  <div className="divide-y text-xs">
                    {data.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="font-semibold">
                            {p.receiptNo} • BK {p.booking.code}
                          </p>
                          <p className="text-muted-foreground">
                            {p.paymentDate.slice(0, 10)} • {p.paymentMethod}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-success">
                            {formatCurrency(Number(p.originalAmount), p.currencyCode)}
                          </p>
                          <p className="text-muted-foreground">
                            Quy đổi: {formatCompactVnd(Number(p.vndAmount))}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {tab === "expenses" && (
            <Card>
              <CardHeader>
                <CardTitle>Chi phí Dự kiến (PLANNED) & Thực tế (ACTUAL)</CardTitle>
              </CardHeader>
              <CardContent>
                {data.expenses.length === 0 ? (
                  <EmptyState title="Chưa có khoản chi" description="Chi phí dự kiến tự sinh khi đặt dịch vụ hoặc phân công HDV/xe; nhập chi phí thực tế sau tour." />
                ) : (
                  <div className="divide-y text-xs">
                    {data.expenses.map((e) => (
                      <div key={e.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="font-semibold">
                            {e.voucherNo} • {e.departure.code} ({e.category})
                          </p>
                          <p className="text-muted-foreground">
                            {e.supplier?.name || e.incurredDate.slice(0, 10)}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <Badge variant={e.expenseStage === "ACTUAL" ? "accent" : "secondary"}>
                            {e.expenseStage}
                          </Badge>
                          <span className="font-semibold">{formatCompactVnd(Number(e.vndAmount))}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {tab === "settlements" && (
            <Card>
              <CardHeader>
                <CardTitle>Đối chiếu Dự toán vs Thực tế & Khóa sổ Quyết toán</CardTitle>
              </CardHeader>
              <CardContent>
                {data.settlements.length === 0 ? (
                  <EmptyState title="Chưa có chuyến tour để quyết toán" description="Các chuyến khởi hành sẽ hiển thị bảng đối chiếu doanh thu & chi phí tại đây." />
                ) : (
                  <div className="divide-y text-xs">
                    {data.settlements.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                          <p className="font-semibold">
                            {s.code} — {s.tourName}
                          </p>
                          <p className="text-muted-foreground">
                            Doanh thu: {formatCompactVnd(s.revenueVnd)} • Dự toán:{" "}
                            {formatCompactVnd(s.plannedCostVnd)} • Thực tế:{" "}
                            {formatCompactVnd(s.actualCostVnd)}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold text-success">
                            Lãi thực: {formatCompactVnd(s.actualProfitVnd)}
                          </span>
                          {s.isLocked ? (
                            <Badge variant="success">Đã khóa sổ</Badge>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => settleDeparture(s.id)}>
                              <Lock className="h-3.5 w-3.5" />
                              Chốt sổ
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      ) : null}

      {/* Record Payment Modal */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Ghi nhận Phiếu thu" size="md">
        <form onSubmit={submitPayment} className="space-y-3">
          <Select
            required
            value={payForm.bookingId}
            onChange={(e) => setPayForm({ ...payForm, bookingId: e.target.value })}
          >
            <option value="">-- Chọn Booking --</option>
            {data?.bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} (Còn nợ: {b.balanceDueOriginal} {b.currencyCode})
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Input
              required
              type="number"
              placeholder="Số tiền thu *"
              value={payForm.originalAmount}
              onChange={(e) => setPayForm({ ...payForm, originalAmount: e.target.value })}
            />
            <Input
              required
              type="number"
              step="0.01"
              placeholder="Tỷ giá quy VND"
              value={payForm.exchangeRate}
              onChange={(e) => setPayForm({ ...payForm, exchangeRate: e.target.value })}
            />
          </div>
          <Input
            type="date"
            required
            value={payForm.paymentDate}
            onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu phiếu thu
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Expense Modal */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Ghi nhận Chi phí Tour" size="md">
        <form onSubmit={submitExpense} className="space-y-3">
          <Select
            required
            value={expForm.departureId}
            onChange={(e) => setExpForm({ ...expForm, departureId: e.target.value })}
          >
            <option value="">-- Chọn chuyến khởi hành --</option>
            {data?.settlements
              .filter((s) => !s.isLocked)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.tourName}
                </option>
              ))}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={expForm.expenseStage}
              onChange={(e) => setExpForm({ ...expForm, expenseStage: e.target.value })}
            >
              <option value="ACTUAL">Chi phí Thực tế (ACTUAL)</option>
              <option value="PLANNED">Chi phí Dự kiến (PLANNED)</option>
            </Select>
            <Select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
            >
              <option value="HOTEL">Khách sạn</option>
              <option value="TRANSPORT">Xe</option>
              <option value="RESTAURANT">Nhà hàng</option>
              <option value="GUIDE">HDV</option>
              <option value="TICKET">Vé tham quan</option>
              <option value="FLIGHT">Vé máy bay</option>
              <option value="INCIDENT">Phát sinh</option>
              <option value="OTHER">Khác</option>
            </Select>
          </div>
          <Select
            value={expForm.supplierId}
            onChange={(e) => setExpForm({ ...expForm, supplierId: e.target.value })}
          >
            <option value="">-- Nhà cung cấp (nếu có) --</option>
            {data?.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input
            required
            type="number"
            placeholder="Số tiền chi (VND) *"
            value={expForm.originalAmount}
            onChange={(e) => setExpForm({ ...expForm, originalAmount: e.target.value })}
          />
          <Input
            type="date"
            required
            value={expForm.incurredDate}
            onChange={(e) => setExpForm({ ...expForm, incurredDate: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExpOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu chi phí
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
