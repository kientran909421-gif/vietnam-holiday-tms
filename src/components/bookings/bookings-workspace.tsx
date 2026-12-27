"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { formatCurrency } from "@/lib/utils";

interface BookingRow {
  id: string;
  code: string;
  businessLine: "DOMESTIC" | "INBOUND";
  departureDate: string;
  returnDate: string;
  totalPax: number;
  currencyCode: string;
  totalAmountOriginal: string;
  paidAmountOriginal: string;
  balanceDueOriginal: string;
  status: string;
  tour: { code: string; name: string };
  departure?: { code: string; status: string } | null;
  customer?: { fullName: string } | null;
  travelAgent?: { companyName: string } | null;
}

const BOOKING_STATUSES = [
  "NEW",
  "PENDING",
  "QUOTATION_SENT",
  "CONFIRMED",
  "PARTIALLY_PAID",
  "FULLY_PAID",
  "OPERATING",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
];

export function BookingsWorkspace() {
  const { businessLine } = useBusinessLine();
  const [bookings, setBookings] = React.useState<BookingRow[]>([]);
  const [tours, setTours] = React.useState<Array<{ id: string; code: string; name: string }>>([]);
  const [customers, setCustomers] = React.useState<Array<{ id: string; fullName: string }>>([]);
  const [agents, setAgents] = React.useState<Array<{ id: string; companyName: string }>>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusModal, setStatusModal] = React.useState<BookingRow | null>(null);
  const [newStatus, setNewStatus] = React.useState("CONFIRMED");
  const [statusReason, setStatusReason] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [form, setForm] = React.useState({
    businessLine: "DOMESTIC",
    tourId: "",
    customerId: "",
    travelAgentId: "",
    departureDate: "",
    returnDate: "",
    adultCount: "2",
    childCount: "0",
    focCount: "0",
    currencyCode: "VND",
    exchangeRate: "1",
    totalAmountOriginal: "9000000",
    depositRequiredOriginal: "3000000",
    specialRequests: "",
  });

  const fetchBookings = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings?businessLine=${businessLine}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải danh sách Booking");
      setBookings(json.bookings ?? []);
      setTours(json.tours ?? []);
      setCustomers(json.customers ?? []);
      setAgents(json.agents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải Booking");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  async function handleCreateBooking(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          customerId: form.customerId || null,
          travelAgentId: form.travelAgentId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Không thể tạo Booking");
        return;
      }
      setCreateOpen(false);
      fetchBookings();
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!statusModal) return;
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/bookings/${statusModal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus, reason: statusReason }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Cập nhật thất bại");
        return;
      }
      setStatusModal(null);
      setStatusReason("");
      fetchBookings();
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBooking(id: string) {
    if (!confirm("Xác nhận xóa mềm Booking này? (Hệ thống sẽ chặn nếu đã có thanh toán)")) {
      return;
    }
    const res = await fetch(`/api/bookings/${id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể xóa Booking");
      return;
    }
    fetchBookings();
  }

  const columns: ColumnDef<BookingRow>[] = [
    {
      accessorKey: "code",
      header: "Mã BK",
      cell: ({ row }) => (
        <Link
          href={`/bookings/${row.original.id}`}
          className="font-semibold text-accent underline-offset-4 hover:underline"
        >
          {row.original.code}
        </Link>
      ),
    },
    {
      id: "tour",
      header: "Tour & Chuyến đi",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-foreground">{row.original.tour.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.departure?.code || "Chưa gắn Departure"} •{" "}
            {row.original.departureDate.slice(0, 10)} → {row.original.returnDate.slice(0, 10)}
          </p>
        </div>
      ),
    },
    {
      id: "client",
      header: "Khách hàng / Đại lý",
      cell: ({ row }) =>
        row.original.travelAgent?.companyName ||
        row.original.customer?.fullName ||
        "Khách lẻ",
    },
    {
      accessorKey: "totalPax",
      header: "Khách",
      cell: ({ row }) => `${row.original.totalPax} pax`,
    },
    {
      id: "amounts",
      header: "Giá trị / Còn lại",
      cell: ({ row }) => (
        <div className="text-xs">
          <p className="font-semibold">
            {formatCurrency(Number(row.original.totalAmountOriginal), row.original.currencyCode)}
          </p>
          <p className="text-muted-foreground">
            Còn lại:{" "}
            {formatCurrency(Number(row.original.balanceDueOriginal), row.original.currencyCode)}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.status === "FULLY_PAID" || row.original.status === "COMPLETED"
              ? "success"
              : row.original.status === "CANCELLED" || row.original.status === "REFUNDED"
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
      header: "",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFormError(null);
              setStatusModal(row.original);
              setNewStatus(row.original.status);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Trạng thái
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDeleteBooking(row.original.id)}
            title="Xóa booking (chỉ áp dụng nếu chưa thu tiền)"
          >
            <Trash2 className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Quản lý Booking
          </h1>
          <p className="text-xs text-muted-foreground">
            Theo dõi vòng đời 10 trạng thái, liên kết Departure tự động, công nợ phải thu và lịch sử thao tác
          </p>
        </div>
        <Button
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Tạo Booking mới
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={fetchBookings} />
      ) : (
        <DataTable
          columns={columns}
          data={bookings}
          isLoading={loading}
          searchPlaceholder="Tìm mã booking, tên tour, khách hàng..."
          emptyTitle="Chưa có Booking nào"
          emptyDescription="Tạo trực tiếp hoặc chuyển đổi từ Báo giá đã xác nhận."
        />
      )}

      {/* Create Booking Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo Booking mới"
        description="Hệ thống tự động tạo Departure, Operation Sheet và Công nợ phải thu (AR)."
      >
        <form onSubmit={handleCreateBooking} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Mảng kinh doanh *</label>
              <Select
                value={form.businessLine}
                onChange={(e) => setForm({ ...form, businessLine: e.target.value })}
              >
                <option value="DOMESTIC">Nội địa (Domestic)</option>
                <option value="INBOUND">Quốc tế (Inbound)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Sản phẩm Tour *</label>
              <Select
                required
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
              <label className="mb-1 block text-xs font-medium">Khách hàng</label>
              <Select
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
              >
                <option value="">-- Không chọn --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Đại lý gửi khách</label>
              <Select
                value={form.travelAgentId}
                onChange={(e) => setForm({ ...form, travelAgentId: e.target.value })}
              >
                <option value="">-- Không chọn --</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.companyName}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Ngày khởi hành *</label>
              <Input
                type="date"
                required
                value={form.departureDate}
                onChange={(e) => setForm({ ...form, departureDate: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Ngày kết thúc *</label>
              <Input
                type="date"
                required
                value={form.returnDate}
                onChange={(e) => setForm({ ...form, returnDate: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Người lớn / Trẻ em / FOC</label>
              <div className="grid grid-cols-3 gap-2">
                <Input
                  type="number"
                  min={1}
                  value={form.adultCount}
                  onChange={(e) => setForm({ ...form, adultCount: e.target.value })}
                />
                <Input
                  type="number"
                  min={0}
                  value={form.childCount}
                  onChange={(e) => setForm({ ...form, childCount: e.target.value })}
                />
                <Input
                  type="number"
                  min={0}
                  value={form.focCount}
                  onChange={(e) => setForm({ ...form, focCount: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Tổng giá trị ({form.currencyCode}) *</label>
              <Input
                type="number"
                required
                value={form.totalAmountOriginal}
                onChange={(e) => setForm({ ...form, totalAmountOriginal: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Yêu cầu đặc biệt</label>
            <Textarea
              value={form.specialRequests}
              onChange={(e) => setForm({ ...form, specialRequests: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Tạo Booking"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Status Modal */}
      <Modal
        open={Boolean(statusModal)}
        onClose={() => setStatusModal(null)}
        title={`Cập nhật trạng thái — ${statusModal?.code ?? ""}`}
        description="Mọi thay đổi trạng thái đều được ghi vào BookingStatusHistory. Hủy booking đã thu tiền sẽ tự động tạo yêu cầu Hoàn tiền."
        size="md"
      >
        <form onSubmit={handleUpdateStatus} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium">Trạng thái mới</label>
            <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
              {BOOKING_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Lý do thay đổi *</label>
            <Textarea
              required
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Ghi rõ lý do xác nhận, hoãn hoặc hủy tour..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setStatusModal(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Cập nhật"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
