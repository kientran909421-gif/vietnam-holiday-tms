"use client";

import * as React from "react";
import { Lock, Plus, Shield, ShieldAlert, Trash2, Unlock, Users } from "lucide-react";
import type { DataScope, RoleCode } from "@prisma/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { ROLE_LABELS, type ActionKey, type ModuleKey } from "@/lib/auth/rbac";

const ALL_MODULES: ModuleKey[] = [
  "dashboard",
  "crm",
  "agents",
  "tours",
  "quotations",
  "bookings",
  "operations",
  "guides",
  "vehicles",
  "suppliers",
  "finance",
  "hr",
  "reports",
  "documents",
  "settings",
];

const ALL_ACTIONS: ActionKey[] = ["view", "create", "edit", "delete", "approve", "export"];

interface UserItem {
  id: string;
  email: string;
  isActive: boolean;
  lastLoginAt: string | null;
  role: { id: string; code: RoleCode; name: string };
  employee?: {
    fullName: string;
    position: string | null;
    department: { name: string };
  } | null;
}

interface RoleItem {
  id: string;
  code: RoleCode;
  name: string;
  description: string | null;
  _count?: { users: number };
  permissions?: Array<{
    dataScope: DataScope;
    permission: { module: string; action: string; code: string };
  }>;
}

interface AuditLogItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  newValues: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  actorUser?: { email: string; role: { code: RoleCode; name: string } } | null;
}

export function SecurityControlCenter({
  canEdit,
  canDelete,
  currentUserId,
}: {
  canEdit: boolean;
  canDelete: boolean;
  currentUserId: string;
}) {
  const [tab, setTab] = React.useState<"users" | "roles" | "audit">("users");
  const [users, setUsers] = React.useState<UserItem[]>([]);
  const [roles, setRoles] = React.useState<RoleItem[]>([]);
  const [departments, setDepartments] = React.useState<Array<{ id: string; name: string }>>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditLogItem[]>([]);
  const [auditFilter, setAuditFilter] = React.useState<"ALL" | "SECURITY">("ALL");
  const [selectedRoleId, setSelectedRoleId] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const [newUser, setNewUser] = React.useState({
    email: "",
    password: "",
    fullName: "",
    roleId: "",
    departmentId: "",
    position: "",
  });

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, rRes, aRes] = await Promise.all([
        fetch("/api/settings/users", { cache: "no-store" }),
        fetch("/api/settings/roles", { cache: "no-store" }),
        fetch(`/api/settings/audit-logs?filter=${auditFilter}`, { cache: "no-store" }),
      ]);
      const [uJson, rJson, aJson] = await Promise.all([uRes.json(), rRes.json(), aRes.json()]);
      if (!uRes.ok) throw new Error(uJson.error || "Không có quyền truy cập cài đặt bảo mật.");
      setUsers(uJson.users ?? []);
      setDepartments(uJson.departments ?? []);
      setRoles(rJson.roles ?? []);
      setAuditLogs(aJson.logs ?? []);
      if (!selectedRoleId && rJson.roles?.length > 0) {
        setSelectedRoleId(rJson.roles[0].id);
      }
      if (!newUser.roleId && uJson.roles?.length > 0) {
        setNewUser((p) => ({
          ...p,
          roleId: uJson.roles[0].id,
          departmentId: uJson.departments?.[0]?.id ?? "",
        }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải cấu hình bảo mật");
    } finally {
      setLoading(false);
    }
  }, [auditFilter, selectedRoleId, newUser.roleId]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newUser),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Không thể tạo tài khoản");
        return;
      }
      setCreateOpen(false);
      setNewUser((p) => ({ ...p, email: "", password: "", fullName: "", position: "" }));
      setMessage("Đã tạo tài khoản mới và ghi nhận vào Audit Log.");
      loadAll();
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateUser(userId: string, patch: { roleId?: string; isActive?: boolean }) {
    const res = await fetch("/api/settings/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...patch }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Cập nhật thất bại");
      return;
    }
    setMessage("Đã cập nhật bảo mật tài khoản (có hiệu lực ngay tại Backend).");
    loadAll();
  }

  async function handleDeleteUser(user: UserItem) {
    if (
      !confirm(
        `Xác nhận xóa tài khoản "${user.employee?.fullName || user.email}" (${user.email})? Thao tác này sẽ thu hồi toàn bộ quyền truy cập ngay lập tức.`
      )
    ) {
      return;
    }
    setMessage(null);
    const res = await fetch(`/api/settings/users?userId=${encodeURIComponent(user.id)}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể xóa tài khoản");
      return;
    }
    setMessage(json.message || "Đã xóa tài khoản thành công.");
    loadAll();
  }

  const activeRole = React.useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? roles[0],
    [roles, selectedRoleId]
  );

  async function handleToggleModulePermission(
    roleId: string,
    mod: ModuleKey,
    currentActions: ActionKey[],
    toggleAction: ActionKey,
    currentScope: DataScope
  ) {
    const exists = currentActions.includes(toggleAction);
    const nextActions = exists
      ? currentActions.filter((a) => a !== toggleAction)
      : [...currentActions, toggleAction];

    const res = await fetch("/api/settings/roles", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleId,
        module: mod,
        actions: nextActions,
        dataScope: currentScope,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể cập nhật quyền");
      return;
    }
    loadAll();
  }

  async function handleChangeScope(
    roleId: string,
    mod: ModuleKey,
    currentActions: ActionKey[],
    nextScope: DataScope
  ) {
    const res = await fetch("/api/settings/roles", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleId,
        module: mod,
        actions: currentActions.length > 0 ? currentActions : ["view"],
        dataScope: nextScope,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      alert(json.error || "Không thể cập nhật phạm vi dữ liệu");
      return;
    }
    loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Quản trị Phân quyền, Phạm vi Truy cập & Bảo mật (RBAC)
          </h1>
          <p className="text-xs text-muted-foreground">
            Phân quyền 3 lớp (PostgreSQL Triggers + Backend API DataScope + Giao diện) áp dụng tức thời cho 9 vai trò
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Tạo tài khoản nhân viên
          </Button>
        )}
      </div>

      {message && (
        <div className="rounded-md border border-success/40 bg-success/10 px-4 py-2.5 text-xs text-success">
          {message}
        </div>
      )}

      <div className="flex gap-2 border-b">
        <button
          type="button"
          onClick={() => setTab("users")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${
            tab === "users" ? "border-accent text-foreground" : "border-transparent text-muted-foreground"
          }`}
        >
          <Users className="h-4 w-4" />
          Tài khoản & Vai trò ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("roles")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${
            tab === "roles" ? "border-accent text-foreground" : "border-transparent text-muted-foreground"
          }`}
        >
          <Shield className="h-4 w-4" />
          Ma trận Phân quyền DB (9 Vai trò)
        </button>
        <button
          type="button"
          onClick={() => setTab("audit")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${
            tab === "audit" ? "border-accent text-foreground" : "border-transparent text-muted-foreground"
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          Nhật ký Bảo mật & Audit ({auditLogs.length})
        </button>
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : tab === "users" ? (
        <Card>
          <CardHeader>
            <CardTitle>Danh sách tài khoản hệ thống</CardTitle>
            <CardDescription>
              Khóa tài khoản hoặc đổi vai trò có hiệu lực ngay lập tức ở Backend API (không cần đợi hết hạn JWT)
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Nhân viên / Email</th>
                  <th className="px-3 py-2.5">Phòng ban</th>
                  <th className="px-3 py-2.5">Vai trò (Role)</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5">Đăng nhập gần nhất</th>
                  {canEdit && <th className="px-3 py-2.5 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-foreground">
                        {u.employee?.fullName || u.email}
                      </p>
                      <p className="text-muted-foreground">{u.email}</p>
                    </td>
                    <td className="px-3 py-2.5">{u.employee?.department.name || "—"}</td>
                    <td className="px-3 py-2.5">
                      {canEdit ? (
                        <Select
                          className="h-8 w-48 text-xs"
                          value={u.role.id}
                          onChange={(e) => handleUpdateUser(u.id, { roleId: e.target.value })}
                        >
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {ROLE_LABELS[r.code] || r.name}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Badge variant="secondary">{ROLE_LABELS[u.role.code]}</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={u.isActive ? "success" : "destructive"}>
                        {u.isActive ? "Đang hoạt động" : "Đã khóa"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("vi-VN") : "Chưa đăng nhập"}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant={u.isActive ? "outline" : "accent"}
                            disabled={u.id === currentUserId}
                            onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                          >
                            {u.isActive ? (
                              <>
                                <Lock className="h-3.5 w-3.5" />
                                Khóa
                              </>
                            ) : (
                              <>
                                <Unlock className="h-3.5 w-3.5" />
                                Mở khóa
                              </>
                            )}
                          </Button>
                          {canDelete && u.id !== currentUserId && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleDeleteUser(u)}
                              title="Xóa tài khoản"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Xóa
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : tab === "roles" && activeRole ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {roles.map((r) => (
              <Button
                key={r.id}
                size="sm"
                variant={activeRole.id === r.id ? "default" : "outline"}
                onClick={() => setSelectedRoleId(r.id)}
              >
                {ROLE_LABELS[r.code] || r.name} ({r._count?.users ?? 0})
              </Button>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                Cấu hình quyền Database: {ROLE_LABELS[activeRole.code] || activeRole.name}
              </CardTitle>
              <CardDescription>
                {activeRole.description} — Mọi thay đổi được lưu trực tiếp vào bảng PostgreSQL `role_permissions` và ghi Audit Log.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Phân hệ (Module)</th>
                    <th className="px-3 py-2.5">Phạm vi dữ liệu (Data Scope)</th>
                    {ALL_ACTIONS.map((act) => (
                      <th key={act} className="px-2 py-2.5 text-center uppercase">
                        {act}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {ALL_MODULES.map((mod) => {
                    const modPerms = (activeRole.permissions ?? []).filter(
                      (p) => p.permission.module === mod
                    );
                    const currentActions = modPerms.map(
                      (p) => p.permission.action as ActionKey
                    );
                    const currentScope: DataScope = modPerms[0]?.dataScope ?? "OWN";

                    return (
                      <tr key={mod} className="hover:bg-muted/30">
                        <td className="px-3 py-2.5 font-semibold uppercase">{mod}</td>
                        <td className="px-3 py-2.5">
                          {canEdit ? (
                            <Select
                              className="h-7 w-36 text-xs"
                              value={currentScope}
                              disabled={currentActions.length === 0}
                              onChange={(e) =>
                                handleChangeScope(
                                  activeRole.id,
                                  mod,
                                  currentActions,
                                  e.target.value as DataScope
                                )
                              }
                            >
                              <option value="ALL">ALL (Toàn công ty)</option>
                              <option value="DEPARTMENT">DEPARTMENT (Phòng ban)</option>
                              <option value="OWN">OWN (Cá nhân tạo)</option>
                              <option value="ASSIGNED">ASSIGNED (Được gán)</option>
                            </Select>
                          ) : (
                            <Badge variant="outline">
                              {currentActions.length > 0 ? currentScope : "—"}
                            </Badge>
                          )}
                        </td>
                        {ALL_ACTIONS.map((act) => {
                          const checked = currentActions.includes(act);
                          return (
                            <td key={act} className="px-2 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canEdit}
                                onChange={() =>
                                  handleToggleModulePermission(
                                    activeRole.id,
                                    mod,
                                    currentActions,
                                    act,
                                    currentScope
                                  )
                                }
                                className="h-4 w-4 accent-teal-600"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Nhật ký Bảo mật & Kiểm toán (Immutable PostgreSQL)</CardTitle>
              <CardDescription>
                Được bảo vệ bằng PostgreSQL Trigger — không thể sửa hoặc xóa dù truy cập trực tiếp database
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={auditFilter === "ALL" ? "default" : "outline"}
                onClick={() => setAuditFilter("ALL")}
              >
                Tất cả
              </Button>
              <Button
                size="sm"
                variant={auditFilter === "SECURITY" ? "destructive" : "outline"}
                onClick={() => setAuditFilter("SECURITY")}
              >
                Cảnh báo bảo mật
              </Button>
            </div>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        log.action === "ACCESS_DENIED" ||
                        log.action === "LOGIN_FAILED" ||
                        log.action === "LOGIN_RATE_LIMITED"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {log.action}
                    </Badge>
                    <span className="font-medium text-foreground">
                      {log.entityType} ({log.entityId})
                    </span>
                  </div>
                  <p className="mt-0.5 text-muted-foreground">
                    Tài khoản: {log.actorUser?.email || "Ẩn danh"} • IP: {log.ipAddress || "—"}
                  </p>
                </div>
                <span className="text-muted-foreground">
                  {new Date(log.createdAt).toLocaleString("vi-VN")}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo tài khoản nhân viên mới"
        size="md"
      >
        <form onSubmit={handleCreateUser} className="space-y-3">
          <Input
            required
            placeholder="Họ và tên *"
            value={newUser.fullName}
            onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
          />
          <Input
            required
            type="email"
            placeholder="Email đăng nhập *"
            value={newUser.email}
            onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
          />
          <Input
            required
            type="password"
            minLength={8}
            placeholder="Mật khẩu (tối thiểu 8 ký tự) *"
            value={newUser.password}
            onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
          />
          <Select
            value={newUser.roleId}
            onChange={(e) => setNewUser({ ...newUser, roleId: e.target.value })}
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {ROLE_LABELS[r.code] || r.name}
              </option>
            ))}
          </Select>
          <Select
            value={newUser.departmentId}
            onChange={(e) => setNewUser({ ...newUser, departmentId: e.target.value })}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang tạo..." : "Tạo tài khoản"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
