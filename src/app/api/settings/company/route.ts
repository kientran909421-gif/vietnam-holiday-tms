import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { toErrorResponse } from "@/lib/api-error";
import { EMPTY_COMPANY } from "@/lib/departures/company";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const text = z.string().trim().max(500).optional();
const longText = z.string().trim().max(10000).optional();
const schema = z.object({
  legalName: text,
  address: text,
  phone: text,
  taxCode: text,
  licenseNo: text,
  representative: text,
  representativeTitle: text,
  city: text,
  agentContact: text,
  guideNotes: longText,
  agentTerms: longText,
});

export async function GET() {
  const auth = await requireApiPermission("settings", "view");
  if (auth.error) return auth.error;
  try {
    const company = await prisma.companyProfile.findUnique({ where: { id: 1 } });
    return NextResponse.json({
      company: company ?? EMPTY_COMPANY,
      canEdit: Boolean(auth.permissionMap["settings:edit"]),
    });
  } catch (error) {
    return toErrorResponse("[GET /api/settings/company]", error, "Không thể tải thông tin công ty.");
  }
}

/** Company details printed on contracts, tour orders and quotations. */
export async function PATCH(request: Request) {
  const auth = await requireApiPermission("settings", "edit");
  if (auth.error) return auth.error;
  try {
    const d = parseBody(schema, await request.json());
    const company = await prisma.companyProfile.upsert({
      where: { id: 1 },
      create: { id: 1, ...d },
      update: d,
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "CompanyProfile",
      entityId: "1",
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ company });
  } catch (error) {
    return toErrorResponse("[PATCH /api/settings/company]", error, "Không thể lưu thông tin công ty.");
  }
}
