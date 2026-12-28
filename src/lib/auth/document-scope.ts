import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  bookingScope,
  customerScope,
  departureScope,
  quotationScope,
  type ScopeContext,
} from "./scope-where";

/** Ids of the records of each kind that this user may see. */
const FINDERS: Record<string, (ctx: ScopeContext, id?: string) => Promise<Array<{ id: string }>>> = {
  Booking: (ctx, id) =>
    prisma.booking.findMany({
      where: { AND: [{ deletedAt: null, id }, bookingScope(ctx)] },
      select: { id: true },
    }),
  Departure: (ctx, id) =>
    prisma.departure.findMany({
      where: { AND: [{ deletedAt: null, id }, departureScope(ctx)] },
      select: { id: true },
    }),
  Quotation: (ctx, id) =>
    prisma.quotation.findMany({
      where: { AND: [{ deletedAt: null, id }, quotationScope(ctx)] },
      select: { id: true },
    }),
  Customer: (ctx, id) =>
    prisma.customer.findMany({
      where: { AND: [{ deletedAt: null, id }, customerScope(ctx)] },
      select: { id: true },
    }),
};

export async function canAccessEntity(ctx: ScopeContext, type: string, id: string) {
  const find = FINDERS[type];
  return find ? (await find(ctx, id)).length > 0 : false;
}

/** Documents follow the record they are attached to. */
export async function documentScope(ctx: ScopeContext): Promise<Prisma.DocumentWhereInput> {
  if (ctx.scope === "ALL") return {};
  const parts = await Promise.all(
    Object.entries(FINDERS).map(async ([entityType, find]) => ({
      entityType,
      entityId: { in: (await find(ctx)).map((r) => r.id) },
    }))
  );
  return { OR: parts };
}
