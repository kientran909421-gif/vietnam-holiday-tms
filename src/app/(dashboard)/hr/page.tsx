"use client";

import * as React from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { errorText, sendJson } from "@/lib/client-api";
import { toOptions, withEmpty } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  position: string | null;
  department: { name: string };
  user: { email: string; role: { name: string } };
}

interface TaskRow {
  id: string;
  title: string;
  phase: string;
  priority: string;
  status: string;
  dueDate: string | null;
  assignedTo?: { fullName: string } | null;
  departure?: { code: string } | null;
}

export default function HrPage() {
  const { data, loading, error, reload } = useApiData<{
    employees: EmployeeRow[];
    tasks: TaskRow[];
    permissions: Record<string, string>;
  }>("/api/tasks");
  const [open, setOpen] = React.useState(false);
  const employees = data?.employees ?? [];
  const tasks = data?.tasks ?? [];
  const permissions = data?.permissions ?? {};

  async function markDone(id: string) {
    try {
      await sendJson("PATCH", "/api/tasks", { id, status: "DONE" });
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Nhân sự & Quản lý Công việc</h1>
          <p className="text-xs text-muted-foreground">
            Danh sách nhân viên theo phòng ban và checklist công việc điều hành / kinh doanh
          </p>
        </div>
        {permissions["hr:create"] && (
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Giao công việc
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-56 w-full" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>Công việc & Checklist ({tasks.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {tasks.length === 0 ? (
                <EmptyState
                  title="Chưa có công việc"
                  description="Tạo công việc mới để giao cho nhân viên Sales hoặc Điều hành."
                />
              ) : (
                tasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-md border p-3 text-xs"
                  >
                    <div>
                      <p className="font-medium text-foreground">{t.title}</p>
                      <p className="text-muted-foreground">
                        {t.phase} • {t.assignedTo?.fullName || "Chưa gán"} • Hạn:{" "}
                        {t.dueDate ? t.dueDate.slice(0, 10) : "—"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={t.status === "DONE" ? "success" : "warning"}>
                        {t.status}
                      </Badge>
                      {t.status !== "DONE" && permissions["hr:edit"] && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Đánh dấu xong: ${t.title}`}
                          onClick={() => markDone(t.id)}
                        >
                          <CheckCircle2 className="h-4 w-4 text-success" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>Nhân sự doanh nghiệp ({employees.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {employees.map((emp) => (
                <div key={emp.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-foreground">{emp.fullName}</p>
                    <p className="text-muted-foreground">
                      {emp.department.name} • {emp.user.email}
                    </p>
                  </div>
                  <Badge variant="secondary">{emp.user.role.name}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {open && (
        <FormDialog
          title="Giao công việc mới"
          initial={{ phase: "PRE_TOUR", priority: "HIGH" }}
          fields={[
            { name: "title", label: "Nội dung công việc", required: true, wide: true },
            {
              name: "phase",
              label: "Giai đoạn",
              type: "select",
              options: toOptions({
                PRE_TOUR: "Trước tour",
                IN_TOUR: "Trong tour",
                POST_TOUR: "Sau tour",
                GENERAL: "Chung",
              }),
            },
            {
              name: "priority",
              label: "Mức ưu tiên",
              type: "select",
              options: toOptions({
                LOW: "Thấp",
                MEDIUM: "Trung bình",
                HIGH: "Cao",
                URGENT: "Khẩn cấp",
              }),
            },
            {
              name: "assignedToId",
              label: "Người phụ trách",
              type: "select",
              options: withEmpty(
                "-- Giao cho tôi --",
                employees.map((e) => ({ value: e.id, label: e.fullName }))
              ),
            },
            { name: "dueDate", label: "Hạn hoàn thành", type: "date" },
          ]}
          onSubmit={async (values) => {
            await sendJson("POST", "/api/tasks", {
              ...values,
              assignedToId: values.assignedToId || null,
            });
            reload();
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
