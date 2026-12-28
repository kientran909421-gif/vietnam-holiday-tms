import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";
import { hashPassword, newPasswordSchema } from "@/lib/auth/password";

const createUserSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: newPasswordSchema,
  fullName: z.string().min(2, "Vui lòng nhập họ tên"),
  roleId: z.string().uuid("Vui lòng chọn vai trò"),
  departmentId: z.string().uuid("Vui lòng chọn phòng ban"),
  phone: z.string().optional().nullable(),
  position: z.string().optional().nullable(),
});

const patchUserSchema = z.object({
  userId: z.string().uuid(),
  roleId: z.string().uuid().optional(),
  isActive: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireApiPermission("settings", "view");
  if (auth.error) return auth.error;

  try {
    const [users, roles, departments] = await Promise.all([
      prisma.user.findMany({
        where: {
          email: { not: { startsWith: "deleted_" } },
        },
        select: {
          id: true,
          email: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          role: { select: { id: true, code: true, name: true } },
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              position: true,
              department: { select: { id: true, name: true } },
            },
          },
          guide: { select: { id: true, code: true, fullName: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.role.findMany({ orderBy: { code: "asc" } }),
      prisma.department.findMany({ orderBy: { code: "asc" } }),
    ]);

    return NextResponse.json({ users, roles, departments });
  } catch (error) {
    console.error("[GET /api/settings/users]", error);
    return NextResponse.json({ error: "Không thể tải danh sách tài khoản." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("settings", "create");
  if (auth.error) return auth.error;
  if (auth.session.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Chỉ Super Admin mới được tạo tài khoản người dùng." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu tài khoản không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const email = d.email.trim().toLowerCase();
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) {
      return NextResponse.json({ error: "Email này đã tồn tại trong hệ thống." }, { status: 409 });
    }

    const passwordHash = await hashPassword(d.password);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          roleId: d.roleId,
          isActive: true,
        },
        include: { role: true },
      });

      await tx.employee.create({
        data: {
          userId: user.id,
          departmentId: d.departmentId,
          employeeCode: generateCode("EMP"),
          fullName: d.fullName.trim(),
          phone: d.phone || null,
          position: d.position || user.role.name,
        },
      });

      return user;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "User",
      entityId: created.id,
      action: "CREATE_USER",
      newValues: { email: created.email, role: created.role.code },
    });

    return NextResponse.json({ id: created.id, email: created.email }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/settings/users]", error);
    return NextResponse.json({ error: "Không thể tạo tài khoản mới." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiPermission("settings", "edit");
  if (auth.error) return auth.error;
  if (auth.session.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Chỉ Super Admin mới được thay đổi vai trò hoặc trạng thái tài khoản." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật không hợp lệ." }, { status: 400 });
    }

    const { userId, roleId, isActive } = parsed.data;

    if (userId === auth.session.userId && isActive === false) {
      return NextResponse.json(
        { error: "Không thể tự vô hiệu hóa tài khoản đang đăng nhập." },
        { status: 400 }
      );
    }

    const prev = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!prev) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    // Lockout protection: prevent demoting or deactivating the last active SUPER_ADMIN
    const isDemotingAdmin =
      prev.role.code === "SUPER_ADMIN" && roleId && roleId !== prev.roleId;
    const isDeactivatingAdmin =
      prev.role.code === "SUPER_ADMIN" && isActive === false;
    if (isDemotingAdmin || isDeactivatingAdmin) {
      const otherAdmins = await prisma.user.count({
        where: {
          id: { not: userId },
          isActive: true,
          email: { not: { startsWith: "deleted_" } },
          role: { code: "SUPER_ADMIN" },
        },
      });
      if (otherAdmins === 0) {
        return NextResponse.json(
          { error: "Bảo vệ hệ thống: Không thể hạ quyền hoặc vô hiệu hóa Super Admin duy nhất còn lại." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(roleId ? { roleId } : {}),
        ...(typeof isActive === "boolean" ? { isActive } : {}),
        ...(isActive === false ? { sessionVersion: { increment: 1 } } : {}),
      },
      include: { role: true },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "User",
      entityId: userId,
      action: "UPDATE_USER_SECURITY",
      oldValues: { role: prev.role.code, isActive: prev.isActive },
      newValues: { role: updated.role.code, isActive: updated.isActive },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/settings/users]", error);
    return NextResponse.json({ error: "Không thể cập nhật tài khoản." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiPermission("settings", "delete");
  if (auth.error) return auth.error;
  if (auth.session.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Chỉ Super Admin mới được xóa tài khoản người dùng." },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ error: "Thiếu userId cần xóa." }, { status: 400 });
    }

    if (userId === auth.session.userId) {
      return NextResponse.json(
        { error: "Không thể tự xóa tài khoản Super Admin đang đăng nhập." },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        employee: {
          include: {
            _count: {
              select: {
                bookings: true,
                quotations: true,
                managedDepartures: true,
                assignedCustomers: true,
                assignedAgents: true,
                interactions: true,
                assignedTasks: true,
              },
            },
          },
        },
        _count: {
          select: {
            bookingStatusChanges: true,
            reportedIncidents: true,
            auditLogs: true,
          },
        },
      },
    });

    if (!target) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    if (target.role.code === "SUPER_ADMIN") {
      const otherAdmins = await prisma.user.count({
        where: {
          id: { not: userId },
          isActive: true,
          email: { not: { startsWith: "deleted_" } },
          role: { code: "SUPER_ADMIN" },
        },
      });
      if (otherAdmins === 0) {
        return NextResponse.json(
          { error: "Không thể xóa tài khoản Super Admin duy nhất còn lại." },
          { status: 400 }
        );
      }
    }

    const hasLinkedRecords =
      target._count.bookingStatusChanges > 0 ||
      target._count.reportedIncidents > 0 ||
      target._count.auditLogs > 0 ||
      (target.employee &&
        (target.employee._count.bookings > 0 ||
          target.employee._count.quotations > 0 ||
          target.employee._count.managedDepartures > 0 ||
          target.employee._count.assignedCustomers > 0 ||
          target.employee._count.assignedAgents > 0 ||
          target.employee._count.interactions > 0 ||
          target.employee._count.assignedTasks > 0));

    let deleteMode: "HARD_DELETE" | "SOFT_DELETE" = "HARD_DELETE";

    if (hasLinkedRecords) {
      deleteMode = "SOFT_DELETE";
      const archivedEmail = `deleted_${Date.now()}_${target.email}`;
      await prisma.$transaction(async (tx) => {
        await tx.guide.updateMany({ where: { userId }, data: { userId: null } });
        if (target.employee) {
          await tx.employee.update({
            where: { id: target.employee.id },
            data: { deletedAt: new Date(), status: "INACTIVE" },
          });
        }
        await tx.user.update({
          where: { id: userId },
          data: { isActive: false, email: archivedEmail, sessionVersion: { increment: 1 } },
        });
      });
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.guide.updateMany({ where: { userId }, data: { userId: null } });
        await tx.notification.deleteMany({ where: { userId } });
        if (target.employee) {
          await tx.employee.delete({ where: { id: target.employee.id } });
        }
        await tx.user.delete({ where: { id: userId } });
      });
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "User",
      entityId: userId,
      action: "DELETE_USER",
      oldValues: { email: target.email, role: target.role.code },
      newValues: { mode: deleteMode },
    });

    return NextResponse.json({
      success: true,
      mode: deleteMode,
      message:
        deleteMode === "HARD_DELETE"
          ? `Đã xóa vĩnh viễn tài khoản ${target.email}.`
          : `Đã xóa tài khoản ${target.email} (lưu trữ ẩn để bảo toàn lịch sử booking/kiểm toán).`,
    });
  } catch (error) {
    console.error("[DELETE /api/settings/users]", error);
    return NextResponse.json({ error: "Không thể xóa tài khoản." }, { status: 500 });
  }
}
