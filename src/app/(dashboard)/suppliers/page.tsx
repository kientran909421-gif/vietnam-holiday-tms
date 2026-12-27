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

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  supplierType: string;
  city: string | null;
  contactName: string | null;
  phone: string | null;
  paymentTerms: string | null;
  _count: { serviceOrders: number; payables: number };
}

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = React.useState<SupplierRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    supplierType: "HOTEL",
    city: "Hà Nội",
    contactName: "",
    phone: "",
    email: "",
    paymentTerms: "Thanh toán sau tour 7 ngày",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/suppliers", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setSuppliers(json.suppliers ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải nhà cung cấp");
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
      const res = await fetch("/api/suppliers", {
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

  const columns: ColumnDef<SupplierRow>[] = [
    { accessorKey: "code", header: "Mã NCC" },
    { accessorKey: "name", header: "Tên nhà cung cấp" },
    {
      accessorKey: "supplierType",
      header: "Loại dịch vụ",
      cell: ({ row }) => <Badge variant="secondary">{row.original.supplierType}</Badge>,
    },
    { accessorKey: "city", header: "Địa bàn" },
    { accessorKey: "contactName", header: "Liên hệ" },
    { accessorKey: "phone", header: "Điện thoại" },
    {
      id: "orders",
      header: "Đơn đặt DV",
      cell: ({ row }) => row.original._count.serviceOrders,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Quản lý Nhà cung cấp & Dịch vụ</h1>
          <p className="text-xs text-muted-foreground">
            Khách sạn, nhà hàng, nhà xe, điểm tham quan, bảng giá và theo dõi xác nhận dịch vụ
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Thêm Nhà cung cấp
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <DataTable columns={columns} data={suppliers} isLoading={loading} />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Thêm Nhà cung cấp mới" size="md">
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            required
            placeholder="Tên nhà cung cấp *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Select
            value={form.supplierType}
            onChange={(e) => setForm({ ...form, supplierType: e.target.value })}
          >
            <option value="HOTEL">Khách sạn</option>
            <option value="RESTAURANT">Nhà hàng</option>
            <option value="TRANSPORT">Nhà xe</option>
            <option value="ATTRACTION">Điểm tham quan</option>
            <option value="EXPERIENCE">Đơn vị trải nghiệm</option>
            <option value="AIRLINE">Hàng không</option>
            <option value="OTHER">Khác</option>
          </Select>
          <Input
            placeholder="Thành phố / Khu vực"
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
          />
          <Input
            placeholder="Người liên hệ"
            value={form.contactName}
            onChange={(e) => setForm({ ...form, contactName: e.target.value })}
          />
          <Input
            placeholder="Số điện thoại"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Input
            placeholder="Điều khoản thanh toán"
            value={form.paymentTerms}
            onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu NCC
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
