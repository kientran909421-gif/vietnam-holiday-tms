"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { errorText, sendJson } from "@/lib/client-api";
import { useApiData } from "@/lib/use-api-data";
import { formatCurrency } from "@/lib/utils";

interface TourTypeItem {
  id: string;
  businessLine: "DOMESTIC" | "INBOUND";
  code: string;
  name: string;
}

interface TourRow {
  id: string;
  code: string;
  name: string;
  businessLine: "DOMESTIC" | "INBOUND";
  departureCity: string;
  destinations: string[];
  durationDays: number;
  durationNights: number;
  minPax: number;
  maxPax: number;
  basePrice: string;
  currencyCode: string;
  status: "DRAFT" | "ACTIVE" | "INACTIVE";
  inclusions: string | null;
  exclusions: string | null;
  cancellationPolicy: string | null;
  tourType: TourTypeItem;
  versions: Array<{
    versionNumber: number;
    itineraryDays: Array<{
      dayNumber: number;
      title: string;
      description: string | null;
      meals: string | null;
      hotelStandard: string | null;
      overnightCity: string | null;
    }>;
  }>;
  _count: { departures: number; bookings: number; versions: number };
}

const TOUR_STATUSES = { DRAFT: "Nháp", ACTIVE: "Đang bán", INACTIVE: "Ngừng bán" };

const EMPTY_FORM = {
  name: "",
  businessLine: "DOMESTIC" as "DOMESTIC" | "INBOUND",
  tourTypeId: "",
  departureCity: "Hà Nội",
  destinationsText: "",
  durationDays: "3",
  durationNights: "2",
  minPax: "2",
  maxPax: "30",
  basePrice: "",
  currencyCode: "VND",
  status: "ACTIVE",
  inclusions:
    "Xe du lịch đời mới, Khách sạn 4*, Ăn theo chương trình, HDV chuyên nghiệp, Bảo hiểm du lịch.",
  exclusions: "Chi phí cá nhân, Đồ uống, VAT, Tip HDV/Tài xế.",
  cancellationPolicy:
    "Hủy trước 15 ngày miễn phí; trước 7 ngày mất 50%; trong vòng 7 ngày mất 100%.",
};

const FIRST_DAY = {
  dayNumber: 1,
  title: "Ngày 1: Đón khách & Khởi hành",
  description: "",
  meals: "Trưa, Tối",
  hotelStandard: "",
  overnightCity: "",
};

export function ToursWorkspace() {
  const { businessLine } = useBusinessLine();
  const { data, loading, error, reload } = useApiData<{
    tours: TourRow[];
    tourTypes: TourTypeItem[];
    permissions: Record<string, string>;
  }>(`/api/tours?businessLine=${businessLine}`);
  const permissions = data?.permissions ?? {};
  const [editing, setEditing] = React.useState<TourRow | "new" | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState(EMPTY_FORM);
  const [days, setDays] = React.useState([FIRST_DAY]);
  const [daysChanged, setDaysChanged] = React.useState(false);

  const row = editing === "new" ? null : editing;
  const types = (data?.tourTypes ?? []).filter((t) => t.businessLine === form.businessLine);

  function openForm(tour: TourRow | null) {
    setFormError(null);
    setDaysChanged(false);
    if (tour) {
      setForm({
        name: tour.name,
        businessLine: tour.businessLine,
        tourTypeId: tour.tourType.id,
        departureCity: tour.departureCity,
        destinationsText: tour.destinations.join(", "),
        durationDays: String(tour.durationDays),
        durationNights: String(tour.durationNights),
        minPax: String(tour.minPax),
        maxPax: String(tour.maxPax),
        basePrice: String(Number(tour.basePrice)),
        currencyCode: tour.currencyCode,
        status: tour.status,
        inclusions: tour.inclusions ?? "",
        exclusions: tour.exclusions ?? "",
        cancellationPolicy: tour.cancellationPolicy ?? "",
      });
      setDays(
        (tour.versions[0]?.itineraryDays ?? []).map((d) => ({
          dayNumber: d.dayNumber,
          title: d.title,
          description: d.description ?? "",
          meals: d.meals ?? "",
          hotelStandard: d.hotelStandard ?? "",
          overnightCity: d.overnightCity ?? "",
        }))
      );
    } else {
      setForm(EMPTY_FORM);
      setDays([FIRST_DAY]);
    }
    setEditing(tour ?? "new");
  }

  function changeDays(update: (prev: typeof days) => typeof days) {
    setDaysChanged(true);
    setDays((prev) => update(prev).map((d, i) => ({ ...d, dayNumber: i + 1 })));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const { destinationsText, businessLine: line, tourTypeId, ...fields } = form;
      const body = {
        ...fields,
        destinations: destinationsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (row) {
        // An untouched itinerary is left out, so it does not create a needless new version.
        await sendJson("PATCH", `/api/tours/${row.id}`, {
          ...body,
          ...(daysChanged ? { itineraryDays: days } : {}),
        });
      } else {
        await sendJson("POST", "/api/tours", {
          ...body,
          businessLine: line,
          tourTypeId: tourTypeId || types[0]?.id,
          itineraryDays: days,
        });
      }
      setEditing(null);
      reload();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleClone(id: string) {
    try {
      await sendJson("POST", `/api/tours/${id}/clone`);
      reload();
    } catch (err) {
      alert(errorText(err));
    }
  }

  const columns: ColumnDef<TourRow>[] = [
    { accessorKey: "code", header: "Mã Tour" },
    {
      accessorKey: "name",
      header: "Tên sản phẩm Tour",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-foreground">{row.original.name}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.departureCity} → {row.original.destinations.join(", ")}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "businessLine",
      header: "Mảng / Loại",
      cell: ({ row }) => (
        <div className="flex flex-col gap-1">
          <Badge variant={row.original.businessLine === "INBOUND" ? "accent" : "secondary"}>
            {row.original.businessLine}
          </Badge>
          <span className="text-xs text-muted-foreground">{row.original.tourType.name}</span>
        </div>
      ),
    },
    {
      id: "duration",
      header: "Thời lượng",
      cell: ({ row }) => `${row.original.durationDays}N${row.original.durationNights}Đ`,
    },
    {
      accessorKey: "basePrice",
      header: "Giá niêm yết",
      cell: ({ row }) =>
        formatCurrency(Number(row.original.basePrice || 0), row.original.currencyCode),
    },
    {
      id: "usage",
      header: "Đoàn / Booking",
      cell: ({ row }) => (
        <span className="text-xs">
          {row.original._count.departures} chuyến • {row.original._count.bookings} BK
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.status === "ACTIVE"
              ? "success"
              : row.original.status === "DRAFT"
              ? "warning"
              : "secondary"
          }
        >
          {TOUR_STATUSES[row.original.status]}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex">
          {permissions["tours:edit"] && (
            <Button variant="ghost" size="sm" onClick={() => openForm(row.original)}>
              <Pencil className="h-3.5 w-3.5" />
              Sửa
            </Button>
          )}
          {permissions["tours:create"] && (
            <Button variant="ghost" size="sm" onClick={() => handleClone(row.original.id)}>
              <Copy className="h-3.5 w-3.5" />
              Nhân bản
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
            Quản lý Sản phẩm Tour
          </h1>
          <p className="text-xs text-muted-foreground">
            Danh mục sản phẩm Domestic & Inbound, lịch trình nhiều phiên bản và giá theo mùa
          </p>
        </div>
        {permissions["tours:create"] && (
          <Button onClick={() => openForm(null)}>
            <Plus className="h-4 w-4" />
            Tạo sản phẩm Tour
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable
          columns={columns}
          data={data?.tours ?? []}
          isLoading={loading}
          searchPlaceholder="Tìm mã tour, tên tour, điểm đến..."
          emptyTitle="Chưa có sản phẩm tour"
          emptyDescription="Tạo sản phẩm tour đầu tiên cho mảng Nội địa hoặc Inbound."
        />
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={row ? `Sửa tour ${row.code}` : "Tạo Sản phẩm Tour mới"}
        description={
          row
            ? "Sửa lịch trình sẽ tạo phiên bản mới; các chuyến đã mở vẫn giữ phiên bản cũ."
            : "Hệ thống tự động tạo phiên bản lịch trình đầu tiên."
        }
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Tên sản phẩm tour *</label>
              <Input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="VD: Hà Nội - Hạ Long - Ninh Bình 3N2Đ (4 Sao)"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Mảng kinh doanh *</label>
              <Select
                disabled={Boolean(row)}
                value={form.businessLine}
                onChange={(e) =>
                  setForm({
                    ...form,
                    businessLine: e.target.value as "DOMESTIC" | "INBOUND",
                    tourTypeId: "",
                    currencyCode: e.target.value === "INBOUND" ? "USD" : "VND",
                  })
                }
              >
                <option value="DOMESTIC">Nội địa (Domestic)</option>
                <option value="INBOUND">Quốc tế (Inbound)</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Loại tour *</label>
              <Select
                disabled={Boolean(row)}
                value={form.tourTypeId}
                onChange={(e) => setForm({ ...form, tourTypeId: e.target.value })}
              >
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Điểm khởi hành *</label>
              <Input
                required
                value={form.departureCity}
                onChange={(e) => setForm({ ...form, departureCity: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Điểm đến (cách nhau dấu phẩy) *</label>
              <Input
                required
                value={form.destinationsText}
                onChange={(e) => setForm({ ...form, destinationsText: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Số ngày / Số đêm</label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  min={1}
                  value={form.durationDays}
                  onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
                />
                <Input
                  type="number"
                  min={0}
                  value={form.durationNights}
                  onChange={(e) => setForm({ ...form, durationNights: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Giá bán cơ bản</label>
              <Input
                required
                type="number"
                min={0}
                step="any"
                value={form.basePrice}
                onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Đồng tiền</label>
              <Select
                value={form.currencyCode}
                onChange={(e) => setForm({ ...form, currencyCode: e.target.value })}
              >
                <option value="VND">VND</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="CNY">CNY</option>
                <option value="KRW">KRW</option>
                <option value="JPY">JPY</option>
                <option value="TWD">TWD</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Số khách tối thiểu / tối đa</label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  min={1}
                  value={form.minPax}
                  onChange={(e) => setForm({ ...form, minPax: e.target.value })}
                />
                <Input
                  type="number"
                  min={1}
                  value={form.maxPax}
                  onChange={(e) => setForm({ ...form, maxPax: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Trạng thái</label>
              <Select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {Object.entries(TOUR_STATUSES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Day-by-Day Itinerary */}
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Lịch trình từng ngày</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  changeDays((prev) => [
                    ...prev,
                    {
                      ...FIRST_DAY,
                      title: `Ngày ${prev.length + 1}: `,
                      meals: "Sáng, Trưa, Tối",
                      overnightCity: "",
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm ngày
              </Button>
            </div>
            {days.map((d, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-12">
                <Input
                  className="sm:col-span-6"
                  value={d.title}
                  onChange={(e) =>
                    changeDays((prev) =>
                      prev.map((item, idx) =>
                        idx === i ? { ...item, title: e.target.value } : item
                      )
                    )
                  }
                  placeholder="Tiêu đề ngày"
                />
                <Input
                  className="sm:col-span-3"
                  value={d.meals}
                  onChange={(e) =>
                    changeDays((prev) =>
                      prev.map((item, idx) =>
                        idx === i ? { ...item, meals: e.target.value } : item
                      )
                    )
                  }
                  placeholder="Bữa ăn (S/T/T)"
                />
                <Input
                  className="sm:col-span-2"
                  value={d.overnightCity}
                  onChange={(e) =>
                    changeDays((prev) =>
                      prev.map((item, idx) =>
                        idx === i ? { ...item, overnightCity: e.target.value } : item
                      )
                    )
                  }
                  placeholder="Nghỉ đêm"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="sm:col-span-1"
                  onClick={() => changeDays((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Dịch vụ bao gồm</label>
              <Textarea
                value={form.inclusions}
                onChange={(e) => setForm({ ...form, inclusions: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Dịch vụ không bao gồm</label>
              <Textarea
                value={form.exclusions}
                onChange={(e) => setForm({ ...form, exclusions: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Chính sách hủy</label>
              <Textarea
                value={form.cancellationPolicy}
                onChange={(e) => setForm({ ...form, cancellationPolicy: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : row ? "Lưu thay đổi" : "Tạo sản phẩm tour"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
