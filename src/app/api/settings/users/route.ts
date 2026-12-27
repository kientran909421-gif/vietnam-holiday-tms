import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createUserSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(8, "Mật khẩu tối thiểu 8 ký tự"),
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

    const passwordHash = await bcrypt.hash(d.password, 12);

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

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(roleId ? { roleId } : {}),
        ...(typeof isActive === "boolean" ? { isActive } : {}),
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
