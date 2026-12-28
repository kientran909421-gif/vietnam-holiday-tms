"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { ErrorState } from "@/components/ui/states";
import { sendJson } from "@/lib/client-api";
import { toOptions, VEHICLE_TYPES, withEmpty } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { formatCompactVnd } from "@/lib/utils";

interface VehicleRow {
  id: string;
  plateNumber: string;
  vehicleType: keyof typeof VEHICLE_TYPES;
  seatCapacity: number;
  ownership: string;
  supplierId: string | null;
  defaultDailyCostVnd?: string;
  status: string;
}

interface VehiclesResponse {
  vehicles: VehicleRow[];
  suppliers: Array<{ id: string; name: string }>;
  permissions: Record<string, string>;
}

const STATUSES = { AVAILABLE: "Sẵn sàng", MAINTENANCE: "Bảo dưỡng", INACTIVE: "Ngừng hoạt động" };
const OWNERSHIP = { SUPPLIER: "Xe thuê", OWNED: "Xe công ty" };

export default function VehiclesPage() {
  const { data, loading, error, reload } = useApiData<VehiclesResponse>("/api/vehicles");
  const [editing, setEditing] = React.useState<VehicleRow | "new" | null>(null);
  const permissions = data?.permissions ?? {};
  const row = editing === "new" ? null : editing;

  async function save(values: FormValues) {
    const body = { ...values, supplierId: values.supplierId || null };
    if (row) await sendJson("PATCH", `/api/vehicles/${row.id}`, body);
    else await sendJson("POST", "/api/vehicles", body);
    reload();
  }

  const columns: ColumnDef<VehicleRow>[] = [
    { accessorKey: "plateNumber", header: "Biển số xe" },
    { id: "type", header: "Loại xe", accessorFn: (v) => VEHICLE_TYPES[v.vehicleType] },
    { id: "seats", header: "Sức chứa", accessorFn: (v) => `${v.seatCapacity} chỗ` },
    {
      id: "ownership",
      header: "Sở hữu",
      accessorFn: (v) => OWNERSHIP[v.ownership as keyof typeof OWNERSHIP] ?? v.ownership,
    },
    {
      accessorKey: "defaultDailyCostVnd",
      header: "Chi phí / ngày",
      cell: ({ row: r }) =>
        r.original.defaultDailyCostVnd === undefined
          ? "—"
          : formatCompactVnd(Number(r.original.defaultDailyCostVnd)),
    },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row: r }) => (
        <Badge variant={r.original.status === "AVAILABLE" ? "success" : "warning"}>
          {STATUSES[r.original.status as keyof typeof STATUSES] ?? r.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row: r }) =>
        permissions["vehicles:edit"] ? (
          <Button variant="ghost" size="sm" onClick={() => setEditing(r.original)}>
            <Pencil className="h-3.5 w-3.5" />
            Sửa
          </Button>
        ) : null,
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
        {permissions["vehicles:create"] && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            Thêm Phương tiện
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable columns={columns} data={data?.vehicles ?? []} isLoading={loading} />
      )}

      {editing && (
        <FormDialog
          title={row ? `Sửa xe ${row.plateNumber}` : "Thêm Phương tiện mới"}
          initial={{
            plateNumber: "",
            vehicleType: row?.vehicleType ?? "SEAT_29",
            seatCapacity: String(row?.seatCapacity ?? 29),
            ownership: row?.ownership ?? "SUPPLIER",
            supplierId: row?.supplierId ?? "",
            defaultDailyCostVnd: String(Number(row?.defaultDailyCostVnd ?? 3200000)),
            status: row?.status ?? "AVAILABLE",
          }}
          fields={[
            ...(row
              ? []
              : [
                  {
                    name: "plateNumber",
                    label: "Biển số xe",
                    required: true,
                    placeholder: "29B-123.45",
                  },
                ]),
            { name: "vehicleType", label: "Loại xe", type: "select", options: toOptions(VEHICLE_TYPES) },
            { name: "seatCapacity", label: "Số chỗ ngồi", type: "number", required: true, min: 4 },
            { name: "defaultDailyCostVnd", label: "Chi phí / ngày (VND)", type: "number" },
            { name: "ownership", label: "Sở hữu", type: "select", options: toOptions(OWNERSHIP) },
            {
              name: "supplierId",
              label: "Nhà xe",
              type: "select",
              options: withEmpty(
                "-- Không chọn --",
                (data?.suppliers ?? []).map((s) => ({ value: s.id, label: s.name }))
              ),
            },
            ...(row
              ? [
                  {
                    name: "status",
                    label: "Trạng thái",
                    type: "select" as const,
                    options: toOptions(STATUSES),
                  },
                ]
              : []),
          ]}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
