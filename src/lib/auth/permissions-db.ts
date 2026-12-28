import type { DataScope, RoleCode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ActionKey, ModuleKey } from "./rbac";

export interface LiveUserAuthContext {
  userId: string;
  email: string;
  fullName: string;
  role: RoleCode;
  roleId: string;
  isActive: boolean;
  sessionVersion: number;
  employeeId?: string;
  departmentId?: string;
  guideId?: string;
  /** Map of "module:action" -> DataScope from PostgreSQL */
  permissionMap: Record<string, DataScope>;
}

/**
 * Loads live user active status, linked employee/guide, and DB-backed role_permissions.
 * Ensures deactivating a user or changing role/permissions takes effect IMMEDIATELY.
 */
export async function getLiveUserAuth(userId: string): Promise<LiveUserAuthContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      employee: { select: { id: true, fullName: true, departmentId: true } },
      guide: { select: { id: true, fullName: true } },
      role: {
        include: {
          permissions: {
            include: { permission: { select: { code: true } } },
          },
        },
      },
    },
  });

  if (!user) return null;

  const permissionMap: Record<string, DataScope> = {};

  // A role without rows has no access. The static matrix is only used for seeding.
  for (const rp of user.role.permissions) {
    permissionMap[rp.permission.code] = rp.dataScope;
  }

  return {
    userId: user.id,
    email: user.email,
    fullName: user.employee?.fullName ?? user.guide?.fullName ?? user.email,
    role: user.role.code,
    roleId: user.roleId,
    isActive: user.isActive,
    sessionVersion: user.sessionVersion,
    employeeId: user.employee?.id,
    departmentId: user.employee?.departmentId,
    guideId: user.guide?.id,
    permissionMap,
  };
}

export function checkLivePermission(
  ctx: LiveUserAuthContext,
  module: ModuleKey,
  action: ActionKey
): DataScope | null {
  const code = `${module}:${action}`;
  return ctx.permissionMap[code] ?? null;
}

export async function getDepartmentEmployeeIds(departmentId?: string): Promise<string[]> {
  if (!departmentId) return [];
  const emps = await prisma.employee.findMany({
    where: { departmentId, deletedAt: null },
    select: { id: true },
  });
  return emps.map((e) => e.id);
}
