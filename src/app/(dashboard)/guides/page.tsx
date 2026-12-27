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

interface GuideRow {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  guideType: string;
  licenseNumber: string | null;
  defaultDailyRateVnd: string;
  status: string;
  languages: Array<{ languageCode: string; proficiency: string }>;
  _count: { assignments: number };
}

export default function GuidesPage() {
  const [guides, setGuides] = React.useState<GuideRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    fullName: "",
    phone: "",
    email: "",
    guideType: "BOTH",
    licenseNumber: "",
    defaultDailyRateVnd: "1200000",
    languagesText: "VI, EN",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/guides", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setGuides(json.guides ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải danh sách HDV");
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
      const languages = form.languagesText
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .map((code) => ({ languageCode: code, proficiency: "FLUENT" }));
      const res = await fetch("/api/guides", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, languages }),
      });
      if (res.ok) {
        setOpen(false);
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  const columns: ColumnDef<GuideRow>[] = [
    { accessorKey: "code", header: "Mã HDV" },
    { accessorKey: "fullName", header: "Họ tên" },
    { accessorKey: "phone", header: "Điện thoại" },
    {
      id: "langs",
      header: "Ngoại ngữ",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.languages.map((l) => (
            <Badge key={l.languageCode} variant="accent">
              {l.languageCode}
            </Badge>
          ))}
        </div>
      ),
    },
    { accessorKey: "guideType", header: "Loại HDV" },
    {
      accessorKey: "defaultDailyRateVnd",
      header: "Thù lao / ngày",
      cell: ({ row }) => formatCompactVnd(Number(row.original.defaultDailyRateVnd)),
    },
    {
      id: "tours",
      header: "Lịch sử tour",
      cell: ({ row }) => `${row.original._count.assignments} chuyến`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Quản lý Hướng dẫn viên</h1>
          <p className="text-xs text-muted-foreground">
            Quản lý ngoại ngữ ưu tiên cho đoàn Inbound, thù lao và lịch sử dẫn tour
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Thêm HDV
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <DataTable columns={columns} data={guides} isLoading={loading} />
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Thêm Hướng dẫn viên mới" size="md">
        <form onSubmit={handleSubmit} className="space-y-3">
          <Input
            required
            placeholder="Họ tên HDV *"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
          <Input
            required
            placeholder="Số điện thoại *"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Select
            value={form.guideType}
            onChange={(e) => setForm({ ...form, guideType: e.target.value })}
          >
            <option value="DOMESTIC">Nội địa</option>
            <option value="INBOUND">Quốc tế (Inbound)</option>
            <option value="BOTH">Cả hai</option>
          </Select>
          <Input
            placeholder="Ngôn ngữ (VD: VI, EN, KO, ZH, JA)"
            value={form.languagesText}
            onChange={(e) => setForm({ ...form, languagesText: e.target.value })}
          />
          <Input
            type="number"
            placeholder="Thù lao mặc định / ngày (VND)"
            value={form.defaultDailyRateVnd}
            onChange={(e) => setForm({ ...form, defaultDailyRateVnd: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              Lưu HDV
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
