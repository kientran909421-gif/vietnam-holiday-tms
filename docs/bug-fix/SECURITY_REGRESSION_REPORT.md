# SECURITY REGRESSION REPORT — VIETNAM HOLIDAY TMS

- **Ngày kiểm định:** 2026-12-28
- **Kết quả kiểm tra tự động:** `tsc --noEmit` PASS | `eslint .` PASS | `vitest` 23/23 PASS | `next build` PASS (Middleware 39.6 kB, 0 Edge warnings).

## 1. IDOR & DataScope (`scope-guard.ts`)
- **BUG-01 (`assertDepartureOpsScope`):** Đã kiểm chứng bằng Unit Test (`tests/unit/scope-guard.test.ts`): `GUIDE` luôn nhận `403`; `OPS_STAFF` (`ASSIGNED`) khi `departureOpsStaffId = null` nhận `403` (không còn fail-open); khác `employeeId` nhận `403`; khớp `employeeId` mới được phép.
- **BUG-17 (`assertSalesRecordScope`):** Đã kiểm chứng bằng Unit Test: `DEPARTMENT` với `departmentEmployeeIds = []` hoặc `ownerSalesStaffId = null` nhận `403`; `OWN` với `owner = null` nhận `403`; `ALL` được phép.
- **BUG-02 (`ServiceOrder`):** Đã thêm `GET` có lọc `DataScope`, bắt buộc `assertDepartureOpsScope` và kiểm tra `departure.isLocked` trên `POST`/`PATCH`, đồng thời gỡ quyền `operations:edit` khỏi `GUIDE` trong `src/lib/auth/rbac.ts`. *(Lưu ý: cần đồng bộ lại `role_permissions` của `GUIDE` khi triển khai Staging/Production theo hướng dẫn migration.)*

## 2. Global Search & Analytics Scope
- **BUG-09 (`src/app/api/search/route.ts`):** Đã áp đặt đầy đủ `ALL | DEPARTMENT | OWN | ASSIGNED` ngay trong mệnh đề `where` của Prisma (không lọc bằng JS sau truy vấn), bổ sung tìm `Quotations` và `Suppliers`, chỉ `select` các trường tối thiểu không nhạy cảm.
- **BUG-10 (`src/app/api/reports/analytics/route.ts`):** Đã áp `departureScopeWhere` cho `expenses` đồng bộ với `bookings` và `quotations`.

## 3. Rate Limiting & Authentication
- **BUG-11 & BUG-18 (`src/lib/auth/rate-limit.ts`):** Đã kiểm chứng Unit Test `buildRateLimitWhere` loại bỏ `ipAddress` khi là `"unknown"`; khi DB lỗi ghi structured JSON log (không chứa password/token) và trả về `allowed: false` (fail-closed).
- **BUG-15 (`src/lib/auth/jwt.ts` + `src/middleware.ts`):** Đã tách hoàn toàn JWT verification khỏi `prisma` và `audit`. Kết quả `next build` xác nhận **Edge Middleware giảm từ 112 kB xuống 39.6 kB** và **0 cảnh báo Edge Runtime**.

## 4. CSV Formula Injection
- **BUG-19 (`src/lib/csv.ts`):** Đã kiểm chứng Unit Test chặn `=`, `+`, `-`, `@`, `  =`, `\t=`, `\r=`, escape chuẩn dấu `"` và bảo toàn chuỗi UTF-8 Tiếng Việt + số nguyên/thực.
