"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  CreditCard,
  ClipboardPaste,
  FileSpreadsheet,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  PassengerDialog,
  PassengerImportDialog,
  type BookingPassengerRow,
} from "./passenger-dialogs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { errorText, sendJson, todayVn } from "@/lib/client-api";
import {
  BOOKING_STATUS_LABELS,
  PASSENGER_TYPES,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  REFUND_STATUS_LABELS,
  toOptions,
} from "@/lib/form-options";
import { groupRooms, roomSummary } from "@/lib/departures/rooms";
import { useApiData } from "@/lib/use-api-data";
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
    infantCount: number;
    depositRequiredOriginal: string;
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
    passengers: BookingPassengerRow[];
    payments: Array<{
      id: string;
      receiptNo: string;
      originalAmount: string;
      currencyCode: string;
      vndAmount: string;
      paymentDate: string;
      paymentMethod: string;
      status: string;
    }>;
    refunds: Array<{
      id: string;
      refundNo: string;
      originalAmount: string;
      currencyCode: string;
      status: string;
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
  role: string;
}

export function BookingDetailView({ bookingId }: { bookingId: string }) {
  const { data, loading, error, reload } = useApiData<BookingDetailResponse>(
    `/api/bookings/${bookingId}`
  );
  const [dialog, setDialog] = React.useState<
    "passenger" | "import" | "payment" | "edit" | "refund" | null
  >(null);
  const [editingPassenger, setEditingPassenger] = React.useState<BookingPassengerRow | null>(null);
  const [voiding, setVoiding] = React.useState<{ id: string; receiptNo: string } | null>(null);

  if (loading) return <Skeleton className="h-72 w-full" />;
  if (error || !data)
    return <ErrorState message={error || "Không tìm thấy Booking"} onRetry={reload} />;

  const { booking, financialSummary, permissions } = data;
  const editable = ["NEW", "PENDING", "QUOTATION_SENT", "CONFIRMED", "PARTIALLY_PAID", "FULLY_PAID"];
  const canEditBooking = Boolean(permissions["bookings:edit"]) && editable.includes(booking.status);
  const currency = booking.currencyCode;
  const canRequestRefund =
    booking.status === "CANCELLED" &&
    Number(booking.paidAmountOriginal) > 0 &&
    !booking.refunds.some((r) => r.status !== "REJECTED") &&
    Boolean(permissions["finance:approve"]) &&
    ["SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT"].includes(data.role);
  const close = () => setDialog(null);
  const isCashier = ["SUPER_ADMIN", "ACCOUNTANT"].includes(data.role);
  const canCreatePayment =
    isCashier &&
    Boolean(permissions["finance:create"]) &&
    !["CANCELLED", "REFUNDED"].includes(booking.status);
  const canVoidPayment = isCashier && Boolean(permissions["finance:edit"]);
  const rooms = roomSummary(groupRooms(booking.passengers));

  async function removePassenger(p: BookingPassengerRow) {
    if (!confirm(`Xóa ${p.passenger.fullName} khỏi danh sách?`)) return;
    try {
      await sendJson("DELETE", `/api/bookings/${bookingId}/passengers?passengerId=${p.id}`);
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  const transportOrders = (booking.departure?.serviceOrders ?? []).filter(
    (o) => o.serviceCategory === "TRANSPORT" && o.status !== "CANCELLED"
  );
  const hasGuideAndVehicle =
    (booking.departure?.guideAssignments.length ?? 0) > 0 &&
    ((booking.departure?.vehicleAssignments.length ?? 0) > 0 || transportOrders.length > 0);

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
              <Badge variant="outline">{BOOKING_STATUS_LABELS[booking.status] ?? booking.status}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {booking.tour.name} • {booking.departureDate.slice(0, 10)} →{" "}
              {booking.returnDate.slice(0, 10)} • Sales: {booking.salesStaff.fullName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canRequestRefund && (
            <Button variant="outline" onClick={() => setDialog("refund")}>
              Lập yêu cầu hoàn tiền
            </Button>
          )}
          {canEditBooking && (
            <Button variant="outline" onClick={() => setDialog("edit")}>
              <Pencil className="h-4 w-4" />
              Sửa Booking
            </Button>
          )}
          {canEditBooking && (
            <Button variant="outline" onClick={() => setDialog("passenger")}>
              <UserPlus className="h-4 w-4" />
              Thêm hành khách
            </Button>
          )}
          {canCreatePayment && Number(booking.balanceDueOriginal) > 0 && (
            <Button variant="accent" onClick={() => setDialog("payment")}>
              <CreditCard className="h-4 w-4" />
              Thu tiền nhanh
            </Button>
          )}
          {booking.departure && permissions["operations:view"] && (
            <Link href={`/operations/${booking.departure.id}`}>
              <Button>
                <Compass className="h-4 w-4" />
                Hồ sơ đoàn
              </Button>
            </Link>
          )}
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
                  {rooms ? `Phòng: ${rooms}` : "Dán danh sách từ Excel hoặc thêm từng khách"}
                </CardDescription>
              </div>
              {canEditBooking && (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDialog("import")}>
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Dán từ Excel
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDialog("passenger")}>
                    <Plus className="h-3.5 w-3.5" />
                    Thêm khách
                  </Button>
                </div>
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
                        <Badge variant="secondary">
                          {PASSENGER_TYPES[
                            bp.passenger.passengerType as keyof typeof PASSENGER_TYPES
                          ] ?? bp.passenger.passengerType}
                        </Badge>
                        {(bp.roomLabel || bp.roomPreference) && (
                          <Badge variant="outline">{bp.roomLabel || bp.roomPreference}</Badge>
                        )}
                        {canEditBooking && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Sửa ${bp.passenger.fullName}`}
                              onClick={() => setEditingPassenger(bp)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Xóa ${bp.passenger.fullName}`}
                              onClick={() => removePassenger(bp)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </>
                        )}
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
                    {booking.departure?.guideAssignments.map((a) => a.guide.fullName).join(", ") ||
                      "Chưa phân công"}
                  </p>
                </div>
                <div className="rounded border p-3">
                  <p className="text-muted-foreground">Phương tiện</p>
                  <p className="mt-1 font-semibold">
                    {[
                      ...(booking.departure?.vehicleAssignments ?? []).map(
                        (a) => `${a.vehicle.plateNumber} (${a.vehicle.seatCapacity} chỗ)`
                      ),
                      ...transportOrders.map((o) => o.supplier.name),
                    ].join(", ") || "Chưa phân công"}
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
                      <span className="flex items-center gap-2">
                        <span
                          className={
                            p.status === "VOIDED"
                              ? "text-muted-foreground line-through"
                              : "font-semibold text-success"
                          }
                        >
                          {formatCurrency(Number(p.originalAmount), p.currencyCode)}
                        </span>
                        {p.status === "VOIDED" ? (
                          <Badge variant="destructive">Đã hủy</Badge>
                        ) : (
                          canVoidPayment && (
                            <button
                              type="button"
                              className="text-destructive hover:underline"
                              onClick={() => setVoiding(p)}
                            >
                              Hủy phiếu
                            </button>
                          )
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {booking.refunds.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <p className="font-semibold text-muted-foreground">Hoàn tiền:</p>
                  {booking.refunds.map((r) => (
                    <div key={r.id} className="flex justify-between rounded border px-2.5 py-2">
                      <span>{r.refundNo}</span>
                      <span className="flex items-center gap-2">
                        {formatCurrency(Number(r.originalAmount), r.currencyCode)}
                        <Badge variant="outline">{REFUND_STATUS_LABELS[r.status]}</Badge>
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
                    {h.fromStatus && h.fromStatus !== h.toStatus
                      ? `${BOOKING_STATUS_LABELS[h.fromStatus]} → `
                      : ""}
                    {BOOKING_STATUS_LABELS[h.toStatus]}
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

      {(dialog === "passenger" || editingPassenger) && (
        <PassengerDialog
          booking={booking}
          row={editingPassenger ?? undefined}
          onDone={reload}
          onClose={() => {
            close();
            setEditingPassenger(null);
          }}
        />
      )}

      {dialog === "import" && (
        <PassengerImportDialog
          booking={booking}
          current={booking.passengers.length}
          onDone={reload}
          onClose={close}
        />
      )}

      {dialog === "payment" && (
        <FormDialog
          title={`Ghi nhận phiếu thu: ${booking.code}`}
          initial={{
            originalAmount: String(Number(booking.balanceDueOriginal)),
            exchangeRate: String(Number(booking.exchangeRate)),
            paymentType: Number(booking.paidAmountOriginal) > 0 ? "FINAL" : "DEPOSIT",
            paymentMethod: "BANK_TRANSFER",
            paymentDate: todayVn(),
          }}
          fields={[
            { name: "originalAmount", label: `Số tiền thu (${currency})`, type: "number", required: true },
            ...(currency === "VND"
              ? []
              : [
                  {
                    name: "exchangeRate",
                    label: "Tỷ giá thực thu",
                    type: "number" as const,
                    required: true,
                  },
                ]),
            {
              name: "paymentType",
              label: "Loại thu",
              type: "select",
              options: toOptions(PAYMENT_TYPES),
            },
            {
              name: "paymentMethod",
              label: "Hình thức",
              type: "select",
              options: toOptions(PAYMENT_METHODS),
            },
            { name: "paymentDate", label: "Ngày thu", type: "date", required: true },
            { name: "referenceNo", label: "Mã giao dịch / số UNC" },
          ]}
          submitLabel="Xác nhận thu tiền"
          onSubmit={async (values, idempotencyKey) => {
            await sendJson("POST", "/api/finance/payments", {
              ...values,
              bookingId,
              currencyCode: currency,
              idempotencyKey,
            });
            reload();
          }}
          onClose={close}
        />
      )}

      {dialog === "edit" && (
        <FormDialog
          title={`Sửa Booking ${booking.code}`}
          description="Số chỗ trên chuyến và công nợ được tính lại theo thay đổi này."
          initial={{
            adultCount: String(booking.adultCount),
            childCount: String(booking.childCount),
            infantCount: String(booking.infantCount),
            focCount: String(booking.focCount),
            departureDate: booking.departureDate.slice(0, 10),
            returnDate: booking.returnDate.slice(0, 10),
            totalAmountOriginal: String(Number(booking.totalAmountOriginal)),
            depositRequiredOriginal: String(Number(booking.depositRequiredOriginal)),
            specialRequests: booking.specialRequests ?? "",
          }}
          fields={[
            { name: "adultCount", label: "Người lớn", type: "number", min: 1, required: true },
            { name: "childCount", label: "Trẻ em", type: "number", required: true },
            { name: "infantCount", label: "Em bé", type: "number", required: true },
            { name: "focCount", label: "Miễn phí (FOC)", type: "number", required: true },
            { name: "departureDate", label: "Ngày khởi hành", type: "date", required: true },
            { name: "returnDate", label: "Ngày kết thúc", type: "date", required: true },
            {
              name: "totalAmountOriginal",
              label: `Tổng giá trị (${currency})`,
              type: "number",
              required: true,
            },
            {
              name: "depositRequiredOriginal",
              label: `Tiền cọc yêu cầu (${currency})`,
              type: "number",
              required: true,
            },
            { name: "specialRequests", label: "Yêu cầu đặc biệt", type: "textarea" },
            { name: "reason", label: "Lý do thay đổi", required: true, wide: true },
          ]}
          onSubmit={async (values) => {
            await sendJson("PATCH", `/api/bookings/${bookingId}`, values);
            reload();
          }}
          onClose={close}
        />
      )}

      {dialog === "refund" && (
        <FormDialog
          title={`Yêu cầu hoàn tiền: ${booking.code}`}
          fields={[{ name: "reason", label: "Lý do", type: "textarea", required: true }]}
          submitLabel="Gửi yêu cầu"
          onSubmit={async (values) => {
            await sendJson("POST", "/api/finance/refunds", { ...values, bookingId });
            reload();
          }}
          onClose={close}
        />
      )}

      {voiding && (
        <FormDialog
          title={`Hủy phiếu thu ${voiding.receiptNo}`}
          description="Chỉ dùng khi phiếu thu nhập sai. Công nợ của khách sẽ được cộng lại."
          fields={[{ name: "reason", label: "Lý do hủy", type: "textarea", required: true }]}
          submitLabel="Hủy phiếu thu"
          onSubmit={async (values) => {
            await sendJson("POST", `/api/finance/payments/${voiding.id}/void`, values);
            reload();
          }}
          onClose={() => setVoiding(null)}
        />
      )}
    </div>
  );
}
