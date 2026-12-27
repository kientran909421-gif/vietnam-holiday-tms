"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRightCircle, CheckCircle2, Plus, Printer, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { calculateQuotationPricing } from "@/lib/pricing/calculator";
import { formatCompactVnd, formatCurrency } from "@/lib/utils";
import type { CostBasis, ExpenseCategory, PricingMode } from "@prisma/client";

interface QuotationRow {
  id: string;
  code: string;
  businessLine: "DOMESTIC" | "INBOUND";
  title: string;
  currencyCode: string;
  exchangeRate: string;
  status: string;
  validUntil: string | null;
  tour?: { id: string; code: string; name: string } | null;
  customer?: { id: string; fullName: string } | null;
  travelAgent?: { id: string; companyName: string } | null;
  booking?: { id: string; code: string } | null;
  versions: Array<{
    versionNumber: number;
    pricingMode: PricingMode;
    targetProfitPercent: string;
    totalCostVnd: string;
    totalSellOriginal: string;
    totalSellVnd: string;
    estimatedProfitVnd: string;
    paxTiers: Array<{
      tierLabel: string;
      payingPax: number;
      focPax: number;
      sellPricePerPaxOriginal: string;
    }>;
  }>;
}

interface LookupTour {
  id: string;
  code: string;
  name: string;
  businessLine: "DOMESTIC" | "INBOUND";
}
interface LookupCustomer {
  id: string;
  code: string;
  fullName: string;
}
interface LookupAgent {
  id: string;
  code: string;
  companyName: string;
}

const DEFAULT_RATES: Record<string, number> = {
  VND: 1,
  USD: 25450,
  EUR: 27400,
  CNY: 3560,
  KRW: 18.6,
  JPY: 170,
};

export function QuotationsWorkspace() {
  const { businessLine } = useBusinessLine();
  const searchParams = useSearchParams();
  const [quotations, setQuotations] = React.useState<QuotationRow[]>([]);
  const [tours, setTours] = React.useState<LookupTour[]>([]);
  const [customers, setCustomers] = React.useState<LookupCustomer[]>([]);
  const [agents, setAgents] = React.useState<LookupAgent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [convertingId, setConvertingId] = React.useState<string | null>(null);
  const [previewQuote, setPreviewQuote] = React.useState<QuotationRow | null>(null);

  const [form, setForm] = React.useState({
    businessLine: "DOMESTIC" as "DOMESTIC" | "INBOUND",
    title: "",
    tourId: "",
    customerId: "",
    travelAgentId: "",
    departureDate: "",
    returnDate: "",
    validUntil: "",
    currencyCode: "VND",
    exchangeRate: 1,
    pricingMode: "MARKUP" as PricingMode,
    targetProfitPercent: 18,
    payingPax: 15,
    focPax: 1,
    notes: "",
  });

  const [items, setItems] = React.useState<
    Array<{
      category: ExpenseCategory;
      description: string;
      costBasis: CostBasis;
      quantity: number;
      unitCostOriginal: number;
      currencyCode: string;
      exchangeRate: number;
    }>
  >([
    {
      category: "TRANSPORT",
      description: "Xe du lịch 29 chỗ đón tiễn & tham quan",
      costBasis: "PER_GROUP",
      quantity: 3,
      unitCostOriginal: 3200000,
      currencyCode: "VND",
      exchangeRate: 1,
    },
    {
      category: "HOTEL",
      description: "Khách sạn 4 sao (phòng DBL/TWN)",
      costBasis: "PER_ROOM",
      quantity: 2,
      unitCostOriginal: 1600000,
      currencyCode: "VND",
      exchangeRate: 1,
    },
    {
      category: "RESTAURANT",
      description: "Ăn chính theo chương trình",
      costBasis: "PER_PAX",
      quantity: 5,
      unitCostOriginal: 220000,
      currencyCode: "VND",
      exchangeRate: 1,
    },
    {
      category: "GUIDE",
      description: "Hướng dẫn viên suốt tuyến",
      costBasis: "PER_GROUP",
      quantity: 3,
      unitCostOriginal: 1200000,
      currencyCode: "VND",
      exchangeRate: 1,
    },
  ]);

  const liveCalc = React.useMemo(
    () =>
      calculateQuotationPricing({
        items,
        payingPax: Number(form.payingPax) || 1,
        focPax: Number(form.focPax) || 0,
        pricingMode: form.pricingMode,
        targetProfitPercent: Number(form.targetProfitPercent) || 0,
        quoteExchangeRate: Number(form.exchangeRate) || 1,
      }),
    [items, form.payingPax, form.focPax, form.pricingMode, form.targetProfitPercent, form.exchangeRate]
  );

  const fetchQuotations = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/quotations?businessLine=${businessLine}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải báo giá");
      setQuotations(json.quotations ?? []);
      setTours(json.tours ?? []);
      setCustomers(json.customers ?? []);
      setAgents(json.agents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải báo giá");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  // Zero-re-entry handoff from CRM: pre-fill customer or travel agent automatically
  React.useEffect(() => {
    const qCustomerId = searchParams.get("customerId");
    const qAgentId = searchParams.get("travelAgentId");
    const qBl = searchParams.get("businessLine");
    if (qCustomerId || qAgentId) {
      const bl = qBl === "INBOUND" ? "INBOUND" : "DOMESTIC";
      const cur = bl === "INBOUND" ? "USD" : "VND";
      setForm((prev) => ({
        ...prev,
        businessLine: bl,
        currencyCode: cur,
        exchangeRate: DEFAULT_RATES[cur],
        customerId: qCustomerId || "",
        travelAgentId: qAgentId || "",
      }));
      setModalOpen(true);
    }
  }, [searchParams]);

  async function handleApproveAction(id: string, action: "SUBMIT" | "APPROVE" | "SEND") {
    const res = await fetch(`/api/quotations/${id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể cập nhật trạng thái báo giá");
      return;
    }
    fetchQuotations();
  }

  async function handleCreateQuotation(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          tourId: form.tourId || null,
          customerId: form.customerId || null,
          travelAgentId: form.travelAgentId || null,
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Không thể tạo báo giá");
        return;
      }
      setModalOpen(false);
      fetchQuotations();
    } finally {
      setSaving(false);
    }
  }

  async function handleConvertToBooking(id: string) {
    setConvertingId(id);
    try {
      const res = await fetch(`/api/quotations/${id}/convert`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Không thể chuyển đổi báo giá");
        return;
      }
      fetchQuotations();
    } finally {
      setConvertingId(null);
    }
  }

  const columns: ColumnDef<QuotationRow>[] = [
    { accessorKey: "code", header: "Mã BG" },
    {
      accessorKey: "title",
      header: "Tiêu đề & Khách hàng",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-foreground">{row.original.title}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.travelAgent?.companyName ||
              row.original.customer?.fullName ||
              "Khách lẻ"}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "businessLine",
      header: "Mảng",
      cell: ({ row }) => (
        <Badge variant={row.original.businessLine === "INBOUND" ? "accent" : "secondary"}>
          {row.original.businessLine}
        </Badge>
      ),
    },
    {
      id: "sell",
      header: "Tổng giá bán",
      cell: ({ row }) => {
        const v = row.original.versions[0];
        return v ? (
          <div>
            <p className="font-semibold">
              {formatCurrency(Number(v.totalSellOriginal), row.original.currencyCode)}
            </p>
            <p className="text-xs text-muted-foreground">
              Lãi dự kiến: {formatCompactVnd(Number(v.estimatedProfitVnd))}
            </p>
          </div>
        ) : (
          "—"
        );
      },
    },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.status === "CONFIRMED"
              ? "success"
              : row.original.status === "REJECTED" || row.original.status === "EXPIRED"
              ? "destructive"
              : "warning"
          }
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "Thao tác",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPreviewQuote(row.original)}
            title="Xem & In PDF"
          >
            <Printer className="h-3.5 w-3.5" />
            PDF
          </Button>
          {row.original.status === "DRAFT" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleApproveAction(row.original.id, "APPROVE")}
              title="Duyệt báo giá (Sales Mgr / Director)"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              Duyệt
            </Button>
          )}
          {row.original.booking ? (
            <Link href={`/bookings/${row.original.booking.id}`}>
              <Badge variant="outline" className="cursor-pointer hover:bg-muted">
                {row.original.booking.code}
              </Badge>
            </Link>
          ) : (
            <Button
              variant="accent"
              size="sm"
              disabled={convertingId === row.original.id}
              onClick={() => handleConvertToBooking(row.original.id)}
            >
              <ArrowRightCircle className="h-3.5 w-3.5" />
              {convertingId === row.original.id ? "Đang chuyển..." : "Thành Booking"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Quản lý Báo giá (Quotation Builder)
          </h1>
          <p className="text-xs text-muted-foreground">
            Tính giá vốn tự động, hỗ trợ FOC, Markup/Margin, đa tiền tệ và chuyển đổi 1-click sang Booking
          </p>
        </div>
        <Button
          onClick={() => {
            setFormError(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Lập Báo giá mới
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={fetchQuotations} />
      ) : (
        <DataTable
          columns={columns}
          data={quotations}
          isLoading={loading}
          searchPlaceholder="Tìm mã báo giá, tiêu đề, khách hàng..."
          emptyTitle="Chưa có báo giá nào"
          emptyDescription="Nhấn 'Lập Báo giá mới' để mở Cost Calculator tính giá tour Domestic hoặc Inbound."
        />
      )}

      {/* Quotation Builder Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Quotation Builder — Lập dự toán & Báo giá Tour"
        description="Tỷ giá sẽ được đóng băng tại thời điểm lưu báo giá."
        size="xl"
      >
        <form onSubmit={handleCreateQuotation} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Tiêu đề báo giá *</label>
              <Input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="VD: Báo giá Đoàn Công ty ABC - Hạ Long 3N2Đ"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Mảng kinh doanh</label>
              <Select
                value={form.businessLine}
                onChange={(e) => {
                  const bl = e.target.value as "DOMESTIC" | "INBOUND";
                  const cur = bl === "INBOUND" ? "USD" : "VND";
                  setForm({
                    ...form,
                    businessLine: bl,
                    currencyCode: cur,
                    exchangeRate: DEFAULT_RATES[cur],
                  });
                }}
              >
                <option value="DOMESTIC">Nội địa (Domestic)</option>
                <option value="INBOUND">Quốc tế (Inbound)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Sản phẩm Tour</label>
              <Select
                value={form.tourId}
                onChange={(e) => setForm({ ...form, tourId: e.target.value })}
              >
                <option value="">-- Chọn tour --</option>
                {tours.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.code}] {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Khách hàng trực tiếp</label>
              <Select
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
              >
                <option value="">-- Không chọn --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.code})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Đại lý gửi khách (B2B)</label>
              <Select
                value={form.travelAgentId}
                onChange={(e) => setForm({ ...form, travelAgentId: e.target.value })}
              >
                <option value="">-- Không chọn --</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.companyName} ({a.code})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Ngày khởi hành</label>
              <Input
                type="date"
                value={form.departureDate}
                onChange={(e) => setForm({ ...form, departureDate: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Ngày kết thúc</label>
              <Input
                type="date"
                value={form.returnDate}
                onChange={(e) => setForm({ ...form, returnDate: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Hạn hiệu lực báo giá</label>
              <Input
                type="date"
                value={form.validUntil}
                onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
              />
            </div>
          </div>

          {/* Pricing Parameters */}
          <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-6">
            <div>
              <label className="mb-1 block text-[11px] font-medium">Khách tính giá</label>
              <Input
                type="number"
                min={1}
                value={form.payingPax}
                onChange={(e) => setForm({ ...form, payingPax: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">FOC (Miễn phí)</label>
              <Input
                type="number"
                min={0}
                value={form.focPax}
                onChange={(e) => setForm({ ...form, focPax: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Loại tiền</label>
              <Select
                value={form.currencyCode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    currencyCode: e.target.value,
                    exchangeRate: DEFAULT_RATES[e.target.value] ?? 1,
                  })
                }
              >
                {Object.keys(DEFAULT_RATES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Tỷ giá quy VND</label>
              <Input
                type="number"
                step="0.01"
                value={form.exchangeRate}
                onChange={(e) => setForm({ ...form, exchangeRate: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Cách tính lãi</label>
              <Select
                value={form.pricingMode}
                onChange={(e) =>
                  setForm({ ...form, pricingMode: e.target.value as PricingMode })
                }
              >
                <option value="MARKUP">Markup (%)</option>
                <option value="MARGIN">Margin (%)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">Lợi nhuận (%)</label>
              <Input
                type="number"
                min={0}
                max={90}
                value={form.targetProfitPercent}
                onChange={(e) =>
                  setForm({ ...form, targetProfitPercent: Number(e.target.value) })
                }
              />
            </div>
          </div>

          {/* Cost Items */}
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Chi tiết hạng mục chi phí (Cost Calculator)</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      category: "TICKET",
                      description: "Vé tham quan",
                      costBasis: "PER_PAX",
                      quantity: 1,
                      unitCostOriginal: 200000,
                      currencyCode: "VND",
                      exchangeRate: 1,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm hạng mục
              </Button>
            </div>

            {items.map((item, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <Select
                  className="sm:col-span-2"
                  value={item.category}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it, i) =>
                        i === idx ? { ...it, category: e.target.value as ExpenseCategory } : it
                      )
                    )
                  }
                >
                  <option value="TRANSPORT">Xe</option>
                  <option value="HOTEL">Khách sạn</option>
                  <option value="RESTAURANT">Ăn uống</option>
                  <option value="GUIDE">HDV</option>
                  <option value="TICKET">Vé tham quan</option>
                  <option value="OPERATION">Vận hành</option>
                  <option value="OTHER">Khác</option>
                </Select>
                <Input
                  className="sm:col-span-4"
                  value={item.description}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it, i) =>
                        i === idx ? { ...it, description: e.target.value } : it
                      )
                    )
                  }
                />
                <Select
                  className="sm:col-span-2"
                  value={item.costBasis}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it, i) =>
                        i === idx ? { ...it, costBasis: e.target.value as CostBasis } : it
                      )
                    )
                  }
                >
                  <option value="PER_GROUP">Theo đoàn</option>
                  <option value="PER_PAX">Theo khách</option>
                  <option value="PER_ROOM">Theo phòng</option>
                </Select>
                <Input
                  type="number"
                  className="sm:col-span-1"
                  value={item.quantity}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it, i) =>
                        i === idx ? { ...it, quantity: Number(e.target.value) } : it
                      )
                    )
                  }
                />
                <Input
                  type="number"
                  className="sm:col-span-2"
                  value={item.unitCostOriginal}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it, i) =>
                        i === idx ? { ...it, unitCostOriginal: Number(e.target.value) } : it
                      )
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="sm:col-span-1"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            ))}
          </div>

          {/* Live Calculation Summary */}
          <div className="grid gap-3 rounded-lg border border-accent/30 bg-accent/5 p-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-muted-foreground">Tổng chi phí dự kiến</p>
              <p className="text-sm font-semibold text-foreground">
                {formatCompactVnd(liveCalc.totalCostVnd)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Giá bán đề xuất ({form.currencyCode})</p>
              <p className="text-sm font-semibold text-primary">
                {formatCurrency(liveCalc.totalSellOriginal, form.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">
                Đơn giá / khách ({liveCalc.payingPax} tính giá)
              </p>
              <p className="text-sm font-semibold text-accent">
                {formatCurrency(liveCalc.sellPricePerPaxOriginal, form.currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Lợi nhuận mục tiêu (VND)</p>
              <p className="text-sm font-semibold text-success">
                {formatCompactVnd(liveCalc.estimatedProfitVnd)}
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Ghi chú báo giá</label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Lưu Báo giá"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Branded Print / PDF Preview Modal */}
      <Modal
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        title="Bản in Báo giá — VietNam Holiday"
        size="lg"
      >
        {previewQuote && (
          <div className="space-y-4 text-sm">
            <div className="flex items-start justify-between border-b pb-4">
              <div>
                <h2 className="text-lg font-bold text-navy-800 dark:text-white">
                  VIETNAM HOLIDAY TRAVEL
                </h2>
                <p className="text-xs text-muted-foreground">
                  Official Tour Quotation • {previewQuote.businessLine}
                </p>
              </div>
              <div className="text-right text-xs">
                <p className="font-semibold">{previewQuote.code}</p>
                <p className="text-muted-foreground">
                  Tiền tệ: {previewQuote.currencyCode} (Tỷ giá: {previewQuote.exchangeRate})
                </p>
              </div>
            </div>
            <div>
              <p className="font-semibold">{previewQuote.title}</p>
              <p className="text-xs text-muted-foreground">
                Kính gửi:{" "}
                {previewQuote.travelAgent?.companyName ||
                  previewQuote.customer?.fullName ||
                  "Quý khách hàng"}
              </p>
            </div>
            {previewQuote.versions[0] && (
              <div className="rounded-md border p-4">
                <div className="flex justify-between py-1">
                  <span className="text-muted-foreground">Tổng giá bán:</span>
                  <span className="font-bold">
                    {formatCurrency(
                      Number(previewQuote.versions[0].totalSellOriginal),
                      previewQuote.currencyCode
                    )}
                  </span>
                </div>
                {previewQuote.versions[0].paxTiers[0] && (
                  <div className="flex justify-between py-1">
                    <span className="text-muted-foreground">
                      Đơn giá / khách ({previewQuote.versions[0].paxTiers[0].tierLabel}):
                    </span>
                    <span className="font-semibold text-accent">
                      {formatCurrency(
                        Number(previewQuote.versions[0].paxTiers[0].sellPricePerPaxOriginal),
                        previewQuote.currencyCode
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 print:hidden">
              <Button variant="outline" onClick={() => setPreviewQuote(null)}>
                Đóng
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                In / Lưu PDF
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
