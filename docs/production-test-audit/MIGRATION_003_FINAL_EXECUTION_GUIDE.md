# MIGRATION 003 — FINAL EXECUTION GUIDE (SUPABASE SQL EDITOR)

- **Project đích:** Supabase Production `dedsraildjllurgrayns` (Region `ap-southeast-1`, PostgreSQL 16).
- **Cảnh báo:** Kiểm tra kỹ tên project trên thanh tiêu đề Supabase là **`dedsraildjllurgrayns`** (tuyệt đối không mở nhầm project Hoàng Linh).

---

## BƯỚC 1: BACKUP TRƯỚC KHI CHẠY (BẮT BUỘC)
1. Vào **Supabase Dashboard → Project `dedsraildjllurgrayns` → Database → Backups** để xác nhận có bản backup gần nhất hoặc tạo bản sao lưu thủ công (`pg_dump` qua `DIRECT_URL` cổng `5432`).
2. Ghi lại số lượng dòng hiện có trước khi chạy (đã xác minh ở Preflight: `payments = 2`, `bookings = 3`).

## BƯỚC 2: CHẠY `MIGRATION_003_FINAL.sql`
1. Mở **SQL Editor → New Query** trên project `dedsraildjllurgrayns`.
2. Mở file [MIGRATION_003_FINAL.sql](file:///c:/Projects/VietNam%20Holiday/docs/production-test-audit/MIGRATION_003_FINAL.sql), copy toàn bộ nội dung (từ `BEGIN;` đến `COMMIT;`).
3. Dán vào SQL Editor và nhấn **Run**.
4. **Kết quả kỳ vọng:** `Success. No rows returned` (toàn bộ chạy trong 1 transaction nguyên tử; nếu có bất kỳ sai lệch định nghĩa nào, PostgreSQL sẽ `RAISE EXCEPTION` và tự động `ROLLBACK` hoàn toàn).

## BƯỚC 3: CHẠY `MIGRATION_003_POSTCHECK.sql`
1. Mở tab **New Query** khác trên SQL Editor.
2. Copy toàn bộ nội dung [MIGRATION_003_POSTCHECK.sql](file:///c:/Projects/VietNam%20Holiday/docs/production-test-audit/MIGRATION_003_POSTCHECK.sql) và nhấn **Run**.
3. Đối chiếu 6 bảng kết quả với chuẩn sau:
   - **Query 1 (3 cột `payments`):**
     - `bank_fee_vnd`: `numeric`, precision `18`, scale `2`, `is_nullable = NO`, `column_default = 0`
     - `idempotency_key`: `character varying`, `max_length = 128`, `is_nullable = YES`
     - `payload_hash`: `character varying`, `max_length = 64`, `is_nullable = YES`
   - **Query 2 (Unique Index):**
     - `indexdef` phải chính xác là: `CREATE UNIQUE INDEX payments_idempotency_key_key ON public.payments USING btree (idempotency_key)` *(không có `WHERE`)*.
   - **Query 3 (CHECK Constraint):**
     - `chk_booking_non_negative_amounts` tồn tại với `contype = c` và 3 điều kiện `>= 0`.
   - **Query 4 (Số dòng):** `payments_count = 2`, `bookings_count = 3` (không đổi).
   - **Query 5 (`bank_fee_vnd`):** Toàn bộ dòng có `matches_expected = true`.
   - **Query 6 (Sequences):** Trả về **0 dòng** (không có sequence mồ côi `vh_doc_code_seq`).

## BƯỚC 4: THỨ TỰ TIẾP THEO SAU KHI POSTCHECK ĐẠT 100%
1. Đồng bộ quyền `GUIDE` trên DB (gỡ `operations:edit` và `finance:create` trong `role_permissions`) sau khi anh/chị xác nhận.
2. Sau đó mới deploy bản mã nguồn mới (20 bản vá) lên Vercel. *(Không bao giờ deploy code mới trước khi hoàn tất Bước 2 & Bước 3.)*
