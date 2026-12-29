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
import { toOptions } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { formatCompactVnd } from "@/lib/utils";

interface GuideRow {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  email: string | null;
  guideType: string;
  licenseNumber: string | null;
  licenseExpiry: string | null;
  foreignName: string | null;
  /** Only sent to those who prepare the contract. */
  dateOfBirth?: string | null;
  idCardNumber?: string | null;
  defaultDailyRateVnd?: string;
  status: string;
  user: { email: string } | null;
  languages: Array<{ languageCode: string; proficiency: string }>;
  _count: { assignments: number };
}

const TYPES = { DOMESTIC: "Nội địa", INBOUND: "Quốc tế (Inbound)", BOTH: "Cả hai" };
const STATUSES = { ACTIVE: "Đang làm việc", INACTIVE: "Tạm nghỉ", BLACKLISTED: "Ngừng hợp tác" };

export default function GuidesPage() {
  const { data, loading, error, reload } = useApiData<{
    guides: GuideRow[];
    permissions: Record<string, string>;
    canLinkLogin: boolean;
  }>("/api/guides");
  const [editing, setEditing] = React.useState<GuideRow | "new" | null>(null);
  const permissions = data?.permissions ?? {};
  const row = editing === "new" ? null : editing;

  async function save({ languagesText, ...values }: FormValues) {
    const languages = languagesText
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .map((languageCode) => ({
        languageCode,
        // Editing the list keeps the level already recorded for a language.
        proficiency:
          row?.languages.find((l) => l.languageCode === languageCode)?.proficiency ?? "FLUENT",
      }));
    if (row) await sendJson("PATCH", `/api/guides/${row.id}`, { ...values, languages });
    else await sendJson("POST", "/api/guides", { ...values, languages });
    reload();
  }

  const columns: ColumnDef<GuideRow>[] = [
    { accessorKey: "code", header: "Mã HDV" },
    { accessorKey: "fullName", header: "Họ tên" },
    { accessorKey: "phone", header: "Điện thoại" },
    {
      id: "langs",
      header: "Ngoại ngữ",
      cell: ({ row: r }) => (
        <div className="flex flex-wrap gap-1">
          {r.original.languages.map((l) => (
            <Badge key={l.languageCode} variant="accent">
              {l.languageCode}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      id: "type",
      header: "Loại HDV",
      accessorFn: (g) => TYPES[g.guideType as keyof typeof TYPES] ?? g.guideType,
    },
    {
      accessorKey: "defaultDailyRateVnd",
      header: "Thù lao / ngày",
      cell: ({ row: r }) =>
        r.original.defaultDailyRateVnd === undefined
          ? "—"
          : formatCompactVnd(Number(r.original.defaultDailyRateVnd)),
    },
    { id: "tours", header: "Lịch sử tour", accessorFn: (g) => `${g._count.assignments} chuyến` },
    {
      accessorKey: "status",
      header: "Trạng thái",
      cell: ({ row: r }) => (
        <Badge variant={r.original.status === "ACTIVE" ? "success" : "warning"}>
          {STATUSES[r.original.status as keyof typeof STATUSES] ?? r.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row: r }) =>
        permissions["guides:edit"] ? (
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
          <h1 className="text-xl font-semibold">Quản lý Hướng dẫn viên</h1>
          <p className="text-xs text-muted-foreground">
            Quản lý ngoại ngữ ưu tiên cho đoàn Inbound, thù lao và lịch sử dẫn tour
          </p>
        </div>
        {permissions["guides:create"] && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" />
            Thêm HDV
          </Button>
        )}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <DataTable columns={columns} data={data?.guides ?? []} isLoading={loading} />
      )}

      {editing && (
        <FormDialog
          title={row ? `Sửa hồ sơ ${row.fullName}` : "Thêm Hướng dẫn viên mới"}
          initial={{
            fullName: row?.fullName ?? "",
            phone: row?.phone ?? "",
            email: row?.email ?? "",
            guideType: row?.guideType ?? "BOTH",
            licenseNumber: row?.licenseNumber ?? "",
            licenseExpiry: row?.licenseExpiry?.slice(0, 10) ?? "",
            foreignName: row?.foreignName ?? "",
            dateOfBirth: row?.dateOfBirth?.slice(0, 10) ?? "",
            idCardNumber: row?.idCardNumber ?? "",
            defaultDailyRateVnd: String(Number(row?.defaultDailyRateVnd ?? 1200000)),
            languagesText: row?.languages.map((l) => l.languageCode).join(", ") ?? "VI, EN",
            ...(row ? { status: row.status } : {}),
            ...(row && data?.canLinkLogin ? { loginEmail: row.user?.email ?? "" } : {}),
          }}
          fields={[
            { name: "fullName", label: "Họ tên", required: true },
            { name: "phone", label: "Số điện thoại", required: true },
            { name: "email", label: "Email", type: "email" },
            { name: "guideType", label: "Loại HDV", type: "select", options: toOptions(TYPES) },
            { name: "licenseNumber", label: "Số thẻ HDV" },
            { name: "licenseExpiry", label: "Thẻ có giá trị đến", type: "date" },
            {
              name: "foreignName",
              label: "Tên tiếng Trung / tiếng Anh",
              hint: "In trên giấy tờ cho khách và đại lý",
            },
            { name: "dateOfBirth", label: "Ngày sinh", type: "date" },
            { name: "idCardNumber", label: "Số CCCD", hint: "Đủ 12 số, dùng cho hợp đồng HDV" },
            { name: "defaultDailyRateVnd", label: "Thù lao / ngày (VND)", type: "number" },
            {
              name: "languagesText",
              label: "Ngôn ngữ",
              hint: "Mã ngôn ngữ, cách nhau bằng dấu phẩy: VI, EN, KO, ZH, JA",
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
            ...(row && data?.canLinkLogin
              ? [
                  {
                    name: "loginEmail",
                    label: "Tài khoản đăng nhập",
                    type: "email" as const,
                    hint: "Email của tài khoản vai trò Hướng dẫn viên. Để trống nếu chưa có.",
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
