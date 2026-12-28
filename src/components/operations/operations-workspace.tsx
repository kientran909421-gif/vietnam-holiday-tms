"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  Printer,
  UserCheck,
  X,
} from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { ALLOWED_DEPARTURE_TRANSITIONS } from "@/lib/booking/state-machine";
import { errorText, sendJson } from "@/lib/client-api";
import {
  BOOKING_STATUS_LABELS,
  currencyFields,
  DEPARTURE_STATUS_LABELS,
  EXPENSE_CATEGORIES,
  toOptions,
  VEHICLE_TYPES,
  withEmpty,
} from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import type { DepartureStatus } from "@prisma/client";

interface DepartureItem {
  id: string;
  code: string;
  businessLine: "DOMESTIC" | "INBOUND";
  departureDate: string;
  returnDate: string;
  maxCapacity: number;
  bookedPax: number;
  heldPax: number;
  status: DepartureStatus;
  isLocked: boolean;
  opsStaff: { id: string; fullName: string } | null;
  tour: { code: string; name: string };
  guideAssignments: Array<{ id: string; guide: { fullName: string; phone: string } }>;
  vehicleAssignments: Array<{ id: string; vehicle: { plateNumber: string; seatCapacity: number } }>;
  serviceOrders: Array<{
    id: string;
    code: string;
    serviceCategory: string;
    serviceDateFrom: string;
    status: string;
    confirmationCode: string | null;
    supplier: { name: string };
  }>;
  bookings: Array<{
    id: string;
    code: string;
    totalPax: number;
    status: string;
    customer?: { fullName: string } | null;
    travelAgent?: { companyName: string } | null;
  }>;
}

interface OperationsResponse {
  departures: DepartureItem[];
  guides: Array<{ id: string; fullName: string; languages: Array<{ languageCode: string }> }>;
  vehicles: Array<{
    id: string;
    plateNumber: string;
    vehicleType: keyof typeof VEHICLE_TYPES;
    seatCapacity: number;
  }>;
  suppliers: Array<{ id: string; name: string }>;
  opsStaff: Array<{ id: string; fullName: string }>;
  permissions: Record<string, string>;
  appliedScope: string;
}

type FilterKey = "ALL" | "UPCOMING" | "OPERATING" | "ISSUES";
type ServiceOrder = DepartureItem["serviceOrders"][number];

type Dialog =
  | { type: "GUIDE" | "VEHICLE" | "EDIT" | "ORDER"; departure: DepartureItem }
  | { type: "CONFIRM_ORDER"; order: ServiceOrder };

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "UPCOMING", label: "Sắp khởi hành" },
  { key: "OPERATING", label: "Đang chạy" },
  { key: "ISSUES", label: "Cần xử lý" },
];

const STATUS_ACTIONS: Record<DepartureStatus, string> = {
  PLANNED: "Đưa về dự kiến",
  CONFIRMED: "Xác nhận chuyến",
  OPERATING: "Bắt đầu chạy",
  COMPLETED: "Kết thúc tour",
  SETTLED: "",
  CANCELLED: "Hủy chuyến",
};

const ORDER_STATUS: Record<string, string> = {
  DRAFT: "Nháp",
  REQUESTED: "Chờ NCC xác nhận",
  CONFIRMED: "Đã xác nhận",
  COMPLETED: "Đã sử dụng",
  CANCELLED: "Đã hủy",
};

const isUpcoming = (d: DepartureItem) => d.status === "PLANNED" || d.status === "CONFIRMED";

function hasIssue(d: DepartureItem): boolean {
  return (
    (isUpcoming(d) || d.status === "OPERATING") &&
    (d.guideAssignments.length === 0 ||
      d.vehicleAssignments.length === 0 ||
      d.serviceOrders.some((o) => o.status === "DRAFT" || o.status === "REQUESTED"))
  );
}

export function OperationsWorkspace() {
  const { businessLine } = useBusinessLine();
  const { data, loading, error, reload } = useApiData<OperationsResponse>(
    `/api/operations/departures?businessLine=${businessLine}`
  );
  const [filter, setFilter] = React.useState<FilterKey>("ALL");
  const [dialog, setDialog] = React.useState<Dialog | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [opSheetId, setOpSheetId] = React.useState<string | null>(null);

  const permissions = data?.permissions ?? {};
  const canEdit = Boolean(permissions["operations:edit"]);
  const canOrder = Boolean(permissions["operations:create"]);
  const canManage = Boolean(permissions["operations:approve"]) && data?.appliedScope === "ALL";

  const departures = (data?.departures ?? []).filter((d) => {
    if (filter === "OPERATING") return d.status === "OPERATING";
    if (filter === "UPCOMING") return isUpcoming(d);
    if (filter === "ISSUES") return hasIssue(d);
    return true;
  });
  const opSheet = data?.departures.find((d) => d.id === opSheetId);

  /** For one-click actions, which have no form to show an error in. */
  async function act(
    question: string,
    method: "PATCH" | "DELETE",
    url: string,
    body?: unknown
  ): Promise<void> {
    if (!confirm(question)) return;
    try {
      const result = await sendJson<{ ordersToCancel?: string[] }>(method, url, body);
      setNotice(
        result.ordersToCancel?.length
          ? `Cần hủy với nhà cung cấp các đơn đã xác nhận: ${result.ordersToCancel.join(", ")}.`
          : null
      );
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  const setOrderStatus = (order: ServiceOrder, status: string, question: string) =>
    act(question, "PATCH", "/api/service-orders", { id: order.id, status });

  async function assign(departure: DepartureItem, type: "GUIDE" | "VEHICLE", values: FormValues) {
    const { warning } = await sendJson<{ warning?: string | null }>(
      "POST",
      "/api/operations/assignments",
      {
        type,
        departureId: departure.id,
        [type === "GUIDE" ? "guideId" : "vehicleId"]: values.resourceId,
      }
    );
    setNotice(warning ?? null);
    reload();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Điều hành Tour</h1>
          <p className="text-xs text-muted-foreground">
            Phân công HDV, xe (tự kiểm tra trùng lịch và sức chứa), đặt dịch vụ và lệnh điều hành
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-md border bg-muted/50 p-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                filter === f.key
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">{notice}</div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : departures.length === 0 ? (
        <EmptyState
          title="Chưa có chuyến khởi hành phù hợp"
          description="Khi có Booking mới hoặc Báo giá được chuyển thành Booking, chuyến khởi hành sẽ hiển thị tại đây."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {departures.map((dep) => {
            const editable =
              canEdit && !dep.isLocked && dep.status !== "CANCELLED" && dep.status !== "SETTLED";
            return (
              <Card key={dep.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-accent">{dep.code}</span>
                        <Badge variant={dep.businessLine === "INBOUND" ? "accent" : "secondary"}>
                          {dep.businessLine}
                        </Badge>
                      </div>
                      <CardTitle className="mt-1 text-base">{dep.tour.name}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {dep.departureDate.slice(0, 10)} → {dep.returnDate.slice(0, 10)} •{" "}
                        {dep.bookedPax + dep.heldPax}/{dep.maxCapacity} khách •{" "}
                        {dep.bookings.length} booking
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Phụ trách: {dep.opsStaff?.fullName ?? "chưa giao"}
                      </p>
                    </div>
                    <Badge variant="outline">{DEPARTURE_STATUS_LABELS[dep.status]}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Assigned
                      title="Hướng dẫn viên"
                      items={dep.guideAssignments.map((a) => ({
                        id: a.id,
                        label: a.guide.fullName,
                      }))}
                      onRemove={
                        editable
                          ? (id, name) =>
                              act(
                                `Gỡ ${name} khỏi chuyến ${dep.code}?`,
                                "DELETE",
                                `/api/operations/assignments?type=GUIDE&id=${id}`
                              )
                          : undefined
                      }
                    />
                    <Assigned
                      title="Phương tiện"
                      items={dep.vehicleAssignments.map((a) => ({
                        id: a.id,
                        label: `${a.vehicle.plateNumber} (${a.vehicle.seatCapacity} chỗ)`,
                      }))}
                      onRemove={
                        editable
                          ? (id, name) =>
                              act(
                                `Gỡ xe ${name} khỏi chuyến ${dep.code}?`,
                                "DELETE",
                                `/api/operations/assignments?type=VEHICLE&id=${id}`
                              )
                          : undefined
                      }
                    />
                  </div>

                  {dep.serviceOrders.length > 0 && (
                    <div className="divide-y rounded-md border">
                      {dep.serviceOrders.map((o) => (
                        <div
                          key={o.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2"
                        >
                          <div>
                            <p className="font-medium">
                              {o.supplier.name} •{" "}
                              {EXPENSE_CATEGORIES[
                                o.serviceCategory as keyof typeof EXPENSE_CATEGORIES
                              ] ?? o.serviceCategory}
                            </p>
                            <p className="text-muted-foreground">
                              {o.code} • {o.serviceDateFrom.slice(0, 10)}
                              {o.confirmationCode ? ` • Mã xác nhận ${o.confirmationCode}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Badge
                              variant={
                                o.status === "CONFIRMED" || o.status === "COMPLETED"
                                  ? "success"
                                  : o.status === "CANCELLED"
                                    ? "secondary"
                                    : "warning"
                              }
                            >
                              {ORDER_STATUS[o.status]}
                            </Badge>
                            {editable && o.status === "DRAFT" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setOrderStatus(o, "REQUESTED", `Đã gửi yêu cầu ${o.code} cho NCC?`)
                                }
                              >
                                Gửi yêu cầu
                              </Button>
                            )}
                            {editable && o.status === "REQUESTED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setDialog({ type: "CONFIRM_ORDER", order: o })}
                              >
                                Xác nhận
                              </Button>
                            )}
                            {editable && o.status === "CONFIRMED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setOrderStatus(o, "COMPLETED", `Dịch vụ ${o.code} đã sử dụng xong?`)
                                }
                              >
                                Đã dùng
                              </Button>
                            )}
                            {editable && o.status !== "COMPLETED" && o.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setOrderStatus(o, "CANCELLED", `Hủy đơn dịch vụ ${o.code}?`)
                                }
                              >
                                Hủy
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {canEdit &&
                      !dep.isLocked &&
                      ALLOWED_DEPARTURE_TRANSITIONS[dep.status].map((status) => (
                        <Button
                          key={status}
                          variant={status === "CANCELLED" ? "ghost" : "outline"}
                          size="sm"
                          onClick={() =>
                            act(
                              `${STATUS_ACTIONS[status]}: ${dep.code}?`,
                              "PATCH",
                              `/api/operations/departures/${dep.id}/status`,
                              { status }
                            )
                          }
                        >
                          {STATUS_ACTIONS[status]}
                        </Button>
                      ))}
                    {editable && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDialog({ type: "GUIDE", departure: dep })}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Phân công HDV
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDialog({ type: "VEHICLE", departure: dep })}
                        >
                          <Bus className="h-3.5 w-3.5" />
                          Phân công Xe
                        </Button>
                      </>
                    )}
                    {editable && canOrder && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDialog({ type: "ORDER", departure: dep })}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Đặt dịch vụ
                      </Button>
                    )}
                    {canManage && !dep.isLocked && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDialog({ type: "EDIT", departure: dep })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Phụ trách & số chỗ
                      </Button>
                    )}
                    <Button variant="accent" size="sm" onClick={() => setOpSheetId(dep.id)}>
                      <FileText className="h-3.5 w-3.5" />
                      Lệnh điều hành
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {dialog && (dialog.type === "GUIDE" || dialog.type === "VEHICLE") && (
        <FormDialog
          title={`Phân công ${dialog.type === "GUIDE" ? "Hướng dẫn viên" : "Phương tiện"}: ${
            dialog.departure.code
          }`}
          description="Hệ thống tự động kiểm tra trùng lịch và sức chứa xe."
          fields={[
            {
              name: "resourceId",
              label: dialog.type === "GUIDE" ? "Hướng dẫn viên" : "Phương tiện",
              type: "select",
              required: true,
              wide: true,
              options: withEmpty(
                "-- Chọn --",
                dialog.type === "GUIDE"
                  ? (data?.guides ?? []).map((g) => ({
                      value: g.id,
                      label: `${g.fullName} (${g.languages.map((l) => l.languageCode).join(", ")})`,
                    }))
                  : (data?.vehicles ?? []).map((v) => ({
                      value: v.id,
                      label: `${v.plateNumber}, ${v.seatCapacity} chỗ (${VEHICLE_TYPES[v.vehicleType]})`,
                    }))
              ),
            },
          ]}
          submitLabel="Xác nhận phân công"
          onSubmit={(values) =>
            assign(dialog.departure, dialog.type as "GUIDE" | "VEHICLE", values)
          }
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.type === "EDIT" && (
        <FormDialog
          title={`Chuyến ${dialog.departure.code}`}
          initial={{
            opsStaffId: dialog.departure.opsStaff?.id ?? "",
            maxCapacity: String(dialog.departure.maxCapacity),
          }}
          fields={[
            {
              name: "opsStaffId",
              label: "Nhân viên phụ trách",
              type: "select",
              options: withEmpty(
                "-- Chưa giao --",
                (data?.opsStaff ?? []).map((s) => ({ value: s.id, label: s.fullName }))
              ),
            },
            { name: "maxCapacity", label: "Số chỗ tối đa", type: "number", min: 1, required: true },
          ]}
          onSubmit={async (values) => {
            await sendJson("PATCH", `/api/operations/departures/${dialog.departure.id}`, {
              ...values,
              opsStaffId: values.opsStaffId || null,
            });
            reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.type === "ORDER" && (
        <FormDialog
          title={`Đặt dịch vụ: ${dialog.departure.code}`}
          description="Chi phí dự kiến của chuyến được cập nhật theo đơn này."
          initial={{
            serviceCategory: "HOTEL",
            serviceDateFrom: dialog.departure.departureDate.slice(0, 10),
            serviceDateTo: dialog.departure.returnDate.slice(0, 10),
            quantity: "1",
            currencyCode: "VND",
            exchangeRate: "1",
          }}
          fields={(values) => [
            {
              name: "supplierId",
              label: "Nhà cung cấp",
              type: "select",
              required: true,
              options: withEmpty(
                "-- Chọn --",
                (data?.suppliers ?? []).map((s) => ({ value: s.id, label: s.name }))
              ),
            },
            {
              name: "serviceCategory",
              label: "Loại dịch vụ",
              type: "select",
              options: toOptions(EXPENSE_CATEGORIES),
            },
            { name: "serviceDateFrom", label: "Từ ngày", type: "date", required: true },
            { name: "serviceDateTo", label: "Đến ngày", type: "date", required: true },
            { name: "quantity", label: "Số lượng", type: "number", required: true },
            {
              name: "unitCostOriginal",
              label: `Đơn giá (${values.currencyCode})`,
              type: "number",
              required: true,
            },
            ...currencyFields(values),
            {
              name: "bookingId",
              label: "Cho riêng Booking",
              type: "select",
              options: withEmpty(
                "Cả đoàn",
                dialog.departure.bookings
                  .filter((b) => b.status !== "CANCELLED" && b.status !== "REFUNDED")
                  .map((b) => ({ value: b.id, label: b.code }))
              ),
            },
            { name: "cancellationDeadline", label: "Hạn hủy không phạt", type: "date" },
            { name: "notes", label: "Ghi chú", wide: true },
          ]}
          onFieldChange={(values, name) =>
            name === "currencyCode"
              ? { ...values, exchangeRate: values.currencyCode === "VND" ? "1" : "" }
              : values
          }
          submitLabel="Đặt dịch vụ"
          onSubmit={async (values) => {
            await sendJson("POST", "/api/service-orders", {
              ...values,
              departureId: dialog.departure.id,
              bookingId: values.bookingId || null,
              cancellationDeadline: values.cancellationDeadline || null,
            });
            reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.type === "CONFIRM_ORDER" && (
        <FormDialog
          title={`Nhà cung cấp xác nhận đơn ${dialog.order.code}`}
          fields={[
            { name: "confirmationCode", label: "Mã xác nhận của nhà cung cấp", wide: true },
          ]}
          submitLabel="Đã xác nhận"
          onSubmit={async (values) => {
            await sendJson("PATCH", "/api/service-orders", {
              id: dialog.order.id,
              status: "CONFIRMED",
              confirmationCode: values.confirmationCode || null,
            });
            reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {opSheet && <OperationSheet departure={opSheet} onClose={() => setOpSheetId(null)} />}
    </div>
  );
}

function Assigned({
  title,
  items,
  onRemove,
}: {
  title: string;
  items: Array<{ id: string; label: string }>;
  onRemove?: (id: string, label: string) => void;
}) {
  return (
    <div className="rounded-md border p-2.5">
      <div className="flex items-center justify-between">
        <span className="font-medium text-muted-foreground">{title}</span>
        {items.length === 0 ? (
          <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
        )}
      </div>
      {items.length === 0 && <p className="mt-1 font-medium">Chưa phân công</p>}
      {items.map((item) => (
        <p key={item.id} className="mt-1 flex items-center justify-between font-medium">
          {item.label}
          {onRemove && (
            <button
              type="button"
              aria-label={`Gỡ ${item.label}`}
              className="text-muted-foreground hover:text-destructive"
              onClick={() => onRemove(item.id, item.label)}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </p>
      ))}
    </div>
  );
}

function OperationSheet({
  departure: d,
  onClose,
}: {
  departure: DepartureItem;
  onClose: () => void;
}) {
  const orders = d.serviceOrders.filter((o) => o.status !== "CANCELLED");
  const bookings = d.bookings.filter((b) => b.status !== "CANCELLED" && b.status !== "REFUNDED");
  return (
    <Modal open onClose={onClose} title={`Lệnh điều hành ${d.code}`} size="xl">
      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between border-b pb-3">
          <div>
            <h2 className="text-base font-bold">VIETNAM HOLIDAY — LỆNH ĐIỀU HÀNH TOUR</h2>
            <p className="text-xs text-muted-foreground">{d.tour.name}</p>
          </div>
          <div className="text-right text-xs">
            <p className="font-semibold">{d.code}</p>
            <p>
              {d.departureDate.slice(0, 10)} → {d.returnDate.slice(0, 10)}
            </p>
          </div>
        </div>

        <div className="grid gap-3 text-xs sm:grid-cols-4">
          <div className="rounded border p-3">
            <p className="text-muted-foreground">Tổng khách</p>
            <p className="font-semibold">{d.bookedPax + d.heldPax} khách</p>
          </div>
          <div className="rounded border p-3">
            <p className="text-muted-foreground">Điều hành</p>
            <p className="font-semibold">{d.opsStaff?.fullName ?? "Chưa giao"}</p>
          </div>
          <div className="rounded border p-3">
            <p className="text-muted-foreground">Hướng dẫn viên</p>
            <p className="font-semibold">
              {d.guideAssignments.map((a) => `${a.guide.fullName} (${a.guide.phone})`).join(", ") ||
                "Chưa phân công"}
            </p>
          </div>
          <div className="rounded border p-3">
            <p className="text-muted-foreground">Phương tiện</p>
            <p className="font-semibold">
              {d.vehicleAssignments.map((a) => a.vehicle.plateNumber).join(", ") ||
                "Chưa phân công"}
            </p>
          </div>
        </div>

        <SheetList title={`Booking trong đoàn (${bookings.length})`}>
          {bookings.map((b) => (
            <div key={b.id} className="flex justify-between p-2.5">
              <span>
                <Link href={`/bookings/${b.id}`} className="font-semibold text-accent hover:underline">
                  {b.code}
                </Link>{" "}
                — {b.travelAgent?.companyName || b.customer?.fullName || "Khách lẻ"}
              </span>
              <span>
                {b.totalPax} khách • {BOOKING_STATUS_LABELS[b.status]}
              </span>
            </div>
          ))}
        </SheetList>

        {orders.length > 0 && (
          <SheetList title={`Dịch vụ (${orders.length})`}>
            {orders.map((o) => (
              <div key={o.id} className="flex justify-between p-2.5">
                <span>
                  {o.serviceDateFrom.slice(0, 10)} — {o.supplier.name}
                </span>
                <span>
                  {ORDER_STATUS[o.status]}
                  {o.confirmationCode ? ` • ${o.confirmationCode}` : ""}
                </span>
              </div>
            ))}
          </SheetList>
        )}

        <div className="flex justify-end gap-2 print:hidden">
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            In / Xuất PDF
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SheetList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">{title}</p>
      <div className="divide-y rounded border text-xs">{children}</div>
    </div>
  );
}
