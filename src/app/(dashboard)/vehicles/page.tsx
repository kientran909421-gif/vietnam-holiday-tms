"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { formatCompactVnd } from "@/lib/utils";

interface VehicleRow {
  id: string;
  plateNumber: string;
  vehicleType: string;
  seatCapacity: number;
  ownership: string;
  defaultDailyCostVnd: string;
  status: string;
  supplier?: { name: string } | null;
  _count: { assignments: number };
}

export default function VehiclesPage() {
  const [vehicles, setVehicles] = React.useState<VehicleRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    plateNumber: "",
    vehicleType: "SEAT_29",
    seatCapacity: "29",
    ownership: "SUPPLIER",
    defaultDailyCostVnd: "3200000",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/vehicles", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setVehicles(json.vehicles ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải phương tiện");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setOpen(false);
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  const columns: ColumnDef<VehicleRow>[] = [
    { accessorKey: "plateNumber", header: "Biển số xe" },
    { accessorKey: "vehicleType", header: "Loại xe" },
    {
      accessorKey: "seatCapacity",
      header: "Sức chứa",
      cell: ({ row }) => `${row.original.seatCapacity} chỗ`,
    },
    { accessorKey: "ownership", header: "Sở hữu" },
    {
      accessorKey: "defaultDailyCostVnd",
      header: "Chi phí / ngày",
      cell: ({ row }) => formatCompactVnd(Number(row.original.defaultDailyCostVnd)),
    },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row }) => <Badge variant="success">{row.original.status}</Badge>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Quản lý Phương tiện & Nhà xe</h1>
          <p className="text-xs text-muted-foreground">
            Kiểm soát sức chứa, chống trùng lịch điều phối và chi phí vận chuyển
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Thêm Phương tiện
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <DataTable columns={columns} data={vehicles} isLoading={loading} />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Thêm Phương tiện mới" size="md">
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            required
            placeholder="Biển số xe (VD: 29B-123.45) *"
            value={form.plateNumber}
            onChange={(e) => setForm({ ...form, plateNumber: e.target.value })}
          />
          <Select
            value={form.vehicleType}
            onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
          >
            <option value="SEAT_4">Xe 4 chỗ</option>
            <option value="SEAT_7">Xe 7 chỗ</option>
            <option value="SEAT_16">Xe 16 chỗ</option>
            <option value="SEAT_29">Xe 29 chỗ</option>
            <option value="SEAT_35">Xe 35 chỗ</option>
            <option value="SEAT_45">Xe 45 chỗ</option>
            <option value="LIMOUSINE">Limousine</option>
          </Select>
          <Input
            type="number"
            required
            placeholder="Số chỗ ngồi"
            value={form.seatCapacity}
            onChange={(e) => setForm({ ...form, seatCapacity: e.target.value })}
          />
          <Input
            type="number"
            placeholder="Chi phí mặc định / ngày (VND)"
            value={form.defaultDailyCostVnd}
            onChange={(e) => setForm({ ...form, defaultDailyCostVnd: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu xe
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
