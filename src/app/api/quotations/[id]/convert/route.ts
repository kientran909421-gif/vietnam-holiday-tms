import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

/**
 * Zero-Re-Entry Pipeline Convert (Rule #16, #17, #19):
 * Quotation -> ACID Transaction creating:
 * 1. Departure + OperationSheet
 * 2. Booking + BookingStatusHistory
 * 3. CustomerReceivable (AR)
 * 4. Planned Expenses copied automatically from QuotationItems
 * 5. Pre-Tour / In-Tour / Post-Tour OperationTask checklist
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
          include: { paxTiers: true, items: true },
        },
      },
    });

    if (!quotation || quotation.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy báo giá." }, { status: 404 });
    }

    // P0-1: Enforce Row-Level DataScope
    const scopeError = assertSalesRecordScope(auth, quotation.salesStaffId, "Báo giá");
    if (scopeError) return scopeError;

    // P0-4: Block converting DRAFT / REJECTED / EXPIRED quotations
    if (!["APPROVED", "SENT"].includes(quotation.status)) {
      return NextResponse.json(
        {
          error: `Chỉ được chuyển sang Booking khi báo giá đã được duyệt (APPROVED) hoặc đã gửi khách (SENT). Trạng thái hiện tại: ${quotation.status}.`,
        },
        { status: 400 }
      );
    }
    if (quotation.validUntil && quotation.validUntil < new Date()) {
      await prisma.quotation.update({
        where: { id: quotation.id },
        data: { status: "EXPIRED" },
      });
      return NextResponse.json(
        { error: "Báo giá đã hết hạn hiệu lực (validUntil). Vui lòng tạo phiên bản mới trước khi chốt Booking." },
        { status: 400 }
      );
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
    const preTourDue = new Date(depDate.getTime() - 2 * 86400000);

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
              generalNotes: `Khởi tạo tự động từ Báo giá ${quotation.code} (${quotation.businessLine})`,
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
              reason: `Chuyển đổi tự động từ báo giá ${quotation.code}`,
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

      // 4. Zero-Re-Entry: Copy QuotationItems -> Planned Expenses for Ops & Finance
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
            originalAmount: Number(item.totalCostVnd) / Number(item.exchangeRate || 1),
            exchangeRate: item.exchangeRate,
            vndAmount: item.totalCostVnd,
            incurredDate: depDate,
            notes: `[Dự toán từ ${quotation.code}] ${item.description}`,
          },
        });
      }

      // 5. Auto-generate Operations Checklist Tasks (Domestic & Inbound aware)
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

      // 6. Mark Quotation CONFIRMED
      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: "CONFIRMED" },
      });

      return { booking, departure, plannedExpensesCount: quoteItems.length };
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
        plannedExpensesCount: result.plannedExpensesCount,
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
