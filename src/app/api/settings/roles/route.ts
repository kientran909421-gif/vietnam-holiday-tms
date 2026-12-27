import { NextResponse } from "next/server";
import { z } from "zod";
import { DataScope } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

const updateRolePermissionSchema = z.object({
  roleId: z.string().uuid(),
  module: z.string().min(2),
  actions: z.array(z.enum(["view", "create", "edit", "delete", "approve", "export"])),
  dataScope: z.nativeEnum(DataScope),
});

export async function GET() {
  const auth = await requireApiPermission("settings", "view");
  if (auth.error) return auth.error;

  try {
    const roles = await prisma.role.findMany({
      include: {
        _count: { select: { users: true } },
        permissions: {
          include: { permission: true },
        },
      },
      orderBy: { code: "asc" },
    });

    return NextResponse.json({ roles });
  } catch (error) {
    console.error("[GET /api/settings/roles]", error);
    return NextResponse.json({ error: "Không thể tải ma trận phân quyền." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const auth = await requireApiPermission("settings", "edit");
  if (auth.error) return auth.error;
  if (auth.session.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Chỉ Super Admin mới được chỉnh sửa ma trận phân quyền." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = updateRolePermissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu phân quyền không hợp lệ." }, { status: 400 });
    }

    const { roleId, module, actions, dataScope } = parsed.data;
    const role = await prisma.role.findUnique({ where: { id: roleId } });
    if (!role) {
      return NextResponse.json({ error: "Không tìm thấy vai trò." }, { status: 404 });
    }

    // Lockout protection: SUPER_ADMIN must retain full settings permissions
    if (role.code === "SUPER_ADMIN" && module === "settings") {
      return NextResponse.json(
        { error: "Bảo vệ hệ thống: Không được gỡ quyền 'settings' của SUPER_ADMIN." },
        { status: 400 }
      );
    }

    const modulePerms = await prisma.permission.findMany({
      where: { module },
    });
    const modulePermIds = modulePerms.map((p) => p.id);
    const permIdByAction = new Map(modulePerms.map((p) => [p.action, p.id]));

    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({
        where: { roleId, permissionId: { in: modulePermIds } },
      });

      const toInsert = actions
        .map((act) => permIdByAction.get(act))
        .filter((id): id is string => Boolean(id))
        .map((permissionId) => ({
          roleId,
          permissionId,
          dataScope,
        }));

      if (toInsert.length > 0) {
        await tx.rolePermission.createMany({ data: toInsert });
      }
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "RolePermission",
      entityId: `${role.code}:${module}`,
      action: "UPDATE_ROLE_PERMISSION",
      newValues: { role: role.code, module, actions, dataScope },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PUT /api/settings/roles]", error);
    return NextResponse.json({ error: "Không thể cập nhật phân quyền." }, { status: 500 });
  }
}
