# STAGING DEPLOYMENT & VERIFICATION GUIDE

## 1. THIẾT LẬP SUPABASE STAGING (TÁCH BIỆT 100% PRODUCTION)
1. Trên [supabase.com](https://supabase.com), tạo một project riêng tên `vietnam-holiday-tms-staging` (Region: `ap-southeast-1`, Singapore).
2. Lấy `DATABASE_URL` (Pooler 6543) và `DIRECT_URL` (Direct 5432) của project Staging.
3. Chạy khởi tạo trên Staging:
   ```powershell
   # Trỏ .env.staging tới Supabase Staging (KHÔNG dùng .env Production)
   npm.cmd run db:push
   npx.cmd prisma db execute --file "prisma\migrations_manual\001_exclusion_constraints.sql" --schema "prisma\schema.prisma"
   npx.cmd prisma db execute --file "prisma\migrations_manual\002_rls_and_security.sql" --schema "prisma\schema.prisma"
   npx.cmd prisma db execute --file "prisma\migrations_manual\003_payment_idempotency_and_sequences.sql" --schema "prisma\schema.prisma"
   npm.cmd run db:seed
   npx.cmd tsx prisma\seed-rbac.ts
   npx.cmd tsx prisma\seed-demo.ts
   ```

## 2. THIẾT LẬP VERCEL PREVIEW ENVIRONMENT
1. Trong Vercel Project Settings → **Environment Variables**, gán các biến riêng cho target **Preview** (trỏ tới `vietnam-holiday-tms-staging`):
   - `DATABASE_URL` *(Staging Pooler)*
   - `DIRECT_URL` *(Staging Direct)*
   - `AUTH_SECRET` *(Chuỗi random >= 64 ký tự riêng cho Staging)*
   - `NEXT_PUBLIC_APP_URL` *(URL Preview)*
2. Không sử dụng `DATABASE_URL` Production cho Preview/CI.

## 3. QUY TRÌNH KIỂM THỬ BẮT BUỘC TRÊN STAGING TRƯỚC KHI LÊN PRODUCTION
1. Tạo nhánh `fix/20-bugs-verification` và đẩy lên GitHub để GitHub Actions (`.github/workflows/ci.yml`) chạy `typecheck`, `lint`, `test`, `build` trên PostgreSQL 16 riêng.
2. Trên Vercel Preview (nối Supabase Staging), thực thi đầy đủ các bài test live:
   - **Concurrency:** Gửi 2 request đồng thời hủy 1 Booking đã cọc → xác nhận chỉ giảm `bookedPax` 1 lần và chỉ tạo 1 `Refund`.
   - **Idempotency:** Gửi 2 request `POST /api/finance/payments` cùng `Idempotency-Key` → chỉ tạo 1 `Payment`; đổi số tiền cùng key → trả `409 Conflict`.
   - **Convert Race:** Gửi 2 request `POST /api/quotations/[id]/convert` đồng thời → chỉ tạo 1 `Booking` & 1 `Departure`, request còn lại trả `409`.
   - **RBAC/IDOR:** Đăng nhập `GUIDE`, `OPS_STAFF`, `SALES_STAFF`, `READ_ONLY` và kiểm tra 403 trên mọi tài nguyên ngoài scope.
3. Chỉ sau khi 100% bài test trên Staging PASS, mới tiến hành backup Production, chạy Migration `003` + `seed-rbac.ts` lên Production, rồi deploy bản Production mới.
