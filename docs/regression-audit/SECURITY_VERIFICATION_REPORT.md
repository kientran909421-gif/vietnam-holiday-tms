# SECURITY VERIFICATION REPORT — VIETNAM HOLIDAY TMS

- **Ngày kiểm định:** 2026-12-28
- **Phạm vi:** DataScope/IDOR, GUIDE Isolation, Authentication & Session, Serverless Rate Limiting, CSV Export & Edge Middleware Security.
- **Phương pháp:** Kiểm tra mã nguồn tĩnh toàn bộ route handlers + xác minh runtime độc lập. Các bài test tấn công trực tiếp lên API live bị **BLOCKED** do không có DB staging.

---

## A. DATASCOPE & IDOR VERIFICATION

| Test ID | Đối tượng kiểm tra | Kết quả kiểm chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **SEC-A1** | `src/lib/auth/scope-guard.ts` (`assertDepartureOpsScope`) | **FAIL:** Dòng 57–67 viết `if (departureOpsStaffId && auth.session.employeeId && ...)`. Khi `departure.opsStaffId` là `null` (mặc định của mọi Departure tạo từ Convert Quotation hoặc Create Booking), điều kiện sai và hàm trả về `null` (CHO PHÉP). `OPS_STAFF` có thể thao tác trên mọi đoàn chưa gán nhân viên. | **FAIL** | **CRITICAL** |
| **SEC-A2** | `src/lib/auth/scope-guard.ts` (`assertSalesRecordScope`) | **FAIL:** Dòng 26–35 viết `if (auth.departmentEmployeeIds.length > 0 && ownerSalesStaffId && ...)`. Nếu `ownerSalesStaffId` là `null` hoặc phòng ban chưa có nhân viên, hàm trả về `null` (fail-open). | **FAIL** | **MEDIUM** |
| **SEC-A3** | `PATCH /api/service-orders` (`service-orders/route.ts#L121-L148`) | **FAIL:** Hoàn toàn **không gọi** `assertDepartureOpsScope`, thậm chí không truy vấn `departure` trước khi `prisma.serviceOrder.update({ where: { id } })`. Bất kỳ user nào có `operations:edit` (bao gồm `OPS_STAFF` và `GUIDE`) đều có thể sửa trạng thái/mã xác nhận của mọi `ServiceOrder` toàn công ty bằng cách đổi UUID. | **FAIL** | **CRITICAL** |
| **SEC-A4** | `PATCH/DELETE /api/bookings/[id]`, `POST /api/bookings/[id]/passengers`, `POST /api/quotations/[id]/convert` | Đã gọi `assertSalesRecordScope` trên mã nguồn. Tuy nhiên chưa thể thực thi live HTTP IDOR test vì thiếu môi trường staging. | **BLOCKED** | **HIGH** |
| **SEC-A5** | `GET /api/search` (`search/route.ts#L31-L97`) | **FAIL:** Chỉ xử lý `OWN` và `GUIDE`. Vai trò `SALES_MGR` (`DEPARTMENT`) và `OPS_STAFF` (`ASSIGNED`) bị bỏ qua bộ lọc phạm vi → rò rỉ dữ liệu ngoài phạm vi được phép qua thanh Global Search. | **FAIL** | **HIGH** |

---

## B. GUIDE ROLE ISOLATION

| Test ID | Quy tắc kiểm tra | Kết quả kiểm chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **SEC-B1** | `GUIDE` không được phân công HDV/Xe | `operations/assignments/route.ts` đã gọi `assertDepartureOpsScope` chặn `role === "GUIDE"` (403). Chưa test live HTTP. | **BLOCKED** | — |
| **SEC-B2** | `GUIDE` không được đổi trạng thái chuyến tour | `departures/[id]/status/route.ts` đã gọi `assertDepartureOpsScope` chặn `role === "GUIDE"` (403). Chưa test live HTTP. | **BLOCKED** | — |
| **SEC-B3** | `GUIDE` không được sửa đơn đặt dịch vụ NCC | **FAIL:** `PATCH /api/service-orders` chỉ check `operations:edit` (mà `GUIDE` đang có quyền này trong `RBAC_MATRIX` và DB `role_permissions`) và không gọi `assertDepartureOpsScope` → **`GUIDE` sửa được `ServiceOrder` của toàn công ty!** | **FAIL** | **CRITICAL** |
| **SEC-B4** | `GUIDE` không thấy giá bán / tài chính | `operations/departures/route.ts` và `finance/overview/route.ts` đã lọc/strip dữ liệu cho `GUIDE`. Chưa test live HTTP. | **BLOCKED** | — |

---

## C. AUTHENTICATION, SESSION & EDGE MIDDLEWARE

| Test ID | Nội dung | Kết quả kiểm chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **SEC-C1** | `AUTH_SECRET` thiếu hoặc yếu ở Production | `session.ts#L32-L41`: Đã có fail-fast throw Error khi `NODE_ENV === "production"` và `!secret || secret.length < 32`. | **PASS (Static)** | — |
| **SEC-C2** | Edge Middleware bundle & Runtime safety | **FAIL:** Kết quả `next build` cho thấy `src/middleware.ts` import `session.ts` kéo theo `audit.ts` và `@prisma/client` vào Edge Runtime (Middleware phình từ 39.9 kB lên 112 kB kèm cảnh báo `setImmediate not supported in Edge Runtime`). Nên tách `jwt.ts` thuần Edge khỏi `session.ts`. | **FAIL** | **MEDIUM** |
| **SEC-C3** | Tài khoản bị khóa nhưng JWT cũ còn hạn | `requireApiPermission` & `DashboardLayout` truy vấn `getLiveUserAuth` kiểm tra `user.isActive` từ PostgreSQL. Chưa test live revocation vì thiếu DB staging. | **BLOCKED** | — |

---

## D. SERVERLESS RATE LIMITING

| Test ID | Nội dung | Kết quả kiểm chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **SEC-D1** | Hoạt động trên nhiều Vercel Serverless instance | Đã chuyển sang đếm `LOGIN_FAILED` trong PostgreSQL `audit_logs` (`rate-limit.ts#L15-L21`). | **PASS (Static)** | — |
| **SEC-D2** | Chống DoS khi `ipAddress === "unknown"` | **FAIL:** `rate-limit.ts#L19` dùng `OR: [{ ipAddress }, { entityId: email }]`. Nếu request đi qua proxy không có header `x-forwarded-for`, `ip` nhận giá trị `"unknown"` → 8 lần đăng nhập sai từ 1 người sẽ khóa đăng nhập của **toàn bộ nhân viên công ty**! | **FAIL** | **HIGH** |
| **SEC-D3** | Xử lý lỗi PostgreSQL khi kiểm tra rate limit | **FAIL:** `rate-limit.ts#L26-L28` `catch { return { allowed: true } }` — fail-open im lặng không ghi log cảnh báo khi DB lỗi. | **FAIL** | **MEDIUM** |

---

## E. CSV EXPORT & DATA LEAKAGE

| Test ID | Nội dung | Kết quả kiểm chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :---: | :---: |
| **SEC-E1** | Kiểm tra quyền `reports:export` | `reports/analytics/route.ts#L18`: Đã yêu cầu `reports:export` khi `format === "csv"`. Chưa test live HTTP với role `READ_ONLY`. | **BLOCKED** | — |
| **SEC-E2** | Kiểm tra `DataScope` trên toàn bộ dữ liệu báo cáo | **FAIL:** Truy vấn `expenses` (`reports/analytics/route.ts#L50-L55`) không lọc theo `auth.scope` (`OWN`/`DEPARTMENT`), làm rò rỉ cơ cấu chi phí thực tế toàn công ty. | **FAIL** | **HIGH** |
| **SEC-E3** | Chống CSV Formula Injection | `sanitizeCsvCell` (`reports/analytics/route.ts#L6-L10`) đã escape `=`, `+`, `-`, `@` cho cột `tour.name`, nhưng chưa áp dụng cho `b.code` hoặc các cột chuỗi khác nếu mở rộng thêm tên khách/đại lý; cũng chưa xử lý ký tự `\t` và `\r`. | **FAIL** | **LOW** |
