import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readAgentDetails } from "@/lib/quotations/agent-details";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { assertAgentCredit } from "@/lib/booking/service";
import { isExpired, round2, todayInVietnam } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

/**
 * Zero-Re-Entry Pipeline Convert (Resolves BUG-08 Concurrency Race):
 * - Locks quotation row inside ACID transaction via SELECT ... FOR UPDATE
 * - Checks status (APPROVED/SENT), validUntil, and existing booking INSIDE the lock
 * - Maps Prisma P2002 unique constraint conflict to HTTP 409 Conflict
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;

    const txResult = await prisma.$transaction(async (tx) => {
      // Lock Quotation row first to serialize concurrent convert requests
      await tx.$executeRaw`SELECT id FROM quotations WHERE id = ${id}::uuid FOR UPDATE`;

      const quotation = await tx.quotation.findUnique({
        where: { id },
        include: {
          booking: true,
          tour: { select: { maxPax: true } },
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            include: { paxTiers: true, items: true },
          },
        },
      });

      if (!quotation || quotation.deletedAt) {
        return { kind: "NOT_FOUND" as const };
      }

      const scopeError = assertSalesRecordScope(auth, quotation.salesStaffId, "Báo giá");
      if (scopeError) {
        return { kind: "FORBIDDEN" as const, response: scopeError };
      }

      if (quotation.booking) {
        return {
          kind: "ALREADY_CONVERTED" as const,
          bookingCode: quotation.booking.code,
        };
      }

      if (!["APPROVED", "SENT"].includes(quotation.status)) {
        return {
          kind: "INVALID_STATUS" as const,
          status: quotation.status,
        };
      }

      if (isExpired(quotation.validUntil)) {
        await tx.quotation.update({
          where: { id: quotation.id },
          data: { status: "EXPIRED" },
        });
        return { kind: "EXPIRED" as const };
      }

      if (!quotation.tourId) {
        return { kind: "MISSING_TOUR" as const };
      }
      if (!quotation.customerId && !quotation.travelAgentId) {
        throw new ApiError(400, "Báo giá cần gắn khách hàng hoặc đại lý trước khi chuyển thành Booking.");
      }
      const today = todayInVietnam();
      if (quotation.departureDate && quotation.departureDate < today) {
        throw new ApiError(409, "Ngày khởi hành trên báo giá đã qua. Vui lòng tạo phiên bản mới.");
      }

      const latestVersion = quotation.versions[0];
      const tier = latestVersion?.paxTiers[0];
      const adultCount = tier?.payingPax ?? 2;
      const focCount = tier?.focPax ?? 0;
      const totalPax = adultCount + focCount;
      const totalOriginal = Number(latestVersion?.totalSellOriginal ?? 0);
      const totalVnd = Number(latestVersion?.totalSellVnd ?? 0);
      const depDate = quotation.departureDate ?? new Date(today.getTime() + 7 * 86400000);
      const retDate = quotation.returnDate ?? new Date(depDate.getTime() + 2 * 86400000);
      const preTourDue = new Date(depDate.getTime() - 2 * 86400000);

      await assertAgentCredit(
        tx,
        quotation.travelAgentId,
        totalVnd,
        Boolean(auth.permissionMap["bookings:approve"])
      );

      const quotedDays = (readAgentDetails(latestVersion?.itinerarySnapshot)?.days ?? []).map(
        (day) => ({ title: "", program: "", titleZh: day.title, programZh: day.program })
      );
      const departure = await tx.departure.create({
        data: {
          code: generateCode("DEP"),
          tourId: quotation.tourId,
          businessLine: quotation.businessLine,
          departureDate: depDate,
          returnDate: retDate,
          maxCapacity: Math.max(totalPax, quotation.tour?.maxPax ?? 40),
          bookedPax: totalPax,
          status: "CONFIRMED",
          operationSheet: {
            // The program quoted to the agent becomes the program of the group.
            create: quotedDays.length > 0 ? { dailyScheduleSnapshot: quotedDays } : {},
          },
        },
      });

      const booking = await tx.booking.create({
        data: {
          code: generateCode("BK"),
          businessLine: quotation.businessLine,
          quotationId: quotation.id,
          tourId: quotation.tourId,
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
              reason: `Chuyển đổi tự động từ báo giá ${quotation.code}`,
            },
          },
        },
      });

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
          status: totalVnd > 0 ? "OPEN" : "PAID",
        },
      });

      const quoteItems = latestVersion?.items ?? [];
      for (const item of quoteItems) {
        await tx.expense.create({
          data: {
            voucherNo: generateCode("DT"),
            departureId: departure.id,
            supplierId: item.supplierId,
            category: item.category,
            expenseStage: "PLANNED",
            currencyCode: item.currencyCode,
            originalAmount: round2(Number(item.totalCostVnd) / Number(item.exchangeRate)),
            exchangeRate: item.exchangeRate,
            vndAmount: item.totalCostVnd,
            incurredDate: depDate,
            notes: `[Dự toán từ ${quotation.code}] ${item.description}`,
          },
        });
      }

      const defaultTasks = [
        {
          phase: "PRE_TOUR" as const,
          title:
            quotation.businessLine === "INBOUND"
              ? "Xác nhận danh sách hộ chiếu, visa, chuyến bay & Rooming List"
              : "Xác nhận danh sách hành khách, bảo hiểm du lịch & điểm đón",
          priority: "HIGH" as const,
          dueDate: preTourDue,
        },
        {
          phase: "PRE_TOUR" as const,
          title:
            quotation.businessLine === "INBOUND"
              ? "Phân công HDV đúng ngôn ngữ thị trường & Phương tiện đủ chỗ"
              : "Phân công Hướng dẫn viên & Phương tiện đủ sức chứa",
          priority: "URGENT" as const,
          dueDate: preTourDue,
        },
        {
          phase: "PRE_TOUR" as const,
          title: "Xác nhận khách sạn, nhà hàng, vé tham quan & kiểm tra thanh toán cọc",
          priority: "HIGH" as const,
          dueDate: preTourDue,
        },
        {
          phase: "POST_TOUR" as const,
          title: "Nhập chi phí thực tế, hoàn ứng HDV & chốt sổ quyết toán tour",
          priority: "MEDIUM" as const,
          dueDate: new Date(retDate.getTime() + 2 * 86400000),
        },
      ];

      await tx.operationTask.createMany({
        data: defaultTasks.map((t) => ({
          departureId: departure.id,
          bookingId: booking.id,
          phase: t.phase,
          title: t.title,
          priority: t.priority,
          dueDate: t.dueDate,
          status: "TODO",
        })),
      });

      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: "CONFIRMED" },
      });

      return {
        kind: "CONVERTED" as const,
        quotationCode: quotation.code,
        booking,
        departure,
        plannedExpensesCount: quoteItems.length,
      };
    });

    if (txResult.kind === "NOT_FOUND") {
      return NextResponse.json({ error: "Không tìm thấy báo giá." }, { status: 404 });
    }
    if (txResult.kind === "FORBIDDEN") {
      return txResult.response;
    }
    if (txResult.kind === "ALREADY_CONVERTED") {
      return NextResponse.json(
        { error: `Báo giá này đã được chuyển thành Booking ${txResult.bookingCode}.` },
        { status: 409 }
      );
    }
    if (txResult.kind === "INVALID_STATUS") {
      return NextResponse.json(
        {
          error: `Chỉ được chuyển sang Booking khi báo giá đã APPROVED hoặc SENT (hiện tại: ${txResult.status}).`,
        },
        { status: 400 }
      );
    }
    if (txResult.kind === "EXPIRED") {
      return NextResponse.json(
        { error: "Báo giá đã hết hạn hiệu lực (validUntil). Vui lòng tạo phiên bản mới." },
        { status: 400 }
      );
    }
    if (txResult.kind === "MISSING_TOUR") {
      return NextResponse.json(
        { error: "Báo giá cần gắn sản phẩm Tour trước khi chuyển thành Booking." },
        { status: 400 }
      );
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: txResult.booking.id,
      action: "CONVERT_FROM_QUOTATION",
      newValues: {
        quotationCode: txResult.quotationCode,
        bookingCode: txResult.booking.code,
        departureCode: txResult.departure.code,
        plannedExpensesCount: txResult.plannedExpensesCount,
      },
    });

    return NextResponse.json(
      {
        booking: txResult.booking,
        departure: txResult.departure,
        plannedExpensesCount: txResult.plannedExpensesCount,
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Xung đột đồng thời: Báo giá đã được chuyển đổi hoặc trùng mã chứng từ." },
        { status: 409 }
      );
    }
    return toErrorResponse(
      "[POST /api/quotations/:id/convert]",
      error,
      "Không thể chuyển báo giá thành Booking."
    );
  }
}
