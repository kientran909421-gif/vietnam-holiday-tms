"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Copy, Plus, Trash2 } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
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
  tourType: TourTypeItem;
  _count: { departures: number; bookings: number; versions: number };
}

export function ToursWorkspace() {
  const { businessLine } = useBusinessLine();
  const [tours, setTours] = React.useState<TourRow[]>([]);
  const [tourTypes, setTourTypes] = React.useState<TourTypeItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [form, setForm] = React.useState({
    name: "",
    businessLine: "DOMESTIC" as "DOMESTIC" | "INBOUND",
    tourTypeId: "",
    departureCity: "Hà Nội",
    destinationsText: "Hạ Long, Ninh Bình",
    durationDays: "3",
    durationNights: "2",
    minPax: "2",
    maxPax: "30",
    basePrice: "4500000",
    currencyCode: "VND",
    inclusions: "Xe du lịch đời mới, Khách sạn 4*, Ăn theo chương trình, HDV chuyên nghiệp, Bảo hiểm du lịch.",
    exclusions: "Chi phí cá nhân, Đồ uống, VAT, Tip HDV/Tài xế.",
    cancellationPolicy: "Hủy trước 15 ngày miễn phí; trước 7 ngày mất 50%; trong vòng 7 ngày mất 100%.",
  });

  const [days, setDays] = React.useState([
    { dayNumber: 1, title: "Ngày 1: Đón khách & Khởi hành", meals: "Trưa, Tối", overnightCity: "Hạ Long" },
  ]);

  const fetchTours = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/tours?businessLine=${businessLine}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải danh mục tour");
      setTours(json.tours ?? []);
      setTourTypes(json.tourTypes ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải sản phẩm tour");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    fetchTours();
  }, [fetchTours]);

  const filteredTypes = React.useMemo(
    () => tourTypes.filter((t) => t.businessLine === form.businessLine),
    [tourTypes, form.businessLine]
  );

  React.useEffect(() => {
    if (filteredTypes.length > 0 && !filteredTypes.some((t) => t.id === form.tourTypeId)) {
      setForm((prev) => ({ ...prev, tourTypeId: filteredTypes[0].id }));
    }
  }, [filteredTypes, form.tourTypeId]);

  async function handleCreateTour(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/tours", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          destinations: form.destinationsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          itineraryDays: days,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Không thể tạo tour");
        return;
      }
      setModalOpen(false);
      fetchTours();
    } finally {
      setSaving(false);
    }
  }

  async function handleClone(id: string) {
    const res = await fetch(`/api/tours/${id}/clone`, { method: "POST" });
    if (res.ok) fetchTours();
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
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => handleClone(row.original.id)}
          title="Nhân bản tour"
        >
          <Copy className="h-3.5 w-3.5" />
          Nhân bản
        </Button>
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
        <Button
          onClick={() => {
            setFormError(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Tạo sản phẩm Tour
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={fetchTours} />
      ) : (
        <DataTable
          columns={columns}
          data={tours}
          isLoading={loading}
          searchPlaceholder="Tìm mã tour, tên tour, điểm đến..."
          emptyTitle="Chưa có sản phẩm tour"
          emptyDescription="Tạo sản phẩm tour đầu tiên cho mảng Nội địa hoặc Inbound."
        />
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Tạo Sản phẩm Tour mới"
        description="Hệ thống tự động tạo Phiên bản lịch trình v1 để liên kết với Báo giá và Lịch khởi hành."
        size="xl"
      >
        <form onSubmit={handleCreateTour} className="space-y-4">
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
                value={form.businessLine}
                onChange={(e) =>
                  setForm({
                    ...form,
                    businessLine: e.target.value as "DOMESTIC" | "INBOUND",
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
                value={form.tourTypeId}
                onChange={(e) => setForm({ ...form, tourTypeId: e.target.value })}
              >
                {filteredTypes.map((t) => (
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
                type="number"
                min={0}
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
              </Select>
            </div>
          </div>

          {/* Day-by-Day Itinerary */}
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Lịch trình từng ngày (Phiên bản v1)</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setDays((prev) => [
                    ...prev,
                    {
                      dayNumber: prev.length + 1,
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
                    setDays((prev) =>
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
                    setDays((prev) =>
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
                    setDays((prev) =>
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
                  onClick={() => setDays((prev) => prev.filter((_, idx) => idx !== i))}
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
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Tạo sản phẩm tour"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
