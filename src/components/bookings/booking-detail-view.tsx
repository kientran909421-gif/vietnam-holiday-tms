"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  CreditCard,
  FileSpreadsheet,
  Plus,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { formatCompactVnd, formatCurrency } from "@/lib/utils";

interface BookingDetailResponse {
  booking: {
    id: string;
    code: string;
    businessLine: "DOMESTIC" | "INBOUND";
    departureDate: string;
    returnDate: string;
    adultCount: number;
    childCount: number;
    focCount: number;
    totalPax: number;
    currencyCode: string;
    exchangeRate: string;
    totalAmountOriginal: string;
    totalAmountVnd: string;
    paidAmountOriginal: string;
    balanceDueOriginal: string;
    status: string;
    specialRequests: string | null;
    tour: { code: string; name: string; departureCity: string; destinations: string[] };
    quotation?: { id: string; code: string; title: string; status: string } | null;
    customer?: { code: string; fullName: string; phone: string | null; email: string | null } | null;
    travelAgent?: { code: string; companyName: string; market: string } | null;
    salesStaff: { fullName: string };
    passengers: Array<{
      id: string;
      pickupPoint: string | null;
      roomPreference: string | null;
      passenger: {
        fullName: string;
        passportName: string | null;
        passengerType: string;
        nationality: string | null;
        idCardOrPassport: string | null;
        visaStatus: string | null;
        dietaryNotes: string | null;
      };
    }>;
    payments: Array<{
      id: string;
      receiptNo: string;
      originalAmount: string;
      currencyCode: string;
      vndAmount: string;
      paymentDate: string;
      paymentMethod: string;
    }>;
    statusHistory: Array<{
      id: string;
      fromStatus: string | null;
      toStatus: string;
      reason: string | null;
      createdAt: string;
      changedBy: { email: string };
    }>;
    departure?: {
      id: string;
      code: string;
      status: string;
      isLocked: boolean;
      guideAssignments: Array<{ guide: { fullName: string; phone: string } }>;
      vehicleAssignments: Array<{ vehicle: { plateNumber: string; seatCapacity: number } }>;
      serviceOrders: Array<{
        id: string;
        code: string;
        serviceCategory: string;
        status: string;
        supplier: { name: string };
      }>;
      operationTasks: Array<{ id: string; title: string; phase: string; status: string }>;
    } | null;
  };
  financialSummary: {
    canViewProfit: boolean;
    revenueVnd: number;
    plannedCostVnd: number | null;
    actualCostVnd: number | null;
    estimatedProfitVnd: number | null;
    actualProfitVnd: number | null;
  };
  permissions: Record<string, string>;
}

export function BookingDetailView({ bookingId }: { bookingId: string }) {
  const [data, setData] = React.useState<BookingDetailResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [paxOpen, setPaxOpen] = React.useState(false);
  const [payOpen, setPayOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [paxForm, setPaxForm] = React.useState({
    fullName: "",
    passportName: "",
    passengerType: "ADULT",
    nationality: "",
    idCardOrPassport: "",
    visaStatus: "",
    dietaryNotes: "",
    pickupPoint: "",
    roomType: "DBL",
  });

  const [payForm, setPayForm] = React.useState({
    paymentType: "DEPOSIT",
    paymentMethod: "BANK_TRANSFER",
    originalAmount: "",
    exchangeRate: "1",
    paymentDate: new Date().toISOString().slice(0, 10),
    referenceNo: "",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải chi tiết Booking");
      setData(json);
      setPayForm((p) => ({
        ...p,
        originalAmount: String(json.booking.balanceDueOriginal ?? ""),
        exchangeRate: String(json.booking.exchangeRate ?? "1"),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải Booking");
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  React.useEffect(() => {
    load();
  }, [load]);

  async function handleAddPassenger(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/passengers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paxForm),
      });
      if (res.ok) {
        setPaxOpen(false);
        setPaxForm({
          fullName: "",
          passportName: "",
          passengerType: "ADULT",
          nationality: "",
          idCardOrPassport: "",
          visaStatus: "",
          dietaryNotes: "",
          pickupPoint: "",
          roomType: "DBL",
        });
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      const res = await fetch("/api/finance/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: data.booking.id,
          currencyCode: data.booking.currencyCode,
          ...payForm,
        }),
      });
      if (res.ok) {
        setPayOpen(false);
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Skeleton className="h-72 w-full" />;
  if (error || !data) return <ErrorState message={error || "Không tìm thấy Booking"} onRetry={load} />;

  const { booking, financialSummary, permissions } = data;
  const canEditBooking = Boolean(permissions["bookings:edit"]);
  const canCreatePayment = Boolean(permissions["finance:create"]);
  const hasGuideAndVehicle =
    (booking.departure?.guideAssignments.length ?? 0) > 0 &&
    (booking.departure?.vehicleAssignments.length ?? 0) > 0;

  const pipelineSteps = [
    {
      label: "1. Sales & CRM",
      detail: booking.travelAgent?.companyName || booking.customer?.fullName || "Khách lẻ",
      done: true,
      icon: Users,
    },
    {
      label: "2. Báo giá",
      detail: booking.quotation?.code || "Đặt trực tiếp",
      done: true,
      icon: FileSpreadsheet,
    },
    {
      label: "3. Booking & Pax",
      detail: `${booking.code} (${booking.passengers.length}/${booking.totalPax} pax)`,
      done: booking.status !== "NEW",
      icon: CheckCircle2,
    },
    {
      label: "4. Điều hành Tour",
      detail: booking.departure
        ? `${booking.departure.code} (${hasGuideAndVehicle ? "Đủ HDV & Xe" : "Thiếu HDV/Xe"})`
        : "Chưa tạo đoàn",
      done: hasGuideAndVehicle,
      icon: Compass,
    },
    {
      label: "5. Kế toán & Quyết toán",
      detail: booking.departure?.isLocked
        ? "Đã chốt sổ"
        : Number(booking.balanceDueOriginal) <= 0
        ? "Đã thu đủ"
        : `Còn nợ ${formatCurrency(Number(booking.balanceDueOriginal), booking.currencyCode)}`,
      done: Boolean(booking.departure?.isLocked),
      icon: Wallet,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/bookings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border bg-card hover:bg-muted"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">{booking.code}</h1>
              <Badge variant={booking.businessLine === "INBOUND" ? "accent" : "secondary"}>
                {booking.businessLine}
              </Badge>
              <Badge variant="outline">{booking.status}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {booking.tour.name} • {booking.departureDate.slice(0, 10)} →{" "}
              {booking.returnDate.slice(0, 10)} • Sales: {booking.salesStaff.fullName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canEditBooking && (
            <Button variant="outline" onClick={() => setPaxOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Thêm hành khách
            </Button>
          )}
          {canCreatePayment && Number(booking.balanceDueOriginal) > 0 && (
            <Button variant="accent" onClick={() => setPayOpen(true)}>
              <CreditCard className="h-4 w-4" />
              Thu tiền nhanh
            </Button>
          )}
          <Link href="/operations">
            <Button>
              <Compass className="h-4 w-4" />
              Mở Điều hành
            </Button>
          </Link>
        </div>
      </div>

      {/* 5-Stage End-to-End Connected Pipeline */}
      <div className="grid gap-3 md:grid-cols-5">
        {pipelineSteps.map((step) => {
          const Icon = step.icon;
          return (
            <Card
              key={step.label}
              className={step.done ? "border-accent/50 bg-accent/5" : "border-border"}
            >
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {step.label}
                  </span>
                  <Icon
                    className={`h-4 w-4 ${step.done ? "text-accent" : "text-muted-foreground"}`}
                  />
                </div>
                <p className="mt-1.5 truncate text-xs font-medium text-foreground">{step.detail}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Main Content Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Passengers + Operations Handoff */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>
                  Danh sách Hành khách & Rooming ({booking.passengers.length}/{booking.totalPax})
                </CardTitle>
                <CardDescription>
                  Tự động đồng bộ sang Operation Sheet của bộ phận Điều hành (không phải nhập lại)
                </CardDescription>
              </div>
              {canEditBooking && (
                <Button size="sm" variant="outline" onClick={() => setPaxOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Thêm khách
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {booking.passengers.length === 0 ? (
                <EmptyState
                  title="Chưa nhập danh sách hành khách"
                  description="Thêm thông tin khách (CCCD/Hộ chiếu, Visa, ăn uống, loại phòng) để tự động đổ vào Lệnh điều hành."
                />
              ) : (
                <div className="divide-y text-xs">
                  {booking.passengers.map((bp) => (
                    <div key={bp.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold text-foreground">
                          {bp.passenger.fullName}
                          {bp.passenger.passportName ? ` (${bp.passenger.passportName})` : ""}
                        </p>
                        <p className="text-muted-foreground">
                          {bp.passenger.nationality || "—"} • Giấy tờ:{" "}
                          {bp.passenger.idCardOrPassport || "Chưa nhập"}
                          {bp.passenger.dietaryNotes ? ` • Ăn uống: ${bp.passenger.dietaryNotes}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary">{bp.passenger.passengerType}</Badge>
                        {bp.roomPreference && <Badge variant="outline">{bp.roomPreference}</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Liên kết Điều hành — {booking.departure?.code || "Chưa gắn đoàn"}</CardTitle>
              <CardDescription>Trạng thái HDV, Phương tiện, Dịch vụ NCC & Checklist</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded border p-3">
                  <p className="text-muted-foreground">Hướng dẫn viên</p>
                  <p className="mt-1 font-semibold">
                    {booking.departure?.guideAssignments[0]?.guide.fullName || "Chưa phân công"}
                  </p>
                </div>
                <div className="rounded border p-3">
                  <p className="text-muted-foreground">Phương tiện</p>
                  <p className="mt-1 font-semibold">
                    {booking.departure?.vehicleAssignments[0]
                      ? `${booking.departure.vehicleAssignments[0].vehicle.plateNumber} (${booking.departure.vehicleAssignments[0].vehicle.seatCapacity} chỗ)`
                      : "Chưa phân công"}
                  </p>
                </div>
              </div>
              {booking.departure && booking.departure.operationTasks.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <p className="font-semibold text-muted-foreground">Checklist tự động sinh:</p>
                  {booking.departure.operationTasks.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded border px-3 py-2">
                      <span>{t.title}</span>
                      <Badge variant={t.status === "DONE" ? "success" : "warning"}>{t.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Finance + Status Audit History */}
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle>Tài chính & Thanh toán (Multi-Currency)</CardTitle>
              <CardDescription>
                Tỷ giá đóng băng: 1 {booking.currencyCode} = {booking.exchangeRate} VND
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tổng giá trị bán:</span>
                <span className="font-semibold">
                  {formatCurrency(Number(booking.totalAmountOriginal), booking.currencyCode)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Đã thu (Cash-in):</span>
                <span className="font-semibold text-success">
                  {formatCurrency(Number(booking.paidAmountOriginal), booking.currencyCode)}
                </span>
              </div>
              <div className="flex justify-between border-b pb-2">
                <span className="text-muted-foreground">Còn phải thu (AR):</span>
                <span className="font-semibold text-warning">
                  {formatCurrency(Number(booking.balanceDueOriginal), booking.currencyCode)}
                </span>
              </div>

              {financialSummary.canViewProfit ? (
                <div className="space-y-1.5 rounded-md bg-muted/40 p-3">
                  <div className="flex justify-between">
                    <span>Chi phí Dự toán (từ Báo giá/ĐH):</span>
                    <span className="font-medium">
                      {formatCompactVnd(financialSummary.plannedCostVnd ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Chi phí Thực tế:</span>
                    <span className="font-medium">
                      {formatCompactVnd(financialSummary.actualCostVnd ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold text-success">
                    <span>Lợi nhuận Dự kiến / Thực tế:</span>
                    <span>
                      {formatCompactVnd(financialSummary.estimatedProfitVnd ?? 0)} /{" "}
                      {formatCompactVnd(financialSummary.actualProfitVnd ?? 0)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="rounded bg-muted/40 p-2.5 text-muted-foreground">
                  Chi phí vốn & lợi nhuận thực tế được ẩn theo phân quyền vai trò của bạn.
                </p>
              )}

              {booking.payments.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <p className="font-semibold text-muted-foreground">Lịch sử phiếu thu:</p>
                  {booking.payments.map((p) => (
                    <div key={p.id} className="flex justify-between rounded border px-2.5 py-2">
                      <span>
                        {p.receiptNo} ({p.paymentDate.slice(0, 10)})
                      </span>
                      <span className="font-semibold text-success">
                        {formatCurrency(Number(p.originalAmount), p.currencyCode)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Lịch sử trạng thái (Immutable)</CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {booking.statusHistory.map((h) => (
                <div key={h.id} className="py-2">
                  <p className="font-medium">
                    {h.fromStatus ? `${h.fromStatus} → ` : ""}
                    {h.toStatus}
                  </p>
                  <p className="text-muted-foreground">
                    {h.reason || "—"} • {h.changedBy.email}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Add Passenger Modal */}
      <Modal
        open={paxOpen}
        onClose={() => setPaxOpen(false)}
        title={`Thêm Hành khách — ${booking.code}`}
        description="Thông tin nhập 1 lần sẽ tự động hiển thị trên Operation Sheet & Rooming List."
        size="md"
      >
        <form onSubmit={handleAddPassenger} className="space-y-3">
          <Input
            required
            placeholder="Họ và tên *"
            value={paxForm.fullName}
            onChange={(e) => setPaxForm({ ...paxForm, fullName: e.target.value })}
          />
          {booking.businessLine === "INBOUND" && (
            <Input
              placeholder="Họ tên trên Hộ chiếu (VD: KIM MIN JUN)"
              value={paxForm.passportName}
              onChange={(e) => setPaxForm({ ...paxForm, passportName: e.target.value })}
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={paxForm.passengerType}
              onChange={(e) => setPaxForm({ ...paxForm, passengerType: e.target.value })}
            >
              <option value="ADULT">Người lớn (ADULT)</option>
              <option value="CHILD">Trẻ em (CHILD)</option>
              <option value="INFANT">Em bé (INFANT)</option>
              <option value="FOC">Miễn phí (FOC)</option>
            </Select>
            <Select
              value={paxForm.roomType}
              onChange={(e) => setPaxForm({ ...paxForm, roomType: e.target.value })}
            >
              <option value="DBL">Phòng Đôi (DBL)</option>
              <option value="TWN">Phòng 2 Giường (TWN)</option>
              <option value="SGL">Phòng Đơn (SGL)</option>
              <option value="TRP">Phòng Ba (TRP)</option>
              <option value="FAMILY">Phòng Gia đình</option>
            </Select>
          </div>
          <Input
            placeholder={
              booking.businessLine === "INBOUND" ? "Số Hộ chiếu (Passport No)" : "Số CCCD / CMND"
            }
            value={paxForm.idCardOrPassport}
            onChange={(e) => setPaxForm({ ...paxForm, idCardOrPassport: e.target.value })}
          />
          {booking.businessLine === "INBOUND" ? (
            <Input
              placeholder="Quốc tịch & Tình trạng Visa (VD: South Korea - eVisa OK)"
              value={paxForm.nationality}
              onChange={(e) => setPaxForm({ ...paxForm, nationality: e.target.value })}
            />
          ) : (
            <Input
              placeholder="Điểm đón khách (VD: Nhà Hát Lớn Hà Nội)"
              value={paxForm.pickupPoint}
              onChange={(e) => setPaxForm({ ...paxForm, pickupPoint: e.target.value })}
            />
          )}
          <Input
            placeholder="Yêu cầu ăn uống / Dị ứng (Halal, Chay...)"
            value={paxForm.dietaryNotes}
            onChange={(e) => setPaxForm({ ...paxForm, dietaryNotes: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPaxOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu hành khách
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Payment Modal (Pre-filled — Zero Re-entry) */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={`Ghi nhận Phiếu thu — ${booking.code}`}
        description="Tự động điền đồng tiền & tỷ giá từ Booking; cập nhật công nợ AR trong ACID transaction."
        size="md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Input
              required
              type="number"
              step="0.01"
              placeholder={`Số tiền (${booking.currencyCode})`}
              value={payForm.originalAmount}
              onChange={(e) => setPayForm({ ...payForm, originalAmount: e.target.value })}
            />
            <Input
              required
              type="number"
              step="0.01"
              placeholder="Tỷ giá thực thu"
              value={payForm.exchangeRate}
              onChange={(e) => setPayForm({ ...payForm, exchangeRate: e.target.value })}
            />
          </div>
          <Select
            value={payForm.paymentMethod}
            onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
          >
            <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
            <option value="CASH">Tiền mặt</option>
            <option value="CARD">Thẻ</option>
            <option value="ONLINE">Cổng thanh toán</option>
          </Select>
          <Input
            type="date"
            required
            value={payForm.paymentDate}
            onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
          />
          <Input
            placeholder="Mã giao dịch / Số UNC ngân hàng"
            value={payForm.referenceNo}
            onChange={(e) => setPayForm({ ...payForm, referenceNo: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Xác nhận thu tiền
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
