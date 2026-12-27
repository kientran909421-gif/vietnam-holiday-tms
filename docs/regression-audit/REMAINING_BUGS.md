# REMAINING BUGS & DEFECT REGISTER — VIETNAM HOLIDAY TMS

Tổng hợp toàn bộ lỗi còn tồn tại được phát hiện trong đợt **Regression Testing & Security Verification** (Commit `1c3a517`), sắp xếp theo mức độ nghiêm trọng.

---

## CRITICAL (3 lỗi — Bắt buộc chặn Go-Live)

### BUG-01 [CRITICAL] — Bypass `DataScope` trên `Departure` chưa gán nhân viên (`assertDepartureOpsScope`)
- **File:** `src/lib/auth/scope-guard.ts#L57-L67`
- **Mô tả:** Khi `departure.opsStaffId` là `null` (mặc định của mọi chuyến khởi hành sinh tự động từ Convert Quotation/Create Booking), `assertDepartureOpsScope` bỏ qua kiểm tra và cho phép bất kỳ `OPS_STAFF` nào chỉnh sửa/phân công.
- **Khắc phục:** Khi `auth.scope === "ASSIGNED"`, bắt buộc `if (!departureOpsStaffId || departureOpsStaffId !== auth.session.employeeId) return 403`.

### BUG-02 [CRITICAL] — Lỗ hổng IDOR & `GUIDE` sửa được mọi `ServiceOrder` toàn công ty
- **File:** `src/app/api/service-orders/route.ts#L121-L148`
- **Mô tả:** `PATCH /api/service-orders` chỉ check `operations:edit` (mà `GUIDE` đang sở hữu) và không kiểm tra `assertDepartureOpsScope` → `GUIDE` và `OPS_STAFF` có thể đổi trạng thái bất kỳ đơn đặt dịch vụ NCC nào.
- **Khắc phục:** Truy vấn `serviceOrder` kèm `departure`, gọi `assertDepartureOpsScope(auth, order.departure.opsStaffId)`, kiểm tra `!order.departure.isLocked`, và tách quyền `GUIDE` không được có `operations:edit` cho điều phối.

### BUG-03 [CRITICAL] — Race Condition khi Hủy Booking đồng thời gây Double Refund & trừ trùng `bookedPax`
- **File:** `src/app/api/bookings/[id]/route.ts#L153-L216`
- **Mô tả:** Đọc `existing` ngoài `$transaction` và không khóa dòng `SELECT ... FOR UPDATE`. Hai request hủy đồng thời đều thấy `status !== "CANCELLED"` → trừ `bookedPax` 2 lần và tạo 2 bản ghi `Refund` trùng lặp.
- **Khắc phục:** Đưa toàn bộ bước đọc + khóa dòng `SELECT id FROM bookings WHERE id = $1::uuid FOR UPDATE` vào bên trong `$transaction`, kèm ma trận kiểm tra chuyển trạng thái hợp lệ (State Machine).

---

## HIGH (10 lỗi — Bắt buộc xử lý trước Pilot)

### BUG-04 [HIGH] — Thiếu `idempotencyKey` trên `POST /api/finance/payments` (Nguy cơ thu tiền 2 lần)
- **File:** `src/app/api/finance/payments/route.ts`
- **Mô tả:** Double-click hoặc retry mạng trên khoản đặt cọc có thể tạo 2 phiếu thu hợp lệ liên tiếp.

### BUG-05 [HIGH] — `GET /api/finance/overview`: Doanh thu Quyết toán cộng cả Booking đã hủy, thiếu lọc ngày, AP không lọc theo mảng, chưa trừ `Refund`
- **File:** `src/app/api/finance/overview/route.ts#L119-L197`
- **Mô tả:** `settlements` không lọc `status: { notIn: ["CANCELLED", "REFUNDED"] }`; `supplierPayable` không lọc theo `businessLine`; thiếu filter `from`/`to`; `totalCollectedVnd` chưa trừ `refunds(PAID)`.

### BUG-06 [HIGH] — Hủy `ServiceOrder` để lại chi phí dự toán ma (`Expense PLANNED`)
- **File:** `src/app/api/service-orders/route.ts#L121-L148`
- **Mô tả:** Chuyển `ServiceOrder` sang `CANCELLED` không xóa/vô hiệu hóa `Expense(PLANNED)` liên kết.

### BUG-07 [HIGH] — Nhân đôi chi phí dự toán khi `QuotationItem` có sẵn `supplierId`
- **File:** `src/app/api/service-orders/route.ts#L78-L86`
- **Mô tả:** Điều kiện `deleteMany` chỉ xóa `supplierId: null`, bỏ sót `Expense(PLANNED)` copy từ `QuotationItem` đã có `supplierId`.

### BUG-08 [HIGH] — Race Condition khi Convert Quotation đồng thời
- **File:** `src/app/api/quotations/[id]/convert/route.ts#L22-L62`
- **Mô tả:** Không khóa dòng `SELECT ... FOR UPDATE` trên `quotations` trong `$transaction`, gây lỗi 500 thay vì 409 khi 2 request convert chạy đồng thời.

### BUG-09 [HIGH] — Global Search (`/api/search`) rò rỉ dữ liệu ngoài `DEPARTMENT`/`ASSIGNED` & thiếu Báo giá/Nhà cung cấp
- **File:** `src/app/api/search/route.ts#L31-L97`
- **Mô tả:** Chỉ lọc `OWN` và `GUIDE`, chưa áp `DEPARTMENT`/`ASSIGNED`, và chưa tìm trên `quotations`, `suppliers`.

### BUG-10 [HIGH] — `/api/reports/analytics` không áp `DataScope` cho truy vấn `expenses`
- **File:** `src/app/api/reports/analytics/route.ts#L50-L55`
- **Mô tả:** `costStructure` trả về chi phí toàn công ty ngay cả khi role chỉ có scope `DEPARTMENT`/`OWN`.

### BUG-11 [HIGH] — `rate-limit.ts` có nguy cơ DoS toàn hệ thống khi `ipAddress === "unknown"`
- **File:** `src/lib/auth/rate-limit.ts#L15-L21`
- **Mô tả:** Truy vấn `OR: [{ ipAddress }, { entityId: email }]` khóa mọi tài khoản nếu IP là `"unknown"`. Chỉ nên tính theo `ipAddress` khi `ipAddress !== "unknown"`.

### BUG-12 [HIGH] — `generateCode()` sinh trùng 7/10,000 mã và không có cơ chế retry / PostgreSQL Sequence
- **File:** `src/lib/code-generator.ts`
- **Mô tả:** Kiểm thử thực tế 10,000 lần sinh ra 9,993 mã duy nhất (7 va chạm). Cần dùng PostgreSQL `SEQUENCE` hoặc tối thiểu 6–8 bytes + retry khi gặp `P2002`.

### BUG-13 [HIGH] — Không có môi trường Test/Staging & không có bộ Unit/Integration Test tự động
- **File:** `package.json`, `.env`
- **Mô tả:** `.env` trỏ trực tiếp Production Supabase; chưa có Jest/Vitest/Playwright cho CI regression.

---

## MEDIUM (5 lỗi)

### BUG-14 [MEDIUM] — `npm run lint` thất bại (exit code 1) do chưa cấu hình ESLint
- **File:** `package.json` (thiếu `eslint.config.*` / `.eslintrc.json`).

### BUG-15 [MEDIUM] — Edge Middleware kéo `@prisma/client` vào Edge Runtime (112 kB + build warning)
- **File:** `src/middleware.ts`, `src/lib/auth/session.ts`
- **Mô tả:** Nên tách hàm `verifySessionToken` sang file `src/lib/auth/jwt.ts` thuần Web Crypto (không import Prisma/Audit).

### BUG-16 [MEDIUM] — Print CSS bị cắt nội dung từ trang 2 khi in từ Modal
- **File:** `src/app/globals.css`, `src/components/ui/modal.tsx`
- **Mô tả:** Modal có `max-h-[90vh] overflow-y-auto` và `fixed inset-0` làm trình duyệt cắt cụt nội dung bảng dài khi in A4 nhiều trang.

### BUG-17 [MEDIUM] — `assertSalesRecordScope` fail-open khi `departmentEmployeeIds` rỗng hoặc `ownerSalesStaffId` null
- **File:** `src/lib/auth/scope-guard.ts#L25-L35`

### BUG-18 [MEDIUM] — `rate-limit.ts` nuốt lỗi PostgreSQL im lặng (không log)
- **File:** `src/lib/auth/rate-limit.ts#L26-L28`

---

## LOW (2 lỗi)

### BUG-19 [LOW] — `sanitizeCsvCell` chưa áp dụng toàn bộ cột chuỗi và chưa chặn tiền tố `\t`, `\r`
- **File:** `src/app/api/reports/analytics/route.ts#L6-L10`

### BUG-20 [LOW] — `bankFeeOriginal` chưa phản ánh vào Net Cash-in trên báo cáo dòng tiền
- **File:** `src/app/api/finance/payments/route.ts`, `src/app/api/finance/overview/route.ts`
