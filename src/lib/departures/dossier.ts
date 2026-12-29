import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api-error";
import type { AuthorizedApiContext } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { bookingScope, canSeeSupplierCosts, NO_ID, withoutCosts } from "@/lib/auth/scope-where";
import { BUDGET_PREFIX } from "@/lib/operations/budget";
import { MEAL_TYPES } from "@/lib/form-options";
import { GUIDE_PRIVATE } from "@/lib/record-schemas";
import { EMPTY_COMPANY } from "./company";
import { buildSchedule } from "./schedule";
import { buildSettlement, type SettlementInput } from "./settlement";

const ACTIVE = { status: { notIn: ["CANCELLED", "REPLACED"] as ("CANCELLED" | "REPLACED")[] } };

/** The settlement figures of one departure, also used before its books are closed. */
export async function loadSettlement(
  db: Pick<typeof prisma, "departure">,
  id: string
): Promise<SettlementInput> {
  const d = await db.departure.findUniqueOrThrow({
    where: { id },
    select: {
      partnerSharePercent: true,
      bookings: {
        where: { deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] } },
        select: { totalAmountVnd: true },
      },
      serviceOrders: { include: { supplier: { select: { name: true } } } },
      vehicleAssignments: { select: { id: true, vehicle: { select: { plateNumber: true } } } },
      expenses: {
        include: { supplier: { select: { name: true } }, guide: { select: { fullName: true } } },
        orderBy: [{ incurredDate: "asc" }, { createdAt: "asc" }],
      },
      incomes: true,
      tourAdvances: true,
    },
  });
  const plates = new Map(d.vehicleAssignments.map((a) => [a.id, a.vehicle.plateNumber]));
  return {
    tourRevenueVnd: d.bookings.reduce((s, b) => s + Number(b.totalAmountVnd), 0),
    partnerSharePercent: Number(d.partnerSharePercent),
    orders: d.serviceOrders.map((o) => ({
      id: o.id,
      name: [
        o.serviceName ? `${o.supplier.name}: ${o.serviceName}` : o.supplier.name,
        // The same restaurant can serve the group more than once.
        o.mealType &&
          `(${MEAL_TYPES[o.mealType].toLowerCase()} ${o.serviceDateFrom.toISOString().slice(8, 10)}/${o.serviceDateFrom.toISOString().slice(5, 7)})`,
      ]
        .filter(Boolean)
        .join(" "),
      quantity: Number(o.quantity),
      nights: o.nights,
      unitCostVnd: Number(o.unitCostOriginal) * Number(o.exchangeRate),
      payer: o.payer,
    })),
    expenses: d.expenses.map((e) => {
      const plate = e.assignmentId ? plates.get(e.assignmentId) : undefined;
      return {
        id: e.id,
        category: e.category,
        expenseStage: e.expenseStage === "ACTUAL" ? "ACTUAL" : "PLANNED",
        vndAmount: Number(e.vndAmount),
        originalAmount: Number(e.originalAmount),
        currencyCode: e.currencyCode,
        paidByGuide: e.paidByGuide,
        serviceOrderId: e.serviceOrderId,
        assignmentId: e.assignmentId,
        plannedExpenseId: e.plannedExpenseId,
        isBudget: Boolean(e.notes?.startsWith(BUDGET_PREFIX)),
        description: plate
          ? `Xe ${plate}`
          : e.assignmentId && e.guide
            ? `Công tác phí HDV ${e.guide.fullName}`
            : [e.supplier?.name, e.notes].filter(Boolean).join(": ") || e.voucherNo,
      };
    }),
    incomes: d.incomes.map((i) => ({
      vndAmount: Number(i.vndAmount),
      collectedByGuide: i.collectedByGuide,
    })),
    advances: d.tourAdvances.map((a) => ({ issuedAmountVnd: Number(a.issuedAmountVnd) })),
  };
}

/** All data of one group. The caller has checked that the user may open the departure. */
export async function loadDossier(auth: AuthorizedApiContext, id: string) {
  const role = auth.session.role;
  const isGuide = role === "GUIDE";
  const showCosts = canSeeSupplierCosts(auth);
  const showProfit = canViewCostAndProfit(role);
  /** Needed to write the contract; a guide sees their own. */
  const seesGuidePrivate =
    Boolean(auth.permissionMap["guides:edit"]) || role === "ACCOUNTANT" || role === "DIRECTOR";
  const ownGuide = auth.session.guideId ?? NO_ID;

  const [d, company, rates] = await Promise.all([
    prisma.departure.findUnique({
      where: { id },
      include: {
        tour: {
          select: {
            code: true,
            name: true,
            destinations: true,
            inclusions: true,
            exclusions: true,
            versions: {
              where: { isActive: true },
              orderBy: { versionNumber: "desc" },
              take: 1,
              select: { itineraryDays: { orderBy: { dayNumber: "asc" } } },
            },
          },
        },
        tourVersion: { select: { itineraryDays: { orderBy: { dayNumber: "asc" } } } },
        opsStaff: { select: { id: true, fullName: true, phone: true } },
        operationSheet: true,
        flightDetails: { orderBy: { flightDatetime: "asc" } },
        guideAssignments: {
          where: ACTIVE,
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          include: { guide: { omit: seesGuidePrivate || isGuide ? undefined : GUIDE_PRIVATE } },
        },
        vehicleAssignments: { where: ACTIVE, include: { vehicle: true, driver: true } },
        serviceOrders: {
          where: { status: { not: "CANCELLED" } },
          orderBy: [{ serviceDateFrom: "asc" }, { mealType: "asc" }, { createdAt: "asc" }],
          include: {
            supplier: {
              select: { id: true, name: true, supplierType: true, address: true, phone: true },
            },
          },
        },
        bookings: {
          where: {
            AND: [
              { deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] } },
              bookingScope(auth),
            ],
          },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            code: true,
            status: true,
            adultCount: true,
            childCount: true,
            infantCount: true,
            focCount: true,
            totalPax: true,
            currencyCode: true,
            exchangeRate: true,
            totalAmountOriginal: true,
            totalAmountVnd: true,
            specialRequests: true,
            customer: { select: { fullName: true, phone: true } },
            travelAgent: {
              select: {
                companyName: true,
                contacts: { where: { isPrimary: true }, take: 1 },
              },
            },
            passengers: { include: { passenger: true }, orderBy: { passenger: { createdAt: "asc" } } },
          },
        },
        incomes: { orderBy: { createdAt: "asc" } },
        supplierInvoices: { orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }] },
        tourAdvances: {
          orderBy: { issuedAt: "asc" },
          include: { guide: { select: { fullName: true } } },
        },
      },
    }),
    prisma.companyProfile.findUnique({ where: { id: 1 } }),
    prisma.exchangeRate.findMany({
      distinct: ["fromCurrency"],
      orderBy: [{ fromCurrency: "asc" }, { effectiveFrom: "desc" }],
    }),
  ]);
  if (!d) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");

  const {
    incomes,
    supplierInvoices,
    tourAdvances,
    tourVersion,
    operationSheet,
    partnerSharePercent,
    ...departure
  } = d;
  const { versions, ...tour } = departure.tour;
  const dayCount =
    Math.round((d.returnDate.getTime() - d.departureDate.getTime()) / 86_400_000) + 1;
  // Prices of the customer are for sales and accounting, not for the guide.
  const canSeePrices = showProfit || role === "SALES_STAFF";

  const full = buildSettlement(await loadSettlement(prisma, id));
  const guideAssignments = departure.guideAssignments.map((a) =>
    isGuide && a.guideId !== ownGuide
      ? { ...a, guide: { ...a.guide, idCardNumber: null, dateOfBirth: null } }
      : a
  );
  const visible = {
    ...departure,
    tour,
    guideAssignments,
    bookings: departure.bookings.map((b) => ({
      ...b,
      totalAmountOriginal: canSeePrices ? b.totalAmountOriginal : undefined,
      totalAmountVnd: canSeePrices ? b.totalAmountVnd : undefined,
    })),
    // A guide needs the price of what they pay themselves, and of nothing else.
    serviceOrders: departure.serviceOrders.map((o) =>
      showCosts || (isGuide && o.payer === "GUIDE") ? o : withoutCosts(o)
    ),
  };

  return {
    departure: showCosts
      ? visible
      : {
          ...withoutCosts({ ...visible, serviceOrders: [] }),
          serviceOrders: visible.serviceOrders,
        },
    dayCount,
    schedule: buildSchedule(
      dayCount,
      operationSheet?.dailyScheduleSnapshot,
      tourVersion?.itineraryDays ?? versions[0]?.itineraryDays ?? []
    ),
    generalNotes: operationSheet?.generalNotes ?? company?.guideNotes ?? "",
    company: company ?? EMPTY_COMPANY,
    exchangeRates: rates,
    settlement: showProfit
      ? full
      : showCosts
        ? {
            ...full,
            tourRevenueVnd: null,
            revenueVnd: null,
            grossProfitVnd: null,
            partnerSharePercent: null,
            partnerShareVnd: null,
            netProfitVnd: null,
          }
        : null,
    /** What the guide received, spent and still owes or is owed. */
    guideBalance: showCosts || isGuide ? full.guide : null,
    guideLines: isGuide
      ? full.sections.flatMap((s) => s.lines).filter((l) => l.paidByGuide)
      : null,
    partnerSharePercent: showProfit ? Number(partnerSharePercent) : null,
    incomes: showCosts ? incomes : incomes.filter((i) => isGuide && i.collectedByGuide),
    invoices: showCosts ? supplierInvoices : [],
    advances: showCosts
      ? tourAdvances
      : tourAdvances.filter((a) => isGuide && a.guideId === ownGuide),
    actions: {
      edit: Boolean(auth.permissionMap["operations:edit"]) && !d.isLocked,
      order: Boolean(auth.permissionMap["operations:create"]) && !d.isLocked,
      money: Boolean(auth.permissionMap["finance:create"]) && !d.isLocked,
      removeMoney: Boolean(auth.permissionMap["finance:edit"]) && !d.isLocked,
      cashier:
        ["SUPER_ADMIN", "ACCOUNTANT"].includes(role) &&
        Boolean(auth.permissionMap["finance:create"]) &&
        !d.isLocked,
    },
    suppliers: auth.permissionMap["operations:create"]
      ? await prisma.supplier.findMany({
          where: { deletedAt: null, isActive: true },
          select: { id: true, name: true, supplierType: true },
          orderBy: { name: "asc" },
        })
      : [],
  };
}

export type Dossier = Awaited<ReturnType<typeof loadDossier>>;
