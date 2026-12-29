"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRightCircle, CheckCircle2, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { FormDialog } from "@/components/ui/form-dialog";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { errorText, sendJson } from "@/lib/client-api";
import { CURRENCIES, EXPENSE_CATEGORIES, type RateRow } from "@/lib/form-options";
import {
  EMPTY_AGENT_DETAILS,
  readAgentDetails,
  type AgentDetails,
} from "@/lib/quotations/agent-details";
import { AgentDetailsFields, AgentQuoteSheet, type QuoteCompany } from "./agent-quote";
import { useApiData } from "@/lib/use-api-data";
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
  departureDate: string | null;
  returnDate: string | null;
  tour?: { id: string; code: string; name: string } | null;
  customer?: { id: string; fullName: string } | null;
  travelAgent?: { id: string; companyName: string } | null;
  booking?: { id: string; code: string } | null;
  versions: Array<{
    versionNumber: number;
    pricingMode: PricingMode;
    targetProfitPercent: string;
    notes: string | null;
    itinerarySnapshot: unknown;
    totalSellOriginal: string;
    estimatedProfitVnd?: string;
    items?: Array<{
      category: ExpenseCategory;
      description: string;
      costBasis: CostBasis;
      quantity: string;
      unitCostOriginal: string;
      currencyCode: string;
      exchangeRate: string;
    }>;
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

interface QuotationsResponse {
  quotations: QuotationRow[];
  canViewCosts: boolean;
  tours: LookupTour[];
  customers: LookupCustomer[];
  agents: LookupAgent[];
  exchangeRates: RateRow[];
  company: QuoteCompany | null;
  permissions: Record<string, string>;
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Nháp",
  PENDING_APPROVAL: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  SENT: "Đã gửi khách",
  CONFIRMED: "Đã thành Booking",
  REJECTED: "Bị từ chối",
  EXPIRED: "Hết hạn",
};

interface CostItem {
  category: ExpenseCategory;
  description: string;
  costBasis: CostBasis;
  quantity: number;
  unitCostOriginal: number;
  currencyCode: string;
  exchangeRate: number;
}

const EMPTY_FORM = {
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
};

const vndItem = (
  category: ExpenseCategory,
  description: string,
  costBasis: CostBasis,
  quantity: number,
  unitCostOriginal: number
): CostItem => ({
  category,
  description,
  costBasis,
  quantity,
  unitCostOriginal,
  currencyCode: "VND",
  exchangeRate: 1,
});

const SAMPLE_ITEMS: CostItem[] = [
  vndItem("TRANSPORT", "Xe du lịch 29 chỗ đón tiễn & tham quan", "PER_GROUP", 3, 3200000),
  vndItem("HOTEL", "Khách sạn 4 sao (phòng DBL/TWN)", "PER_ROOM", 2, 1600000),
  vndItem("RESTAURANT", "Ăn chính theo chương trình", "PER_PAX", 5, 220000),
  vndItem("GUIDE", "Hướng dẫn viên suốt tuyến", "PER_GROUP", 3, 1200000),
];

export function QuotationsWorkspace() {
  const { businessLine } = useBusinessLine();
  const searchParams = useSearchParams();
  const { data, loading, error, reload } = useApiData<QuotationsResponse>(
    `/api/quotations?businessLine=${businessLine}`
  );
  const permissions = data?.permissions ?? {};
  const canEdit = Boolean(permissions["quotations:edit"]);
  const [editing, setEditing] = React.useState<QuotationRow | "new" | null>(null);
  const [rejecting, setRejecting] = React.useState<QuotationRow | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [previewQuote, setPreviewQuote] = React.useState<QuotationRow | null>(null);
  const [form, setForm] = React.useState(EMPTY_FORM);
  const [items, setItems] = React.useState<CostItem[]>(SAMPLE_ITEMS);
  const [agentDetails, setAgentDetails] = React.useState<AgentDetails>(EMPTY_AGENT_DETAILS);
  const row = editing === "new" ? null : editing;
  const dayCount =
    form.departureDate && form.returnDate
      ? Math.round((Date.parse(form.returnDate) - Date.parse(form.departureDate)) / 86_400_000) + 1
      : 0;

  /** 0 when no rate was saved: the user then has to type one, and the server refuses 0. */
  const rateOf = React.useCallback(
    (currency: string) =>
      currency === "VND"
        ? 1
        : Number(data?.exchangeRates.find((r) => r.fromCurrency === currency)?.sellRate ?? 0),
    [data?.exchangeRates]
  );

  const patchItem = (index: number, patch: Partial<CostItem>) =>
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  const openNew = React.useCallback(
    (preset: Partial<typeof EMPTY_FORM> = {}) => {
      const currencyCode = preset.businessLine === "INBOUND" ? "USD" : "VND";
      setForm({ ...EMPTY_FORM, currencyCode, exchangeRate: rateOf(currencyCode), ...preset });
      setItems(SAMPLE_ITEMS);
      setAgentDetails(EMPTY_AGENT_DETAILS);
      setFormError(null);
      setEditing("new");
    },
    [rateOf]
  );

  function openEdit(q: QuotationRow) {
    const v = q.versions[0];
    setForm({
      businessLine: q.businessLine,
      title: q.title,
      tourId: q.tour?.id ?? "",
      customerId: q.customer?.id ?? "",
      travelAgentId: q.travelAgent?.id ?? "",
      departureDate: q.departureDate?.slice(0, 10) ?? "",
      returnDate: q.returnDate?.slice(0, 10) ?? "",
      validUntil: q.validUntil?.slice(0, 10) ?? "",
      currencyCode: q.currencyCode,
      exchangeRate: Number(q.exchangeRate),
      pricingMode: v?.pricingMode ?? "MARKUP",
      targetProfitPercent: Number(v?.targetProfitPercent ?? 18),
      payingPax: v?.paxTiers[0]?.payingPax ?? 1,
      focPax: v?.paxTiers[0]?.focPax ?? 0,
      notes: v?.notes ?? "",
    });
    setAgentDetails(readAgentDetails(v?.itinerarySnapshot) ?? EMPTY_AGENT_DETAILS);
    setItems(
      (v?.items ?? []).map((it) => ({
        category: it.category,
        description: it.description,
        costBasis: it.costBasis,
        quantity: Number(it.quantity),
        unitCostOriginal: Number(it.unitCostOriginal),
        currencyCode: it.currencyCode,
        exchangeRate: Number(it.exchangeRate),
      }))
    );
    setFormError(null);
    setEditing(q);
  }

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

  // Opened from CRM: the customer or agent is already chosen. Runs once, when the rates are loaded.
  const handledParams = React.useRef(false);
  React.useEffect(() => {
    if (!data || handledParams.current) return;
    handledParams.current = true;
    const customerId = searchParams.get("customerId") ?? "";
    const travelAgentId = searchParams.get("travelAgentId") ?? "";
    if (customerId || travelAgentId) {
      openNew({
        businessLine: searchParams.get("businessLine") === "INBOUND" ? "INBOUND" : "DOMESTIC",
        customerId,
        travelAgentId,
      });
    }
  }, [data, searchParams, openNew]);

  /** For one-click actions, which have no form to show an error in. */
  async function act(id: string, path: "approve" | "convert", body?: unknown) {
    setBusyId(id);
    try {
      await sendJson("POST", `/api/quotations/${id}/${path}`, body);
      reload();
    } catch (e) {
      alert(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await sendJson("POST", row ? `/api/quotations/${row.id}/versions` : "/api/quotations", {
        ...form,
        tourId: form.tourId || null,
        customerId: form.customerId || null,
        travelAgentId: form.travelAgentId || null,
        items,
        agentDetails: form.businessLine === "INBOUND" ? agentDetails : null,
      });
      setEditing(null);
      reload();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  // Older quotations have no sheet for the agent and keep the short print.
  const previewAgent =
    previewQuote?.businessLine === "INBOUND"
      ? readAgentDetails(previewQuote.versions[0]?.itinerarySnapshot)
      : null;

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
            {data?.canViewCosts && v.estimatedProfitVnd !== undefined && (
              <p className="text-xs text-muted-foreground">
                Lãi dự kiến: {formatCompactVnd(Number(v.estimatedProfitVnd))}
              </p>
            )}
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
          {STATUS_LABELS[row.original.status] ?? row.original.status}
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
          {canEdit && !row.original.booking && row.original.status !== "CONFIRMED" && (
            <Button variant="ghost" size="sm" onClick={() => openEdit(row.original)}>
              <Pencil className="h-3.5 w-3.5" />
              Sửa
            </Button>
          )}
          {canEdit && ["DRAFT", "REJECTED"].includes(row.original.status) && (
            <Button
              variant="outline"
              size="sm"
              disabled={busyId === row.original.id}
              onClick={() => act(row.original.id, "approve", { action: "SUBMIT" })}
            >
              Trình duyệt
            </Button>
          )}
          {permissions["quotations:approve"] && row.original.status === "PENDING_APPROVAL" && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busyId === row.original.id}
                onClick={() => act(row.original.id, "approve", { action: "APPROVE" })}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                Duyệt
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRejecting(row.original)}>
                Từ chối
              </Button>
            </>
          )}
          {canEdit && row.original.status === "APPROVED" && (
            <Button
              variant="outline"
              size="sm"
              disabled={busyId === row.original.id}
              onClick={() => act(row.original.id, "approve", { action: "SEND" })}
            >
              Đã gửi khách
            </Button>
          )}
          {row.original.booking ? (
            <Link href={`/bookings/${row.original.booking.id}`}>
              <Badge variant="outline" className="cursor-pointer hover:bg-muted">
                {row.original.booking.code}
              </Badge>
            </Link>
          ) : (
            permissions["bookings:create"] &&
            ["APPROVED", "SENT"].includes(row.original.status) && (
              <Button
                variant="accent"
                size="sm"
                disabled={busyId === row.original.id}
                onClick={() => act(row.original.id, "convert")}
              >
                <ArrowRightCircle className="h-3.5 w-3.5" />
                Thành Booking
              </Button>
            )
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
        {permissions["quotations:create"] && (
          <Button onClick={() => openNew()}>
            <Plus className="h-4 w-4" />
            Lập Báo giá mới
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable
          columns={columns}
          data={data?.quotations ?? []}
          isLoading={loading}
          searchPlaceholder="Tìm mã báo giá, tiêu đề, khách hàng..."
          emptyTitle="Chưa có báo giá nào"
          emptyDescription="Nhấn 'Lập Báo giá mới' để mở Cost Calculator tính giá tour Domestic hoặc Inbound."
        />
      )}

      {/* Quotation Builder Modal */}
      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={row ? `Sửa báo giá ${row.code}` : "Lập dự toán & Báo giá Tour"}
        description={
          row
            ? "Lưu thành phiên bản mới, báo giá trở về Nháp và cần duyệt lại."
            : "Tỷ giá được giữ nguyên từ lúc lưu báo giá."
        }
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
                disabled={Boolean(row)}
                value={form.businessLine}
                onChange={(e) => {
                  const bl = e.target.value as "DOMESTIC" | "INBOUND";
                  const cur = bl === "INBOUND" ? "USD" : "VND";
                  setForm({
                    ...form,
                    businessLine: bl,
                    tourId: "",
                    currencyCode: cur,
                    exchangeRate: rateOf(cur),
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
                {(data?.tours ?? [])
                  .filter((t) => t.businessLine === form.businessLine)
                  .map((t) => (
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
                {data?.customers.map((c) => (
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
                {data?.agents.map((a) => (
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
                    exchangeRate: rateOf(e.target.value),
                  })
                }
              >
                {CURRENCIES.map((c) => (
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
                step="any"
                disabled={form.currencyCode === "VND"}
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
                    vndItem("TICKET", "Vé tham quan", "PER_PAX", 1, 200000),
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
                  aria-label="Hạng mục"
                  className="sm:col-span-2"
                  value={item.category}
                  onChange={(e) =>
                    patchItem(idx, { category: e.target.value as ExpenseCategory })
                  }
                >
                  {Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label="Mô tả"
                  className="sm:col-span-3"
                  value={item.description}
                  onChange={(e) => patchItem(idx, { description: e.target.value })}
                />
                <Select
                  aria-label="Cách tính"
                  className="sm:col-span-2"
                  value={item.costBasis}
                  onChange={(e) => patchItem(idx, { costBasis: e.target.value as CostBasis })}
                >
                  <option value="PER_GROUP">Theo đoàn</option>
                  <option value="PER_PAX">Theo khách</option>
                  <option value="PER_ROOM">Theo phòng</option>
                </Select>
                <Input
                  aria-label="Số lượng"
                  type="number"
                  min={0}
                  step="any"
                  className="px-2 sm:col-span-1"
                  value={item.quantity}
                  onChange={(e) => patchItem(idx, { quantity: Number(e.target.value) })}
                />
                <Input
                  aria-label="Đơn giá"
                  type="number"
                  min={0}
                  step="any"
                  className="px-2 sm:col-span-2"
                  value={item.unitCostOriginal}
                  onChange={(e) => patchItem(idx, { unitCostOriginal: Number(e.target.value) })}
                />
                <Select
                  aria-label="Loại tiền"
                  className="px-1 sm:col-span-1"
                  value={item.currencyCode}
                  onChange={(e) =>
                    patchItem(idx, {
                      currencyCode: e.target.value,
                      exchangeRate: rateOf(e.target.value),
                    })
                  }
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Xóa hạng mục"
                  className="sm:col-span-1"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
                {item.currencyCode !== "VND" && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-12">
                    Tỷ giá 1 {item.currencyCode} =
                    <Input
                      type="number"
                      min={0}
                      step="any"
                      className="h-7 w-32"
                      value={item.exchangeRate}
                      onChange={(e) => patchItem(idx, { exchangeRate: Number(e.target.value) })}
                    />
                    VND
                  </label>
                )}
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

          {form.businessLine === "INBOUND" && (
            <AgentDetailsFields
              value={agentDetails}
              currency={form.currencyCode}
              dayCount={dayCount}
              onChange={setAgentDetails}
            />
          )}

          <div>
            <label className="mb-1 block text-xs font-medium">Ghi chú báo giá</label>
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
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
        {previewQuote && previewAgent && previewQuote.versions[0]?.paxTiers[0] && (
          <div className="space-y-4">
            <AgentQuoteSheet
              quote={{
                code: previewQuote.code,
                title: previewQuote.title,
                agent: previewQuote.travelAgent?.companyName ?? "",
                currency: previewQuote.currencyCode,
                period: [previewQuote.departureDate, previewQuote.returnDate]
                  .flatMap((d) => (d ? [d.slice(0, 10)] : []))
                  .join(" - "),
                validUntil: previewQuote.validUntil?.slice(0, 10) ?? null,
                tierLabel: previewQuote.versions[0].paxTiers[0].tierLabel,
                pricePerPax: Number(previewQuote.versions[0].paxTiers[0].sellPricePerPaxOriginal),
              }}
              details={previewAgent}
              company={data?.company ?? null}
            />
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
        {previewQuote && !previewAgent && (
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

      {rejecting && (
        <FormDialog
          title={`Từ chối báo giá ${rejecting.code}`}
          fields={[{ name: "reason", label: "Lý do từ chối", type: "textarea", required: true }]}
          submitLabel="Từ chối"
          onSubmit={async (values) => {
            await sendJson("POST", `/api/quotations/${rejecting.id}/approve`, {
              action: "REJECT",
              ...values,
            });
            reload();
          }}
          onClose={() => setRejecting(null)}
        />
      )}
    </div>
  );
}
