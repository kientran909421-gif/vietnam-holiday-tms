"use client";

import * as React from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";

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
  const [employees, setEmployees] = React.useState<EmployeeRow[]>([]);
  const [tasks, setTasks] = React.useState<TaskRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    title: "",
    phase: "PRE_TOUR",
    priority: "HIGH",
    dueDate: "",
    assignedToId: "",
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setEmployees(json.employees ?? []);
      setTasks(json.tasks ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải nhân sự & công việc");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, assignedToId: form.assignedToId || null }),
    });
    if (res.ok) {
      setOpen(false);
      setForm({ title: "", phase: "PRE_TOUR", priority: "HIGH", dueDate: "", assignedToId: "" });
      load();
    }
  }

  async function markDone(id: string) {
    await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "DONE" }),
    });
    load();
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
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Giao công việc
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-56 w-full" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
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
                      {t.status !== "DONE" && (
                        <Button size="sm" variant="ghost" onClick={() => markDone(t.id)}>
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

      <Modal open={open} onClose={() => setOpen(false)} title="Giao công việc mới" size="md">
        <form onSubmit={handleCreateTask} className="space-y-3">
          <Input
            required
            placeholder="Nội dung công việc *"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Select value={form.phase} onChange={(e) => setForm({ ...form, phase: e.target.value })}>
            <option value="PRE_TOUR">Trước tour (Pre-Tour)</option>
            <option value="IN_TOUR">Trong tour (In-Tour)</option>
            <option value="POST_TOUR">Sau tour (Post-Tour)</option>
            <option value="GENERAL">Chung</option>
          </Select>
          <Select
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value })}
          >
            <option value="LOW">Thấp</option>
            <option value="MEDIUM">Trung bình</option>
            <option value="HIGH">Cao</option>
            <option value="URGENT">Khẩn cấp</option>
          </Select>
          <Select
            value={form.assignedToId}
            onChange={(e) => setForm({ ...form, assignedToId: e.target.value })}
          >
            <option value="">-- Người phụ trách --</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button type="submit">Lưu công việc</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
