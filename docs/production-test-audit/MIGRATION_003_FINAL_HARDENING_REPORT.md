# MIGRATION 003 — FINAL HARDENING REPORT

- **Ngày hoàn tất:** 2026-12-28
- **Target Database:** Supabase Production `dedsraildjllurgrayns` (PostgreSQL 16)
- **Xác nhận an toàn:** **CHƯA thực thi SQL trên Production**, không chạy DDL/DML, không deploy Vercel, không push GitHub, không thay đổi dữ liệu Production.

---

## 1. CÁC THAY ĐỔI ĐÃ THỰC HIỆN TRONG ĐỢT HARDENING

1. **Backfill Integrity (Phân biệt cột vừa tạo vs cột đã tồn tại):**
   - Trong `MIGRATION_003_FINAL.sql` & `003_payment_idempotency_and_sequences.sql`, dùng biến `v_bank_fee_vnd_created BOOLEAN := FALSE`:
     - **Case 1 (`bank_fee_vnd` chưa tồn tại):** Thêm cột `DECIMAL(18,2) NOT NULL DEFAULT 0`, bật `v_bank_fee_vnd_created := TRUE`, chạy backfill `UPDATE` xác định cho các dòng có `bank_fee_original > 0`, sau đó kiểm tra lại 100% dòng.
     - **Case 2 (`bank_fee_vnd` đã tồn tại và dữ liệu đúng):** Bỏ qua `UPDATE`, xác minh toàn bộ dòng khớp `0` (khi `bank_fee_original = 0`) hoặc `ROUND(bank_fee_original * exchange_rate, 2)` (khi `bank_fee_original > 0`).
     - **Case 3 (`bank_fee_vnd` đã tồn tại và dữ liệu sai):** **KHÔNG ghi đè**, tự động `RAISE EXCEPTION` và rollback toàn bộ transaction.
2. **Unique Index Catalog Validity (`pg_index` + `pg_attribute` + `pg_indexes`):**
   - Kiểm tra đầy đủ 10 thuộc tính catalog trước & sau khi tạo `payments_idempotency_key_key`:
     - `indrelid = 'public.payments'::regclass`
     - `indisunique = TRUE`, `indisvalid = TRUE`, `indisready = TRUE`
     - `indnkeyatts = 1`, `indnatts = 1`
     - `indpred IS NULL` (không có mệnh đề `WHERE`), `indexprs IS NULL` (không phải expression index)
     - `a.attname = 'idempotency_key'`
     - `pg_indexes.indexdef = 'CREATE UNIQUE INDEX payments_idempotency_key_key ON public.payments USING btree (idempotency_key)'`
   - Nếu tồn tại index sai bất kỳ điều kiện nào → `RAISE EXCEPTION` (tuyệt đối không `DROP` hay `RECREATE` tự động).
3. **Postcheck PASS/FAIL Summary (`MIGRATION_003_POSTCHECK.sql`):**
   - Bổ sung Query 0 (`WITH ... SELECT`, chỉ đọc) trả về 1 dòng tổng hợp gồm: `overall_status`, `payment_columns_status`, `unique_index_status`, `booking_constraint_status`, `backfill_status`, `sequence_status` (`PASS` chỉ khi 5/5 thành phần đều `PASS`).
4. **Đồng bộ tuyệt đối 2 file Migration:**
   - Đồng bộ byte-for-byte giữa `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` và `docs/production-test-audit/MIGRATION_003_FINAL.sql` (đã xác minh SHA-256 hash trùng khớp cục bộ).

---

## 2. CÁC KIỂM TRA ĐÃ THỰC HIỆN & CHƯA THỂ THỰC HIỆN

- **Đã thực hiện (Cục bộ, không kết nối Production):**
  - Đối chiếu byte-for-byte SHA-256 giữa `003_payment_idempotency_and_sequences.sql` và `MIGRATION_003_FINAL.sql`.
  - Xác minh không còn `vh_doc_code_seq`, không còn `NOT LIKE` rời rạc, không còn `IF NOT EXISTS` mù quáng, và Postcheck hoàn toàn tách riêng.
  - Xác minh tương thích ngược với `prisma/schema.prisma`, `payments/route.ts`, `overview/route.ts`, `idempotency.ts`.
- **Chưa thể thực hiện (Bắt buộc chờ thực thi thủ công):**
  - Chạy thực tế `MIGRATION_003_FINAL.sql` và `MIGRATION_003_POSTCHECK.sql` trên PostgreSQL 16 (do không chạy DDL trên Production và không có PostgreSQL local).

---

## 3. RỦI RO CÒN LẠI
1. **Sai thứ tự triển khai:** Phải chạy `MIGRATION_003_FINAL.sql` và nhận `overall_status = PASS` từ `MIGRATION_003_POSTCHECK.sql` **TRƯỚC** khi deploy bản code mới lên Vercel.
2. **RBAC Drift trên Production:** Bảng `role_permissions` của vai trò `GUIDE` vẫn cần đồng bộ riêng sau khi chạy Migration 003.
3. **Chưa thực thi thử trên PostgreSQL 16 Staging:** Dù đã kiểm tra cú pháp PL/pgSQL và catalog PostgreSQL 16 cẩn thận, toàn bộ script được bọc trong `BEGIN; ... COMMIT;` nên nếu có lỗi cú pháp hoặc catalog bất ngờ khi chạy trên Supabase SQL Editor, PostgreSQL sẽ tự `ROLLBACK` sạch 100% mà không để lại trạng thái dở dang.

---

## 4. KẾT LUẬN CUỐI CÙNG

# 🟢 GO — SẴN SÀNG THỰC THI THỦ CÔNG TRÊN SUPABASE SQL EDITOR

Không còn lỗi logic đã biết trong `MIGRATION_003_FINAL.sql` và `MIGRATION_003_POSTCHECK.sql`. Người quản trị có thể thực hiện Backup → chạy `MIGRATION_003_FINAL.sql` → chạy `MIGRATION_003_POSTCHECK.sql` để xác nhận `overall_status = PASS`.
