import { NextResponse } from "next/server";
import { z } from "zod";
import { DocumentCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

const createDocSchema = z.object({
  title: z.string().min(2),
  category: z.nativeEnum(DocumentCategory).default("OTHER"),
  entityType: z.string().min(2),
  entityId: z.string().min(2),
  fileUrl: z.string().url("URL tệp không hợp lệ"),
  fileName: z.string().min(1),
  mimeType: z.string().default("application/pdf"),
  fileSizeBytes: z.coerce.number().int().min(0).default(0),
});

export async function GET() {
  const auth = await requireApiPermission("documents", "view");
  if (auth.error) return auth.error;

  try {
    const documents = await prisma.document.findMany({
      where: {
        deletedAt: null,
        ...(auth.session.role !== "SUPER_ADMIN"
          ? { visibilityRoles: { has: auth.session.role } }
          : {}),
      },
      include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ documents });
  } catch (error) {
    console.error("[GET /api/documents]", error);
    return NextResponse.json({ error: "Không thể tải danh sách tài liệu." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("documents", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createDocSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu tài liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const doc = await prisma.document.create({
      data: {
        title: d.title,
        category: d.category,
        entityType: d.entityType,
        entityId: d.entityId,
        visibilityRoles: ["SUPER_ADMIN", "DIRECTOR", "SALES_MGR", "OPS_MGR", "ACCOUNTANT"],
        versions: {
          create: {
            versionNumber: 1,
            fileUrl: d.fileUrl,
            fileName: d.fileName,
            mimeType: d.mimeType,
            fileSizeBytes: d.fileSizeBytes,
          },
        },
      },
      include: { versions: true },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Document",
      entityId: doc.id,
      action: "UPLOAD",
      newValues: { title: doc.title, category: doc.category },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/documents]", error);
    return NextResponse.json({ error: "Không thể lưu tài liệu." }, { status: 500 });
  }
}
