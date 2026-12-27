# FINANCIAL INTEGRITY REPORT — VIETNAM HOLIDAY TMS

## 1. Booking Cancellation & State Machine (BUG-03)
- **State Machine (`src/lib/booking/state-machine.ts`):** Đã kiểm chứng Unit Test (4/4 PASS) chặn `CANCELLED → CONFIRMED/OPERATING`, chặn mọi chuyển đổi ra khỏi trạng thái kết thúc `REFUNDED` và `COMPLETED`.
- **Transaction & Row Lock (`src/app/api/bookings/[id]/route.ts`):** Đọc Booking + khóa `SELECT ... FOR UPDATE` trên `bookings` và `departures` trong cùng ACID `$transaction`. Hủy lại Booking đã `CANCELLED` trả về idempotent (`alreadyCancelled: true`), đảm bảo `bookedPax` chỉ giảm 1 lần và không bao giờ tạo 2 `Refund` trùng.

## 2. Payment Idempotency & Bank Fees (BUG-04, BUG-20)
- **Idempotency (`src/lib/finance/idempotency.ts`, `src/app/api/finance/payments/route.ts`):** Hỗ trợ `idempotencyKey` (body hoặc header `Idempotency-Key`) kết hợp SHA-256 `payloadHash` và Unique Index ở PostgreSQL (`003_payment_idempotency_and_sequences.sql`). Gửi lại cùng key + cùng payload → trả về Payment cũ (`idempotentReplay: true`); cùng key + khác payload → trả `409 Conflict`.
- **Bank Fee (`bankFeeVnd`):** Tính `bankFeeVnd = bankFeeOriginal * exchangeRate` riêng biệt, giữ nguyên `originalAmount` gạch nợ `CustomerReceivable`, và trừ vào `netCashInVnd` trên báo cáo dòng tiền (không trừ trùng, không tính thành Refund).

## 3. ServiceOrder & Planned Expenses (BUG-06, BUG-07)
- **Hủy ServiceOrder:** Khi `PATCH /api/service-orders` chuyển sang `CANCELLED`, xóa `Expense` thỏa đồng thời `serviceOrderId = existing.id`, `expenseStage = "PLANNED"`, `paymentStatus = "UNPAID"` trong cùng transaction (tuyệt đối không đụng `ACTUAL` hay chi phí đã thanh toán).
- **Chống trùng dự toán:** Khi tạo `ServiceOrder`, chỉ thay thế dự toán chung từ Báo giá (`serviceOrderId: null`, `notes.startsWith("[Dự toán từ")`, `PLANNED`, `UNPAID`) bất kể `supplierId`, bảo toàn nhiều `ServiceOrder` cùng nhóm.

## 4. Quotation Conversion (BUG-08) & Financial Overview (BUG-05)
- **Convert Quotation:** Đã đưa `SELECT ... FOR UPDATE` trên `quotations` và toàn bộ bước kiểm tra vào `$transaction`, map lỗi `P2002` thành HTTP `409 Conflict`.
- **Financial Overview:** Đã bổ sung filter `from`/`to` (validate `YYYY-MM-DD`), loại bỏ `CANCELLED`/`REFUNDED` khỏi doanh thu `settlements`, áp `businessLine` + `DataScope` cho `SupplierPayable`, và tách rõ `totalCollectedVnd`, `totalBankFeeVnd`, `totalRefundedVnd`, `netCashInVnd` bằng SQL `aggregate()`.

> [!WARNING]
> Các kịch bản **Concurrency thực tế trên DB** (2 request hủy Booking song song, 2 request thanh toán cùng `idempotencyKey`, 2 request Convert Quotation đồng thời) đã được hiện thực hóa đầy đủ trong mã nguồn nhưng **chưa thể chạy trực tiếp** do chưa có Staging/Test PostgreSQL tách khỏi Production.
