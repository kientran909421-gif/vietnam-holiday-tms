"use client";

import * as React from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormDialog } from "@/components/ui/form-dialog";
import { sendJson } from "@/lib/client-api";
import type { Company } from "@/lib/departures/company";
import { useApiData } from "@/lib/use-api-data";

const FIELDS: Array<{ name: keyof Company; label: string; hint?: string; long?: boolean }> = [
  { name: "legalName", label: "Tên công ty" },
  { name: "address", label: "Địa chỉ" },
  { name: "taxCode", label: "Mã số thuế" },
  { name: "phone", label: "Điện thoại" },
  { name: "licenseNo", label: "Giấy phép lữ hành quốc tế" },
  { name: "city", label: "Nơi ký giấy tờ", hint: "Ví dụ: Đà Nẵng" },
  { name: "representative", label: "Người đại diện" },
  { name: "representativeTitle", label: "Chức vụ" },
  { name: "agentContact", label: "Người liên hệ cho đại lý", hint: "In trên 團體合約書 và 團體報價單" },
  { name: "guideNotes", label: "Lưu ý mặc định cho HDV", hint: "In trên bảng điều tour", long: true },
  { name: "agentTerms", label: "Điều khoản cho đại lý (tiếng Trung)", hint: "In trong mục 備註", long: true },
];

/** Company details printed on every document. */
export function CompanyCard() {
  const { data, error, reload } = useApiData<{ company: Company; canEdit: boolean }>(
    "/api/settings/company"
  );
  const [editing, setEditing] = React.useState(false);

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div className="space-y-1">
          <CardTitle>Thông tin công ty trên giấy tờ</CardTitle>
          <CardDescription>
            Dùng cho hợp đồng, lệnh điều tour, giấy giới thiệu và báo giá.
          </CardDescription>
        </div>
        {data?.canEdit && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" />
            Sửa
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-2 text-xs sm:grid-cols-2">
        {error && <p className="text-destructive">{error}</p>}
        {data &&
          FIELDS.map((f) => (
            <p key={f.name} className={f.long ? "whitespace-pre-line sm:col-span-2" : ""}>
              <span className="text-muted-foreground">{f.label}: </span>
              {data.company[f.name] || "chưa nhập"}
            </p>
          ))}
      </CardContent>
      {editing && data && (
        <FormDialog
          title="Thông tin công ty"
          initial={Object.fromEntries(FIELDS.map((f) => [f.name, data.company[f.name]]))}
          fields={FIELDS.map((f) => ({
            name: f.name,
            label: f.label,
            hint: f.hint,
            type: f.long ? "textarea" : "text",
          }))}
          onSubmit={async (values) => {
            await sendJson("PATCH", "/api/settings/company", values);
            reload();
          }}
          onClose={() => setEditing(false)}
        />
      )}
    </Card>
  );
}
