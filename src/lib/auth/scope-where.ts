import type { DataScope, Prisma } from "@prisma/client";
import { canViewCostAndProfit, type ActionKey, type ModuleKey } from "./rbac";
import { getDepartmentEmployeeIds } from "./permissions-db";
import type { AuthorizedApiContext } from "./session";

/** Matches no row: every filter below falls back to it, so missing data never opens a list. */
export const NO_ID = "00000000-0000-0000-0000-000000000000";

export type ScopeContext = Pick<
  AuthorizedApiContext,
  "scope" | "session" | "departmentEmployeeIds"
>;

const own = (ctx: ScopeContext) => ctx.session.employeeId ?? NO_ID;
const guide = (ctx: ScopeContext) => ctx.session.guideId ?? NO_ID;

/** Scope of another permission of the same user, or null when they do not have it. */
export async function scopeFor(
  auth: AuthorizedApiContext,
  module: ModuleKey,
  action: ActionKey = "view"
): Promise<ScopeContext | null> {
  const scope: DataScope | undefined = auth.permissionMap[`${module}:${action}`];
  if (!scope) return null;
  return {
    scope,
    session: auth.session,
    departmentEmployeeIds:
      scope === "DEPARTMENT" ? await getDepartmentEmployeeIds(auth.session.departmentId) : [],
  };
}

export function bookingScope(ctx: ScopeContext): Prisma.BookingWhereInput {
  switch (ctx.scope) {
    case "ALL":
      return {};
    case "OWN":
      return { salesStaffId: own(ctx) };
    case "DEPARTMENT":
      return {
        OR: [
          { salesStaffId: { in: ctx.departmentEmployeeIds } },
          { departure: { opsStaffId: { in: ctx.departmentEmployeeIds } } },
        ],
      };
    case "ASSIGNED":
      return { departure: departureScope(ctx) };
    default:
      return { id: NO_ID };
  }
}

export function departureScope(ctx: ScopeContext): Prisma.DepartureWhereInput {
  if (ctx.session.role === "GUIDE") {
    return {
      guideAssignments: {
        some: { guideId: guide(ctx), status: { notIn: ["CANCELLED", "REPLACED"] } },
      },
    };
  }
  switch (ctx.scope) {
    case "ALL":
      return {};
    case "OWN":
      return { bookings: { some: { salesStaffId: own(ctx), deletedAt: null } } };
    case "DEPARTMENT":
      return {
        OR: [
          { opsStaffId: { in: ctx.departmentEmployeeIds } },
          { bookings: { some: { salesStaffId: { in: ctx.departmentEmployeeIds }, deletedAt: null } } },
        ],
      };
    case "ASSIGNED":
      return { opsStaffId: own(ctx) };
    default:
      return { id: NO_ID };
  }
}

export function quotationScope(ctx: ScopeContext): Prisma.QuotationWhereInput {
  if (ctx.scope === "ALL") return {};
  if (ctx.scope === "DEPARTMENT") return { salesStaffId: { in: ctx.departmentEmployeeIds } };
  return { salesStaffId: own(ctx) };
}

export function customerScope(ctx: ScopeContext): Prisma.CustomerWhereInput {
  switch (ctx.scope) {
    case "ALL":
      return {};
    case "OWN":
      return { assignedSalesId: own(ctx) };
    case "DEPARTMENT":
      return { assignedSalesId: { in: ctx.departmentEmployeeIds } };
    case "ASSIGNED":
      return { bookings: { some: { departure: { opsStaffId: own(ctx) } } } };
    default:
      return { id: NO_ID };
  }
}

export function employeeScope(ctx: ScopeContext): Prisma.EmployeeWhereInput {
  if (ctx.scope === "ALL") return {};
  if (ctx.scope === "DEPARTMENT") return { id: { in: ctx.departmentEmployeeIds } };
  return { id: own(ctx) };
}

export function guideScope(ctx: ScopeContext): Prisma.GuideWhereInput {
  return ctx.scope === "ALL" ? {} : { id: guide(ctx) };
}

const COST_KEYS = new Set([
  "partnerSharePercent",
  "plannedCostVnd",
  "unitCostOriginal",
  "dailyRateVnd",
  "totalFeeVnd",
  "defaultDailyRateVnd",
  "defaultDailyCostVnd",
  "totalCostVnd",
  "estimatedProfitVnd",
  "targetProfitPercent",
]);

/** Operations staff order services, so they need prices; sales staff and viewers do not. */
export function canSeeSupplierCosts(auth: Pick<AuthorizedApiContext, "session">): boolean {
  return canViewCostAndProfit(auth.session.role) || auth.session.role === "OPS_STAFF";
}

/** Copy of a response body without purchase prices and margins. */
export function withoutCosts<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (key, v) => (COST_KEYS.has(key) ? undefined : v))
  ) as T;
}
