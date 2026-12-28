"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog, type FormField, type FormValues } from "@/components/ui/form-dialog";
import { ErrorState } from "@/components/ui/states";
import { manualBookingTargets } from "@/lib/booking/state-machine";
import { errorText, sendJson } from "@/lib/client-api";
import {
  BOOKING_STATUS_LABELS,
  BUSINESS_LINES,
  currencyFields,
  fillRate,
  toOptions,
  withEmpty,
  type RateRow,
} from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { formatCurrency } from "@/lib/utils";
import type { BookingStatus } from "@prisma/client";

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
  status: BookingStatus;
  tour: { code: string; name: string };
  departure?: { code: string; status: string } | null;
  customer?: { fullName: string } | null;
  travelAgent?: { companyName: string } | null;
}

interface BookingsResponse {
  bookings: BookingRow[];
  tours: Array<{ id: string; code: string; name: string; businessLine: string }>;
  customers: Array<{ id: string; code: string; fullName: string }>;
  agents: Array<{ id: string; companyName: string }>;
  departures: Array<{
    id: string;
    code: string;
    tourId: string;
    departureDate: string;
    returnDate: string;
    maxCapacity: number;
    bookedPax: number;
    heldPax: number;
  }>;
  exchangeRates: RateRow[];
  permissions: Record<string, string>;
}

export function BookingsWorkspace() {
  const { businessLine } = useBusinessLine();
  const { data, loading, error, reload } = useApiData<BookingsResponse>(
    `/api/bookings?businessLine=${businessLine}`
  );
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusModal, setStatusModal] = React.useState<BookingRow | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const permissions = data?.permissions ?? {};

  function createFields(values: FormValues): FormField[] {
    const departures = (data?.departures ?? []).filter((d) => d.tourId === values.tourId);
    return [
      {
        name: "businessLine",
        label: "Mảng kinh doanh",
        type: "select",
        options: toOptions(BUSINESS_LINES),
      },
      {
        name: "tourId",
        label: "Sản phẩm Tour",
        type: "select",
        required: true,
        options: withEmpty(
          "-- Chọn tour --",
          (data?.tours ?? [])
            .filter((t) => t.businessLine === values.businessLine)
            .map((t) => ({ value: t.id, label: `[${t.code}] ${t.name}` }))
        ),
      },
      {
        name: "departureId",
        label: "Chuyến khởi hành",
        type: "select",
        wide: true,
        options: withEmpty(
          "Mở chuyến mới cho Booking này",
          departures.map((d) => ({
            value: d.id,
            label: `${d.code}: ${d.departureDate.slice(0, 10)} → ${d.returnDate.slice(0, 10)}, còn ${
              d.maxCapacity - d.bookedPax - d.heldPax
            } chỗ`,
          }))
        ),
      },
      {
        name: "customerId",
        label: "Khách hàng",
        type: "select",
        options: withEmpty(
          "-- Không chọn --",
          (data?.customers ?? []).map((c) => ({ value: c.id, label: `${c.fullName} (${c.code})` }))
        ),
      },
      {
        name: "travelAgentId",
        label: "Đại lý gửi khách",
        type: "select",
        options: withEmpty(
          "-- Không chọn --",
          (data?.agents ?? []).map((a) => ({ value: a.id, label: a.companyName }))
        ),
      },
      ...(values.departureId
        ? []
        : [
            {
              name: "departureDate",
              label: "Ngày khởi hành",
              type: "date" as const,
              required: true,
            },
            { name: "returnDate", label: "Ngày kết thúc", type: "date" as const, required: true },
          ]),
      { name: "adultCount", label: "Người lớn", type: "number", required: true, min: 1 },
      { name: "childCount", label: "Trẻ em", type: "number" },
      { name: "infantCount", label: "Em bé", type: "number" },
      { name: "focCount", label: "Miễn phí (FOC)", type: "number" },
      ...currencyFields(values),
      {
        name: "totalAmountOriginal",
        label: `Tổng giá trị (${values.currencyCode})`,
        type: "number",
        required: true,
      },
      {
        name: "depositRequiredOriginal",
        label: `Tiền cọc yêu cầu (${values.currencyCode})`,
        type: "number",
      },
      { name: "specialRequests", label: "Yêu cầu đặc biệt", type: "textarea" },
    ];
  }

  function onCreateChange(values: FormValues, name: string): FormValues {
    if (name === "businessLine") return { ...values, tourId: "", departureId: "" };
    if (name === "tourId") return { ...values, departureId: "" };
    if (name === "departureId") {
      const dep = data?.departures.find((d) => d.id === values.departureId);
      return dep
        ? {
            ...values,
            departureDate: dep.departureDate.slice(0, 10),
            returnDate: dep.returnDate.slice(0, 10),
          }
        : values;
    }
    return fillRate(values, name, data?.exchangeRates);
  }

  async function createBooking(values: FormValues) {
    await sendJson("POST", "/api/bookings", {
      ...values,
      departureId: values.departureId || null,
      customerId: values.customerId || null,
      travelAgentId: values.travelAgentId || null,
    });
    reload();
  }

  async function updateStatus(values: FormValues) {
    if (!statusModal) return;
    const result = await sendJson<{ ordersToCancel?: string[]; refundRequested?: boolean }>(
      "PATCH",
      `/api/bookings/${statusModal.id}`,
      values
    );
    setNotice(cancelNotice(statusModal.code, result));
    reload();
  }

  async function handleDeleteBooking(row: BookingRow) {
    if (!confirm(`Xóa Booking ${row.code}? Chỗ đã giữ trên chuyến đi sẽ được trả lại.`)) return;
    try {
      const result = await sendJson<{ ordersToCancel?: string[] }>("DELETE", `/api/bookings/${row.id}`);
      setNotice(cancelNotice(row.code, result));
      reload();
    } catch (e) {
      alert(errorText(e));
    }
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
          {BOOKING_STATUS_LABELS[row.original.status] ?? row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          {permissions["bookings:edit"] && manualBookingTargets(row.original.status).length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setStatusModal(row.original)}>
              <RefreshCw className="h-3.5 w-3.5" />
              Trạng thái
            </Button>
          )}
          {permissions["bookings:delete"] && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleDeleteBooking(row.original)}
              title="Xóa booking (chỉ khi chưa thu tiền)"
              aria-label={`Xóa ${row.original.code}`}
            >
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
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
            Quản lý Booking
          </h1>
          <p className="text-xs text-muted-foreground">
            Theo dõi vòng đời 10 trạng thái, liên kết Departure tự động, công nợ phải thu và lịch sử thao tác
          </p>
        </div>
        {permissions["bookings:create"] && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Tạo Booking mới
          </Button>
        )}
      </div>

      {notice && (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">{notice}</div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable
          columns={columns}
          data={data?.bookings ?? []}
          isLoading={loading}
          searchPlaceholder="Tìm mã booking, tên tour, khách hàng..."
          emptyTitle="Chưa có Booking nào"
          emptyDescription="Tạo trực tiếp hoặc chuyển đổi từ Báo giá đã xác nhận."
        />
      )}

      {createOpen && (
        <FormDialog
          title="Tạo Booking mới"
          description="Chọn chuyến có sẵn để ghép đoàn, hoặc để hệ thống mở chuyến mới."
          initial={{
            businessLine: businessLine === "INBOUND" ? "INBOUND" : "DOMESTIC",
            adultCount: "2",
            childCount: "0",
            infantCount: "0",
            focCount: "0",
            currencyCode: "VND",
            exchangeRate: "1",
            depositRequiredOriginal: "0",
          }}
          fields={createFields}
          onFieldChange={onCreateChange}
          submitLabel="Tạo Booking"
          onSubmit={createBooking}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {statusModal && (
        <FormDialog
          title={`Cập nhật trạng thái ${statusModal.code}`}
          description="Trạng thái thu tiền và vận hành do hệ thống tự cập nhật. Hủy Booking đã thu tiền sẽ tạo yêu cầu hoàn tiền."
          initial={{ status: manualBookingTargets(statusModal.status)[0] }}
          fields={[
            {
              name: "status",
              label: "Trạng thái mới",
              type: "select",
              wide: true,
              options: manualBookingTargets(statusModal.status).map((s) => ({
                value: s,
                label: BOOKING_STATUS_LABELS[s],
              })),
            },
            { name: "reason", label: "Lý do thay đổi", type: "textarea", required: true },
          ]}
          submitLabel="Cập nhật"
          onSubmit={updateStatus}
          onClose={() => setStatusModal(null)}
        />
      )}
    </div>
  );
}

function cancelNotice(
  code: string,
  result: { ordersToCancel?: string[]; refundRequested?: boolean }
): string | null {
  const parts = [
    result.refundRequested ? "Đã gửi yêu cầu hoàn tiền cho kế toán." : "",
    result.ordersToCancel?.length
      ? `Cần hủy với nhà cung cấp các đơn đã xác nhận: ${result.ordersToCancel.join(", ")}.`
      : "",
  ].filter(Boolean);
  return parts.length > 0 ? `${code}: ${parts.join(" ")}` : null;
}
