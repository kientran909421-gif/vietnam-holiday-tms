# TEST RESULTS — VIETNAM HOLIDAY TMS

- **Ngày chạy:** 2026-12-28
- **Lệnh đã thực thi:** `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test`, `npm.cmd run build`

## 1. TỔNG HỢP KẾT QUẢ

| Loại kiểm tra | Tổng | PASS | FAIL | BLOCKED | Lý do (nếu BLOCKED) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| TypeScript (`tsc --noEmit`) | 1 | **1** | 0 | 0 | — |
| ESLint (`eslint .`) | 1 | **1** | 0 | 0 | 0 errors, 0 warnings |
| Production Build (`next build`) | 1 | **1** | 0 | 0 | 45/45 routes, Middleware 39.6 kB (0 Edge warnings) |
| Unit Tests (`vitest run tests/unit`) | 23 | **23** | 0 | 0 | Chạy trong 317ms |
| DB Integration & Concurrency Tests | 4 nhóm | 0 | 0 | **4** | Máy chưa có Test/Staging PostgreSQL tách khỏi Supabase Production (`.env` đang trỏ Production; tuyệt đối không chạy test ghi lên Production). |

## 2. CHI TIẾT 23 UNIT TESTS ĐÃ CHẠY PASS

1. **`tests/unit/scope-guard.test.ts` (9/9 PASS):**
   - `GUIDE` bị chặn `403` trên `assertDepartureOpsScope`.
   - `OPS_STAFF` (`ASSIGNED`) bị chặn `403` khi `departureOpsStaffId = null` hoặc khác `employeeId`; được phép khi khớp `employeeId`.
   - `OPS_MGR` (`ALL`) được phép kể cả đoàn chưa gán.
   - `assertSalesRecordScope`: `ALL` được phép; `OWN` chặn `null`/khác `employeeId`; `DEPARTMENT` chặn `departmentEmployeeIds = []`, `owner = null`, và nhân viên ngoài phòng ban.
2. **`tests/unit/booking-state-machine.test.ts` (4/4 PASS):**
   - Cho phép luồng hợp lệ `NEW → CONFIRMED → PARTIALLY_PAID → FULLY_PAID → OPERATING → COMPLETED` và `CANCELLED → REFUNDED`.
   - Chặn `CANCELLED → CONFIRMED/OPERATING/FULLY_PAID`.
   - Chặn chuyển đổi ra khỏi `REFUNDED` và `COMPLETED`.
   - Cho phép chuyển trạng thái idempotent (`CANCELLED → CANCELLED`).
3. **`tests/unit/financial-and-code.test.ts` (10/10 PASS):**
   - `sanitizeCsvCell`: chặn `=`, `+`, `-`, `@`, whitespace/control prefixes (`\t`, `\r`, spaces), giữ UTF-8 & số hợp lệ.
   - `generateCode`: **20,000/20,000 mã duy nhất** (0 trùng lặp, đúng định dạng `VH-BK-YYYYMM-XXXXXXXX`).
   - `withUniqueCodeRetry`: retry thành công ở lần 3 khi gặp `P2002`; throw lỗi rõ ràng khi vượt quá `maxRetries`.
   - `buildRateLimitWhere`: loại bỏ `ipAddress` khi là `"unknown"`; giữ `ipAddress` khi có IP thật.
   - `computePaymentPayloadHash`: trùng SHA-256 cho payload tương đương, khác SHA-256 khi đổi số tiền.
   - `signSessionToken` / `verifySessionToken` (Edge-safe): xác thực token hợp lệ và từ chối token bị sửa đổi.
   - `calculateQuotationPricing`: kiểm chứng FOC 15+1 USD Markup 20%.
