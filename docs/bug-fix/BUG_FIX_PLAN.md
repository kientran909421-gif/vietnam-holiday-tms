# BUG FIX PLAN — VIETNAM HOLIDAY TMS (20 DEFECTS)

- **Ngày lập kế hoạch:** 2026-12-28
- **Base Commit:** `1c3a517` (branch `main`)
- **Nguyên tắc an toàn:** Không ghi/xóa/migrate trên Supabase Production; không deploy Vercel; không `git push`.

---

## 1. PHÂN TÍCH PHỤ THUỘC & THỨ TỰ THỰC HIỆN (6 PHASES)

| Phase | Danh sách lỗi | Files chính bị ảnh hưởng | Phụ thuộc & Lý do xếp thứ tự |
| :---: | :--- | :--- | :--- |
| **Phase 1** | **BUG-01, BUG-02, BUG-03** *(CRITICAL)* | `scope-guard.ts`, `rbac.ts`, `service-orders/route.ts`, `booking/state-machine.ts`, `bookings/[id]/route.ts` | Xử lý trước các lỗi leo thang quyền (`GUIDE`/`OPS_STAFF`), IDOR `ServiceOrder` và Race Condition hủy Booking (Double Refund). |
| **Phase 2** | **BUG-04, BUG-05, BUG-06, BUG-07, BUG-08** *(HIGH)* | `prisma/schema.prisma`, `003_payment_idempotency_and_sequences.sql`, `payments/route.ts`, `overview/route.ts`, `service-orders/route.ts`, `quotations/[id]/convert/route.ts` | Phụ thuộc Phase 1 (`scope-guard` & `service-orders`). Đảm bảo toàn vẹn tài chính, idempotency, khóa dòng `FOR UPDATE`, Net Cash-in và chi phí dự toán chính xác. |
| **Phase 3** | **BUG-09, BUG-10, BUG-17** *(HIGH/MEDIUM)* | `scope-guard.ts`, `search/route.ts`, `reports/analytics/route.ts` | Hoàn thiện đóng kín fail-open ở `assertSalesRecordScope` và áp `DataScope` nhất quán lên Global Search & Analytics Expenses. |
| **Phase 4** | **BUG-11, BUG-12, BUG-18** *(HIGH/MEDIUM)* | `rate-limit.ts`, `code-generator.ts` | Khắc phục DoS `unknown` IP, fail-closed + structured log khi lỗi DB, nâng cấp sinh mã 32-bit hex + `withUniqueCodeRetry()` + SQL Sequence. |
| **Phase 5** | **BUG-13, BUG-14** *(HIGH/MEDIUM)* | `eslint.config.mjs`, `package.json`, `vitest.config.ts`, `tests/**`, `.github/workflows/ci.yml`, `.env.example` | Thiết lập ESLint Flat Config (`npm run lint` PASS), Vitest unit/integration suite, cơ chế chặn chạy test nhầm vào Production DB và CI workflow. |
| **Phase 6** | **BUG-15, BUG-16, BUG-19, BUG-20** *(MEDIUM/LOW)* | `lib/auth/jwt.ts`, `middleware.ts`, `session.ts`, `globals.css`, `modal.tsx`, `lib/csv.ts`, `reports/analytics/route.ts`, `finance/overview/route.ts` | Tách Edge JWT khỏi Prisma (Middleware sạch warning), sửa Print CSS đa trang cho Modal, chuẩn hóa `sanitizeCsvCell` và hoàn thiện `bankFeeOriginal` → Net Cash-in. |

---

## 2. CHIẾN LƯỢC MIGRATION AN TOÀN (KHÔNG CHẠY LÊN PRODUCTION)

- Mọi thay đổi schema (`Payment.idempotencyKey`, `Payment.payloadHash`, PostgreSQL `SEQUENCE` cho mã chứng từ) được khai báo tương thích ngược (nullable / additive) trong `prisma/schema.prisma` và xuất thành file SQL chuẩn `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` kèm kịch bản kiểm tra trước/sau và rollback.
- **Tuyệt đối không chạy `db:push` hay `db execute` lên Supabase Production.** Việc chạy migration & integration tests được hướng dẫn chạy trên Staging/Test PostgreSQL tách biệt.
