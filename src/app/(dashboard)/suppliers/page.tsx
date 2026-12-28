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
import { SUPPLIER_TYPES, toOptions } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  supplierType: keyof typeof SUPPLIER_TYPES;
  city: string | null;
  address: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  paymentTerms: string | null;
  notes: string | null;
  isActive: boolean;
  _count: { serviceOrders: number };
}

export default function SuppliersPage() {
  const { data, loading, error, reload } = useApiData<{
    suppliers: SupplierRow[];
    permissions: Record<string, string>;
  }>("/api/suppliers");
  const [editing, setEditing] = React.useState<SupplierRow | "new" | null>(null);
  const permissions = data?.permissions ?? {};
  const row = editing === "new" ? null : editing;

  async function save(values: FormValues) {
    if (row) {
      await sendJson("PATCH", `/api/suppliers/${row.id}`, {
        ...values,
        isActive: values.isActive === "true",
      });
    } else {
      await sendJson("POST", "/api/suppliers", values);
    }
    reload();
  }

  const columns: ColumnDef<SupplierRow>[] = [
    { accessorKey: "code", header: "Mã NCC" },
    { accessorKey: "name", header: "Tên nhà cung cấp" },
    {
      id: "type",
      header: "Loại dịch vụ",
      accessorFn: (s) => SUPPLIER_TYPES[s.supplierType],
      cell: ({ getValue }) => <Badge variant="secondary">{getValue<string>()}</Badge>,
    },
    { accessorKey: "city", header: "Địa bàn" },
    { accessorKey: "contactName", header: "Liên hệ" },
    { accessorKey: "phone", header: "Điện thoại" },
    { id: "orders", header: "Đơn đặt DV", accessorFn: (s) => s._count.serviceOrders },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row: r }) => (
        <Badge variant={r.original.isActive ? "success" : "warning"}>
          {r.original.isActive ? "Đang hợp tác" : "Ngừng hợp tác"}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row: r }) =>
        permissions["suppliers:edit"] ? (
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
          <h1 className="text-xl font-semibold">Quản lý Nhà cung cấp & Dịch vụ</h1>
          <p className="text-xs text-muted-foreground">
            Khách sạn, nhà hàng, nhà xe, điểm tham quan và theo dõi xác nhận dịch vụ
          </p>
        </div>
        {permissions["suppliers:create"] && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            Thêm Nhà cung cấp
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable columns={columns} data={data?.suppliers ?? []} isLoading={loading} />
      )}

      {editing && (
        <FormDialog
          title={row ? `Sửa ${row.name}` : "Thêm Nhà cung cấp mới"}
          initial={{
            name: row?.name ?? "",
            supplierType: row?.supplierType ?? "HOTEL",
            city: row ? (row.city ?? "") : "Hà Nội",
            address: row?.address ?? "",
            contactName: row?.contactName ?? "",
            phone: row?.phone ?? "",
            email: row?.email ?? "",
            paymentTerms: row ? (row.paymentTerms ?? "") : "Thanh toán sau tour 7 ngày",
            notes: row?.notes ?? "",
            ...(row ? { isActive: row.isActive ? "true" : "" } : {}),
          }}
          fields={[
            { name: "name", label: "Tên nhà cung cấp", required: true },
            {
              name: "supplierType",
              label: "Loại dịch vụ",
              type: "select",
              options: toOptions(SUPPLIER_TYPES),
            },
            { name: "city", label: "Thành phố / Khu vực" },
            { name: "address", label: "Địa chỉ" },
            { name: "contactName", label: "Người liên hệ" },
            { name: "phone", label: "Số điện thoại" },
            { name: "email", label: "Email", type: "email" },
            { name: "paymentTerms", label: "Điều khoản thanh toán" },
            { name: "notes", label: "Ghi chú", type: "textarea" },
            ...(row
              ? [{ name: "isActive", label: "Đang hợp tác", type: "checkbox" as const }]
              : []),
          ]}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
