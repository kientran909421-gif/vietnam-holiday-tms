"use client";

import * as React from "react";
import Link from "next/link";
import { Bus, CheckCircle2, FileText, Play, Printer, UserCheck, AlertTriangle } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";

interface DepartureItem {
  id: string;
  code: string;
  businessLine: "DOMESTIC" | "INBOUND";
  departureDate: string;
  returnDate: string;
  maxCapacity: number;
  bookedPax: number;
  status: string;
  isLocked: boolean;
  tour: { code: string; name: string; departureCity: string; destinations: string[] };
  guideAssignments: Array<{
    id: string;
    guide: { fullName: string; phone: string; languages: Array<{ languageCode: string }> };
  }>;
  vehicleAssignments: Array<{
    id: string;
    vehicle: { plateNumber: string; vehicleType: string; seatCapacity: number };
  }>;
  serviceOrders: Array<{
    id: string;
    code: string;
    serviceCategory: string;
    status: string;
    supplier: { name: string };
  }>;
  bookings: Array<{
    id: string;
    code: string;
    totalPax: number;
    status: string;
    balanceDueOriginal: string;
    currencyCode: string;
    customer?: { fullName: string } | null;
    travelAgent?: { companyName: string } | null;
  }>;
}

interface GuideOption {
  id: string;
  fullName: string;
  languages: Array<{ languageCode: string }>;
}

interface VehicleOption {
  id: string;
  plateNumber: string;
  vehicleType: string;
  seatCapacity: number;
}

export function OperationsWorkspace() {
  const { businessLine } = useBusinessLine();
  const [departures, setDepartures] = React.useState<DepartureItem[]>([]);
  const [guides, setGuides] = React.useState<GuideOption[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filterTab, setFilterTab] = React.useState<"ALL" | "UPCOMING" | "OPERATING" | "ISSUES">("ALL");

  const [assignTarget, setAssignTarget] = React.useState<{
    departure: DepartureItem;
    type: "GUIDE" | "VEHICLE";
  } | null>(null);
  const [selectedResourceId, setSelectedResourceId] = React.useState("");
  const [assignError, setAssignError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [opSheetDep, setOpSheetDep] = React.useState<DepartureItem | null>(null);

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/operations/departures?businessLine=${businessLine}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải Tour Control Center");
      setDepartures(json.departures ?? []);
      setGuides(json.guides ?? []);
      setVehicles(json.vehicles ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải điều hành tour");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredDepartures = React.useMemo(() => {
    return departures.filter((dep) => {
      if (filterTab === "OPERATING") return dep.status === "OPERATING";
      if (filterTab === "UPCOMING") return dep.status === "PLANNED" || dep.status === "CONFIRMED";
      if (filterTab === "ISSUES") {
        return (
          dep.guideAssignments.length === 0 ||
          dep.vehicleAssignments.length === 0 ||
          dep.serviceOrders.some((s) => s.status === "DRAFT" || s.status === "REQUESTED")
        );
      }
      return true;
    });
  }, [departures, filterTab]);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTarget || !selectedResourceId) return;
    setAssignError(null);
    setSaving(true);
    try {
      const payload =
        assignTarget.type === "GUIDE"
          ? { type: "GUIDE", departureId: assignTarget.departure.id, guideId: selectedResourceId }
          : { type: "VEHICLE", departureId: assignTarget.departure.id, vehicleId: selectedResourceId };

      const res = await fetch("/api/operations/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setAssignError(json.error || "Không thể phân công");
        return;
      }
      setAssignTarget(null);
      setSelectedResourceId("");
      fetchData();
    } finally {
      setSaving(false);
    }
  }

  async function handleAdvanceStatus(departureId: string, status: "OPERATING" | "COMPLETED") {
    const res = await fetch(`/api/operations/departures/${departureId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể chuyển trạng thái đoàn");
      return;
    }
    fetchData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Tour Control Center — Điều hành Tour
          </h1>
          <p className="text-xs text-muted-foreground">
            Điều phối HDV & Phương tiện (tự động kiểm tra trùng lịch và sức chứa), Operation Sheet PDF và giám sát dịch vụ
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-md border bg-muted/50 p-1">
          {[
            { key: "ALL", label: "Tất cả" },
            { key: "UPCOMING", label: "Sắp khởi hành" },
            { key: "OPERATING", label: "Đang chạy" },
            { key: "ISSUES", label: "Cần xử lý" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterTab(tab.key as typeof filterTab)}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                filterTab === tab.key
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={fetchData} />
      ) : filteredDepartures.length === 0 ? (
        <EmptyState
          title="Chưa có chuyến khởi hành phù hợp"
          description="Khi Booking được xác nhận hoặc chuyển từ Báo giá, chuyến khởi hành (Departure) sẽ tự động hiển thị tại đây."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredDepartures.map((dep) => {
            const missingGuide = dep.guideAssignments.length === 0;
            const missingVehicle = dep.vehicleAssignments.length === 0;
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
                        {dep.isLocked && <Badge variant="success">Đã chốt sổ</Badge>}
                      </div>
                      <CardTitle className="mt-1 text-base">{dep.tour.name}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {dep.departureDate.slice(0, 10)} → {dep.returnDate.slice(0, 10)} •{" "}
                        {dep.bookedPax}/{dep.maxCapacity} khách • {dep.bookings.length} booking
                      </p>
                    </div>
                    <Badge variant="outline">{dep.status}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md border p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-muted-foreground">Hướng dẫn viên</span>
                        {missingGuide ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                        )}
                      </div>
                      <p className="mt-1 font-medium text-foreground">
                        {dep.guideAssignments[0]?.guide.fullName || "Chưa phân công"}
                      </p>
                    </div>
                    <div className="rounded-md border p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-muted-foreground">Phương tiện</span>
                        {missingVehicle ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                        )}
                      </div>
                      <p className="mt-1 font-medium text-foreground">
                        {dep.vehicleAssignments[0]
                          ? `${dep.vehicleAssignments[0].vehicle.plateNumber} (${dep.vehicleAssignments[0].vehicle.seatCapacity} chỗ)`
                          : "Chưa phân công"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {!dep.isLocked && dep.status === "CONFIRMED" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleAdvanceStatus(dep.id, "OPERATING")}
                      >
                        <Play className="h-3.5 w-3.5 text-success" />
                        Bắt đầu chạy
                      </Button>
                    )}
                    {!dep.isLocked && dep.status === "OPERATING" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleAdvanceStatus(dep.id, "COMPLETED")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                        Kết thúc tour
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={dep.isLocked}
                      onClick={() => {
                        setAssignError(null);
                        setSelectedResourceId("");
                        setAssignTarget({ departure: dep, type: "GUIDE" });
                      }}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Phân công HDV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={dep.isLocked}
                      onClick={() => {
                        setAssignError(null);
                        setSelectedResourceId("");
                        setAssignTarget({ departure: dep, type: "VEHICLE" });
                      }}
                    >
                      <Bus className="h-3.5 w-3.5" />
                      Phân công Xe
                    </Button>
                    <Button
                      variant="accent"
                      size="sm"
                      onClick={() => setOpSheetDep(dep)}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Operation Sheet
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Assign Guide / Vehicle Modal */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={
          assignTarget?.type === "GUIDE"
            ? `Phân công Hướng dẫn viên — ${assignTarget.departure.code}`
            : `Phân công Phương tiện — ${assignTarget?.departure.code ?? ""}`
        }
        description="Hệ thống tự động kiểm tra xung đột lịch trùng và sức chứa xe."
        size="md"
      >
        <form onSubmit={handleAssign} className="space-y-4">
          {assignError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {assignError}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium">
              {assignTarget?.type === "GUIDE" ? "Chọn Hướng dẫn viên *" : "Chọn Phương tiện *"}
            </label>
            <Select
              required
              value={selectedResourceId}
              onChange={(e) => setSelectedResourceId(e.target.value)}
            >
              <option value="">-- Lựa chọn --</option>
              {assignTarget?.type === "GUIDE"
                ? guides.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.fullName} ({g.languages.map((l) => l.languageCode).join(", ")})
                    </option>
                  ))
                : vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber} — {v.seatCapacity} chỗ ({v.vehicleType})
                    </option>
                  ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAssignTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang kiểm tra..." : "Xác nhận phân công"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Operation Sheet Printable Modal */}
      <Modal
        open={Boolean(opSheetDep)}
        onClose={() => setOpSheetDep(null)}
        title={`Operation Sheet — ${opSheetDep?.code ?? ""}`}
        size="xl"
      >
        {opSheetDep && (
          <div className="space-y-4 text-sm">
            <div className="flex items-start justify-between border-b pb-3">
              <div>
                <h2 className="text-base font-bold">VIETNAM HOLIDAY — LỆNH ĐIỀU HÀNH TOUR</h2>
                <p className="text-xs text-muted-foreground">{opSheetDep.tour.name}</p>
              </div>
              <div className="text-right text-xs">
                <p className="font-semibold">{opSheetDep.code}</p>
                <p>
                  {opSheetDep.departureDate.slice(0, 10)} → {opSheetDep.returnDate.slice(0, 10)}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded border p-3">
                <p className="text-muted-foreground">Tổng khách</p>
                <p className="font-semibold">{opSheetDep.bookedPax} pax</p>
              </div>
              <div className="rounded border p-3">
                <p className="text-muted-foreground">Hướng dẫn viên</p>
                <p className="font-semibold">
                  {opSheetDep.guideAssignments[0]?.guide.fullName || "Chưa phân công"}
                </p>
              </div>
              <div className="rounded border p-3">
                <p className="text-muted-foreground">Phương tiện</p>
                <p className="font-semibold">
                  {opSheetDep.vehicleAssignments[0]?.vehicle.plateNumber || "Chưa phân công"}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                Danh sách Booking trong đoàn ({opSheetDep.bookings.length})
              </p>
              <div className="divide-y rounded border text-xs">
                {opSheetDep.bookings.map((b) => (
                  <div key={b.id} className="flex justify-between p-2.5">
                    <span>
                      <Link
                        href={`/bookings/${b.id}`}
                        className="font-semibold text-accent hover:underline"
                      >
                        {b.code}
                      </Link>{" "}
                      — {b.travelAgent?.companyName || b.customer?.fullName || "Khách lẻ"}
                    </span>
                    <span>
                      {b.totalPax} pax • {b.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <Button variant="outline" onClick={() => setOpSheetDep(null)}>
                Đóng
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                In / Xuất PDF Operation Sheet
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
