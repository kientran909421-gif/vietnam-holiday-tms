# FINANCIAL INTEGRITY REPORT — VIETNAM HOLIDAY TMS

- **Ngày kiểm định:** 2026-12-28
- **Phạm vi:** Chi phí dự toán (`PLANNED`) vs Thực tế (`ACTUAL`), Convert Quotation, Hủy Booking & Hoàn tiền, Thanh toán đa tiền tệ & Concurrency, Financial Overview, và Toàn vẹn Database.

---

## A. CHI PHÍ DỰ TOÁN (`PLANNED`) & CHI PHÍ THỰC TẾ (`ACTUAL`)

| Test ID | Kịch bản kiểm thử | Phân tích thực tế & Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **FIN-A1** | Bảo vệ chi phí `ACTUAL` không bị xóa nhầm | `operations/assignments/route.ts#L103` và `service-orders/route.ts#L78` đều có điều kiện `expenseStage: "PLANNED"`, nên không xóa nhầm chi phí `ACTUAL`. | **PASS (Static)** | — |
| **FIN-A2** | Tạo `ServiceOrder` khi `QuotationItem` đã gắn sẵn `supplierId` | **FAIL:** `service-orders/route.ts#L78-L86` chỉ xóa dự toán nơi `supplierId: null, serviceOrderId: null`. Nếu báo giá đã chọn sẵn NCC (`supplierId != null`), khi Điều hành tạo `ServiceOrder` cho đúng NCC đó, **chi phí dự toán vẫn bị nhân đôi**. | **FAIL** | **HIGH** |
| **FIN-A3** | Hủy `ServiceOrder` (`status = CANCELLED`) | **FAIL:** `PATCH /api/service-orders` (`service-orders/route.ts#L121-L148`) chỉ đổi trạng thái `ServiceOrder` mà **không xóa hoặc vô hiệu hóa `Expense(PLANNED)` gắn với `serviceOrderId`** → tổng chi phí dự kiến vẫn cộng cả dịch vụ đã hủy. | **FAIL** | **HIGH** |
| **FIN-A4** | Tạo nhiều `ServiceOrder` cùng nhóm (VD: 2 khách sạn khác nhau) | Lệnh `deleteMany({ supplierId: null, serviceOrderId: null })` chỉ xóa dự toán chung từ báo giá và không xóa `Expense` của `ServiceOrder` trước (vì đã có `serviceOrderId`). Logic đúng cho trường hợp nhiều NCC cùng nhóm nếu báo giá không gán `supplierId`. | **BLOCKED (Live)** | — |

---

## B. CONVERT QUOTATION → BOOKING

| Test ID | Kịch bản kiểm thử | Phân tích thực tế & Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **FIN-B1** | Chặn Convert `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `EXPIRED` | `quotations/[id]/convert/route.ts#L42-L58`: Đã chặn tất cả trạng thái ngoài `APPROVED`/`SENT` và kiểm tra `validUntil < new Date()`. | **PASS (Static)** | — |
| **FIN-B2** | Hai request Convert đồng thời (Concurrency Race) | **FAIL:** `quotation` được đọc bằng `prisma.quotation.findUnique` **ngoài `$transaction`** mà không có khóa `SELECT ... FOR UPDATE`. Nếu 2 request gửi song song, cả 2 cùng vượt qua kiểm tra `if (quotation.booking)`, cùng tạo `Departure`/`OperationSheet`, sau đó request thứ 2 thất bại ở Unique constraint `bookings.quotation_id` và trả lỗi **500** thay vì **409 Conflict** thân thiện. | **FAIL** | **HIGH** |

---

## C. HỦY BOOKING & HOÀN TIỀN

| Test ID | Kịch bản kiểm thử | Phân tích thực tế & Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **FIN-C1** | Hai request Hủy Booking đồng thời (Race Condition) | **FAIL:** `bookings/[id]/route.ts#L153-L216` đọc `existing` **bên ngoài `$transaction`** và không dùng `SELECT ... FOR UPDATE`. Nếu 2 request `PATCH { status: "CANCELLED" }` đến đồng thời trên cùng 1 Booking đã thanh toán: cả 2 đều thấy `isCancelling === true` → **trừ `Departure.bookedPax` 2 lần** và **tạo 2 bản ghi `Refund` trùng nhau (Double Refund Risk)**! | **FAIL** | **CRITICAL** |
| **FIN-C2** | Chuyển trạng thái trái quy tắc (State Machine Violation) | **FAIL:** `PATCH /api/bookings/[id]` chấp nhận mọi `BookingStatus` hợp lệ của enum mà không kiểm tra ma trận chuyển trạng thái. Ví dụ: có thể chuyển ngược `CANCELLED` → `CONFIRMED` hoặc `REFUNDED` → `OPERATING` mà không cộng lại `bookedPax` và không mở lại `CustomerReceivable`! | **FAIL** | **HIGH** |
| **FIN-C3** | Hủy Booking khi có dịch vụ đã phân công (`ServiceOrder`) | **FAIL:** Hủy Booking không kiểm tra hay cảnh báo/cập nhật các `ServiceOrder` gắn trực tiếp với `bookingId`. | **FAIL** | **MEDIUM** |

---

## D. THANH TOÁN ĐA TIỀN TỆ (`POST /api/finance/payments`)

| Test ID | Kịch bản kiểm thử | Phân tích thực tế & Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **FIN-D1** | `SELECT FOR UPDATE` chống Lost Update & Overpayment | `payments/route.ts#L45-L67`: Đã khóa dòng `SELECT id FROM bookings WHERE id = ... FOR UPDATE` trong ACID `$transaction`, chặn `CANCELLED`/`REFUNDED`, kiểm tra khớp `currencyCode`, chặn thu vượt `totalAmount + 0.01`, và giữ nguyên trạng thái `OPERATING`/`COMPLETED`. | **BLOCKED (Live Concurrency)** | — |
| **FIN-D2** | Thanh toán trùng request (Double-Click / Network Retry) | **FAIL:** Không có cơ chế **`idempotencyKey`** (hoặc unique constraint theo `bookingId + referenceNo`). Nếu kế toán bấm lưu 2 lần liên tiếp cho khoản cọc 30%, cả 2 giao dịch đều vượt qua kiểm tra `newPaid <= totalAmount` và **ghi nhận thanh toán 2 lần (60%)**! | **FAIL** | **HIGH** |
| **FIN-D3** | Phí ngân hàng (`bankFeeOriginal`) không ảnh hưởng quy đổi / đối soát | `payments/route.ts` lưu `bankFeeOriginal` nhưng không tách rõ tiền thực nhận về tài khoản ngân hàng (Net Cash-in = `originalAmount - bankFeeOriginal`) so với công nợ được gạch nợ. | **FAIL** | **LOW** |

---

## E. FINANCIAL OVERVIEW (`GET /api/finance/overview`)

| Test ID | Kịch bản kiểm thử | Phân tích thực tế & Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **FIN-E1** | SQL `aggregate()` cho dữ liệu > 150 bản ghi | `overview/route.ts#L148-L197`: Đã chuyển 6 chỉ số tổng quan sang `prisma.*.aggregate()`, không còn phụ thuộc `take: 150`. | **BLOCKED (Live >150 rows)** | — |
| **FIN-E2** | Lọc theo ngày / tháng / năm | **FAIL:** API chỉ đọc `searchParams.get("businessLine")`, **hoàn toàn không hỗ trợ lọc `from` / `to` / tháng / năm**. | **FAIL** | **HIGH** |
| **FIN-E3** | Booking đã hủy bị tính nhầm vào doanh thu Quyết toán (`settlements`) | **FAIL:** `overview/route.ts#L135` truy vấn `bookings: { where: { deletedAt: null } }` mà **không loại `status: { notIn: ["CANCELLED", "REFUNDED"] }`** → doanh thu & lợi nhuận thực tế của chuyến tour trên tab Quyết toán bị tính cả booking đã hủy! | **FAIL** | **HIGH** |
| **FIN-E4** | Công nợ phải trả (`SupplierPayable`) không lọc theo Domestic/Inbound | **FAIL:** `overview/route.ts#L119-L127` và `#L184-L188` không lọc `supplierPayable` theo `departure: departureScopeWhere` → lọc riêng Nội địa hoặc Inbound vẫn hiện tổng AP toàn công ty. | **FAIL** | **HIGH** |
| **FIN-E5** | Hoàn tiền (`Refund`) chưa được tính vào Dòng tiền thực thu | **FAIL:** `totalCollectedVnd` chỉ cộng `payments` mà chưa trừ các khoản `refunds` có trạng thái `PAID` → dòng tiền thực thu (Net Cash-in) bị cao hơn thực tế khi có hoàn tiền. | **FAIL** | **HIGH** |

---

## F. TOÀN VẸN DATABASE (SCHEMA & CONSTRAINTS)

- **Đã có (Điểm tốt):** Foreign keys rõ ràng, `Decimal(18,2)` cho tiền tệ, `Decimal(18,6)` cho tỷ giá, PostgreSQL `EXCLUDE USING gist` chống trùng lịch HDV & Xe, PostgreSQL Triggers bất biến cho `audit_logs`, `booking_status_history`, chặn xóa booking đã thu tiền và chặn sửa chi phí trên chuyến đã chốt sổ.
- **Thiếu sót toàn vẹn:**
  1. `payments` thiếu cột `idempotency_key` (`UNIQUE`) để chống ghi nhận trùng phiếu thu.
  2. `code-generator.ts` dùng 3 bytes random (24-bit) đã chứng minh sinh **7 mã trùng trong 10,000 mẫu** và không có PostgreSQL `SEQUENCE` hay cơ chế retry.
  3. Thiếu `CHECK (total_amount_original >= 0)` và `CHECK (paid_amount_original >= 0)` ở tầng PostgreSQL.
