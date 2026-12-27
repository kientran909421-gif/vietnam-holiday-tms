import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

/**
 * Rule #16 & #17: Convert a confirmed Quotation into Booking + Departure + OperationSheet + AR
 * inside a single ACID database transaction.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const quotation = await prisma.quotation.findUnique({
      where: { id },
      include: {
        booking: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          include: { paxTiers: true },
        },
      },
    });

    if (!quotation || quotation.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy báo giá." }, { status: 404 });
    }
    if (quotation.booking) {
      return NextResponse.json(
        { error: `Báo giá này đã được chuyển thành Booking ${quotation.booking.code}.` },
        { status: 409 }
      );
    }
    if (!quotation.tourId) {
      return NextResponse.json(
        { error: "Báo giá cần được gắn với một sản phẩm Tour trước khi chuyển thành Booking." },
        { status: 400 }
      );
    }

    const latestVersion = quotation.versions[0];
    const tier = latestVersion?.paxTiers[0];
    const adultCount = tier?.payingPax ?? 2;
    const focCount = tier?.focPax ?? 0;
    const totalPax = adultCount + focCount;
    const totalOriginal = Number(latestVersion?.totalSellOriginal ?? 0);
    const totalVnd = Number(latestVersion?.totalSellVnd ?? 0);
    const depDate = quotation.departureDate ?? new Date(Date.now() + 7 * 86400000);
    const retDate = quotation.returnDate ?? new Date(depDate.getTime() + 2 * 86400000);

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create Departure & Operation Sheet automatically
      const departure = await tx.departure.create({
        data: {
          code: generateCode("DEP"),
          tourId: quotation.tourId!,
          businessLine: quotation.businessLine,
          departureDate: depDate,
          returnDate: retDate,
          maxCapacity: Math.max(totalPax, 40),
          bookedPax: totalPax,
          status: "CONFIRMED",
          operationSheet: {
            create: {
              generalNotes: `Khởi tạo tự động từ Báo giá ${quotation.code}`,
            },
          },
        },
      });

      // 2. Create Booking
      const booking = await tx.booking.create({
        data: {
          code: generateCode("BK"),
          businessLine: quotation.businessLine,
          quotationId: quotation.id,
          tourId: quotation.tourId!,
          departureId: departure.id,
          customerId: quotation.customerId,
          travelAgentId: quotation.travelAgentId,
          departureDate: depDate,
          returnDate: retDate,
          adultCount,
          focCount,
          totalPax,
          currencyCode: quotation.currencyCode,
          exchangeRate: quotation.exchangeRate,
          exchangeRateAt: quotation.exchangeRateAt,
          totalAmountOriginal: totalOriginal,
          totalAmountVnd: totalVnd,
          depositRequiredOriginal: Number((totalOriginal * 0.3).toFixed(2)),
          paidAmountOriginal: 0,
          balanceDueOriginal: totalOriginal,
          salesStaffId: quotation.salesStaffId,
          status: "CONFIRMED",
          statusHistory: {
            create: {
              fromStatus: "QUOTATION_SENT",
              toStatus: "CONFIRMED",
              changedById: auth.session.userId,
              reason: `Chuyển đổi từ báo giá ${quotation.code}`,
            },
          },
        },
      });

      // 3. Create Customer Receivable (AR)
      await tx.customerReceivable.create({
        data: {
          bookingId: booking.id,
          customerId: quotation.customerId,
          travelAgentId: quotation.travelAgentId,
          currencyCode: quotation.currencyCode,
          totalDueOriginal: totalOriginal,
          paidOriginal: 0,
          outstandingOriginal: totalOriginal,
          outstandingVnd: totalVnd,
          dueDate: depDate,
          status: "OPEN",
        },
      });

      // 4. Mark Quotation CONFIRMED
      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: "CONFIRMED" },
      });

      return { booking, departure };
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: result.booking.id,
      action: "CONVERT_FROM_QUOTATION",
      newValues: {
        quotationCode: quotation.code,
        bookingCode: result.booking.code,
        departureCode: result.departure.code,
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[POST /api/quotations/:id/convert]", error);
    return NextResponse.json(
      { error: "Không thể chuyển báo giá thành Booking." },
      { status: 500 }
    );
  }
}
