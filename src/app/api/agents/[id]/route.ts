import { NextResponse } from "next/server";
import { z } from "zod";
import { createAgentSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

const patchSchema = patchSchemaOf(createAgentSchema).extend({ isActive: z.boolean().optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("agents", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const { contactName, contactEmail, contactPhone, ...fields } = d;
    const agent = await prisma.$transaction(async (tx) => {
      const existing = await tx.travelAgent.findUnique({
        where: { id },
        include: { contacts: { where: { isPrimary: true }, take: 1 } },
      });
      if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy đại lý.");

      const contact = {
        ...(contactName ? { fullName: contactName } : {}),
        ...(contactEmail !== undefined ? { email: contactEmail || null } : {}),
        ...(contactPhone !== undefined ? { phone: contactPhone || null } : {}),
      };
      const primary = existing.contacts[0];
      if (primary) {
        await tx.agentContact.update({ where: { id: primary.id }, data: contact });
      } else if (contactName) {
        await tx.agentContact.create({
          data: { ...contact, fullName: contactName, travelAgentId: id, isPrimary: true },
        });
      }
      return tx.travelAgent.update({ where: { id }, data: fields });
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "TravelAgent",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ agent });
  } catch (error) {
    return toErrorResponse("[PATCH /api/agents/:id]", error, "Không thể cập nhật đại lý.");
  }
}
