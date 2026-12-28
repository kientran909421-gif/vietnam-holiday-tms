import { NextResponse } from "next/server";
import { z } from "zod";
import { TaskPhase, TaskPriority, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { employeeScope } from "@/lib/auth/scope-where";
import { dateOnlySchema, toDate } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const createTaskSchema = z.object({
  title: z.string().min(2),
  description: z.string().optional().nullable(),
  departureId: z.string().uuid().optional().nullable(),
  bookingId: z.string().uuid().optional().nullable(),
  assignedToId: z.string().uuid().optional().nullable(),
  phase: z.nativeEnum(TaskPhase).default("PRE_TOUR"),
  priority: z.nativeEnum(TaskPriority).default("MEDIUM"),
  dueDate: dateOnlySchema.optional().nullable().or(z.literal("")),
});

const patchTaskSchema = z.object({
  id: z.string().uuid(),
  status: z.nativeEnum(TaskStatus),
});

export async function GET() {
  const auth = await requireApiPermission("hr", "view");
  if (auth.error) return auth.error;

  try {
    const taskWhere =
      auth.scope === "ALL"
        ? {}
        : auth.scope === "OWN"
        ? auth.session.employeeId
          ? { assignedToId: auth.session.employeeId }
          : { id: "00000000-0000-0000-0000-000000000000" }
        : auth.scope === "DEPARTMENT"
        ? auth.departmentEmployeeIds.length > 0
          ? { assignedToId: { in: auth.departmentEmployeeIds } }
          : { id: "00000000-0000-0000-0000-000000000000" }
        : { id: "00000000-0000-0000-0000-000000000000" };

    const [employees, tasks] = await Promise.all([
      prisma.employee.findMany({
        where: { AND: [{ deletedAt: null }, employeeScope(auth)] },
        include: {
          department: true,
          user: { select: { email: true, role: { select: { code: true, name: true } } } },
        },
        orderBy: { employeeCode: "asc" },
      }),
      prisma.operationTask.findMany({
        where: taskWhere,
        include: {
          assignedTo: { select: { id: true, fullName: true } },
          departure: { select: { id: true, code: true } },
          booking: { select: { id: true, code: true } },
        },
        orderBy: [{ status: "asc" }, { dueDate: "asc" }],
        take: 150,
      }),
    ]);

    return NextResponse.json({ employees, tasks, permissions: auth.permissionMap });
  } catch (error) {
    console.error("[GET /api/tasks]", error);
    return NextResponse.json({ error: "Không thể tải danh sách nhân sự & công việc." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("hr", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu công việc không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const assigneeId = d.assignedToId || auth.session.employeeId || null;
    if (assigneeId) {
      const assignee = await prisma.employee.findFirst({
        where: { AND: [{ id: assigneeId, deletedAt: null }, employeeScope(auth)] },
      });
      if (!assignee) {
        return NextResponse.json(
          { error: "Chỉ giao được việc cho nhân viên trong phạm vi quản lý của bạn." },
          { status: 403 }
        );
      }
    }
    const task = await prisma.operationTask.create({
      data: {
        title: d.title.trim(),
        description: d.description || null,
        departureId: d.departureId || null,
        bookingId: d.bookingId || null,
        assignedToId: assigneeId,
        phase: d.phase,
        priority: d.priority,
        dueDate: d.dueDate ? toDate(d.dueDate) : null,
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "OperationTask",
      entityId: task.id,
      action: "CREATE",
      newValues: { title: task.title, phase: task.phase },
    });

    if (assigneeId && assigneeId !== auth.session.employeeId) {
      await notify({
        employeeIds: [assigneeId],
        type: "TASK_ASSIGNED",
        title: "Bạn được giao công việc mới",
        message: task.title,
        severity: task.priority === "URGENT" ? "WARNING" : "INFO",
        entityType: "OperationTask",
        entityId: task.id,
      });
    }

    return NextResponse.json({ task }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/tasks]", error);
    return NextResponse.json({ error: "Không thể tạo công việc." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiPermission("hr", "edit");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = patchTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const existing = await prisma.operationTask.findUnique({
      where: { id: parsed.data.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy công việc." }, { status: 404 });
    }

    if (auth.scope === "OWN") {
      if (!auth.session.employeeId || existing.assignedToId !== auth.session.employeeId) {
        return NextResponse.json(
          { error: "Từ chối truy cập (403): Bạn chỉ được cập nhật công việc được giao cho mình." },
          { status: 403 }
        );
      }
    } else if (auth.scope === "DEPARTMENT") {
      if (
        auth.departmentEmployeeIds.length === 0 ||
        !existing.assignedToId ||
        !auth.departmentEmployeeIds.includes(existing.assignedToId)
      ) {
        return NextResponse.json(
          { error: "Từ chối truy cập (403): Công việc này không thuộc phòng ban của bạn." },
          { status: 403 }
        );
      }
    } else if (auth.scope !== "ALL") {
      return NextResponse.json(
        { error: "Từ chối truy cập (403): Không đủ phạm vi quyền cập nhật công việc." },
        { status: 403 }
      );
    }

    const updated = await prisma.operationTask.update({
      where: { id: parsed.data.id },
      data: {
        status: parsed.data.status,
        completedAt: parsed.data.status === "DONE" ? new Date() : null,
      },
    });

    return NextResponse.json({ task: updated });
  } catch (error) {
    console.error("[PATCH /api/tasks]", error);
    return NextResponse.json({ error: "Không thể cập nhật trạng thái công việc." }, { status: 500 });
  }
}
