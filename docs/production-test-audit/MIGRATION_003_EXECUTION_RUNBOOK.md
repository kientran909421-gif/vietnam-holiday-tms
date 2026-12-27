# MIGRATION 003 EXECUTION RUNBOOK (CHƯA THỰC THI)

> [!CAUTION]
> Tài liệu này chỉ là **Runbook thực thi chuẩn** để chạy sau khi anh/chị phê duyệt. **Chưa có bất kỳ câu lệnh nào được chạy lên `dedsraildjllurgrayns`.**

---

## BƯỚC 1 — BACKUP TRƯỚC MIGRATION (BẮT BUỘC)

Chạy qua `DIRECT_URL` (cổng `5432`, KHÔNG dùng Transaction Pooler cổng `6543`):
```powershell
pg_dump "$env:DIRECT_URL" --format=custom --no-owner --no-acl -f "backup_dedsraildjllurgrayns_pre003_$(Get-Date -Format 'yyyyMMdd_HHmm').dump"
```
Hoặc tạo Manual Backup / Snapshot trên Supabase Dashboard (*Database → Backups*) và xác nhận file backup > 0 bytes.

---

## BƯỚC 2 — CÂU LỆNH SQL MIGRATION ĐỀ XUẤT (BỌC TRONG TRANSACTION)

Áp dụng phiên bản đã loại bỏ `vh_doc_code_seq` (NO-GO) và chuẩn hóa full unique index khớp Prisma `@unique`:

```sql
BEGIN;

-- 1. Pre-flight guard: Fail immediately if any booking has negative amounts
DO $$
DECLARE v_bad INT;
BEGIN
  SELECT COUNT(*) INTO v_bad
  FROM public.bookings
  WHERE total_amount_original < 0
     OR paid_amount_original < 0
     OR balance_due_original < 0;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: % booking row(s) have negative amounts.', v_bad;
  END IF;
END $$;

-- 2. Add additive columns on payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS bank_fee_vnd DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
  ADD COLUMN IF NOT EXISTS payload_hash VARCHAR(64);

-- 3. Idempotent backfill for historical rows
UPDATE public.payments
SET bank_fee_vnd = ROUND(bank_fee_original * exchange_rate, 2)
WHERE bank_fee_original > 0 AND bank_fee_vnd = 0;

-- 4. Full unique index matching Prisma @unique (allows multiple NULLs in PostgreSQL)
CREATE UNIQUE INDEX IF NOT EXISTS payments_idempotency_key_key
  ON public.payments (idempotency_key);

-- 5. Non-negative CHECK constraint on bookings
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS chk_booking_non_negative_amounts;
ALTER TABLE public.bookings
  ADD CONSTRAINT chk_booking_non_negative_amounts
  CHECK (total_amount_original >= 0 AND paid_amount_original >= 0 AND balance_due_original >= 0);

COMMIT;
```

---

## BƯỚC 3 — CÁC TRUY VẤN `SELECT` XÁC MINH SAU MIGRATION

```sql
-- 3.1. Xác minh đủ 3 cột mới và kiểu dữ liệu trên payments
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'payments'
  AND column_name IN ('bank_fee_vnd', 'idempotency_key', 'payload_hash')
ORDER BY column_name;

-- 3.2. Xác minh định nghĩa chính xác của UNIQUE index (phải chứa UNIQUE và đúng cột idempotency_key)
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'payments'
  AND indexname = 'payments_idempotency_key_key';

-- 3.3. Xác minh CHECK constraint trên bookings
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.bookings'::regclass
  AND conname = 'chk_booking_non_negative_amounts';

-- 3.4. Xác minh không có sequence mồ côi vh_doc_code_seq (nếu áp dụng bản đã bỏ NO-GO)
SELECT sequencename FROM pg_sequences WHERE schemaname = 'public';

-- 3.5. Xác minh toàn vẹn số dòng payments & bookings không thay đổi
SELECT
  (SELECT COUNT(*) FROM public.payments) AS payments_cnt,
  (SELECT COUNT(*) FROM public.bookings) AS bookings_cnt;
```

---

## BƯỚC 4 — XỬ LÝ SỰ CỐ NẾU MIGRATION THẤT BẠI HOẶC CHẠY DỞ

1. **Nếu chạy trong `BEGIN; ... COMMIT;` như Bước 2:** PostgreSQL hỗ trợ **Transactional DDL** — bất kỳ lỗi nào ở bước 1–5 sẽ tự động `ROLLBACK` toàn bộ, database trở về nguyên trạng ban đầu mà không để lại trạng thái nửa vời.
2. **Nếu chạy từng câu lệnh rời ngoài transaction và bị ngắt kết nối giữa chừng:**
   - Chạy lại 5 câu `SELECT` ở Bước 3 để xác định chính xác bước nào đã áp dụng.
   - Không chạy `DROP` ngay nếu ứng dụng bản mới đã deploy; đánh giá điều kiện trong `MIGRATION_003_ROLLBACK_LIMITATIONS.md` trước.
   - Nếu chưa deploy code mới và cần chạy lại, mọi câu lệnh `ADD COLUMN IF NOT EXISTS`, `UPDATE ... WHERE`, `CREATE UNIQUE INDEX IF NOT EXISTS` đều an toàn để chạy lại sau khi kiểm tra định nghĩa index.
