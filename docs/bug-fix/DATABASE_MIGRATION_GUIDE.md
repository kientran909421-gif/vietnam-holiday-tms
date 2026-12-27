# DATABASE MIGRATION GUIDE — VIETNAM HOLIDAY TMS

> [!CAUTION]
> **XÁC NHẬN AN TOÀN:** Migration `003_payment_idempotency_and_sequences.sql` **CHƯA ĐƯỢC ÁP DỤNG LÊN SUPABASE PRODUCTION**. Không có bất kỳ lệnh thay đổi dữ liệu hoặc schema nào được chạy lên Production trong toàn bộ đợt sửa lỗi này.

---

## 1. DANH SÁCH MIGRATION & THỨ TỰ ÁP DỤNG (CHO STAGING TRƯỚC)

1. `prisma/migrations_manual/001_exclusion_constraints.sql` *(Đã áp dụng ở Phase 2 — chống trùng lịch HDV/Xe)*
2. `prisma/migrations_manual/002_rls_and_security.sql` *(Đã áp dụng ở Phase RBAC — trigger bất biến Audit/Booking)*
3. **`prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` *(MỚI — CHƯA CHẠY)*:**
   - Thêm 3 cột nullable/default tương thích ngược vào bảng `payments`: `bank_fee_vnd`, `idempotency_key`, `payload_hash`.
   - Backfill an toàn `bank_fee_vnd = ROUND(bank_fee_original * exchange_rate, 2)` cho các dòng cũ có `bank_fee_original > 0`.
   - Tạo partial unique index `payments_idempotency_key_key` trên `payments(idempotency_key) WHERE idempotency_key IS NOT NULL`.
   - Thêm constraint `chk_booking_non_negative_amounts` trên `bookings`.
   - Tạo `SEQUENCE vh_doc_code_seq`.
4. **Cập nhật quyền `GUIDE` trong DB (BUG-02):** Chạy lại `npx tsx prisma/seed-rbac.ts` trên Staging để gỡ quyền `operations:edit` và `finance:create` khỏi bảng `role_permissions` của vai trò `GUIDE`.

---

## 2. ĐIỀU KIỆN KIỂM TRA TRƯỚC KHI CHẠY (PRE-FLIGHT CHECK)

Chạy truy vấn read-only sau trên Staging (và Production trước khi nâng cấp) để đảm bảo không có bản ghi vi phạm `CHECK`:

```sql
SELECT id, code, total_amount_original, paid_amount_original, balance_due_original
FROM bookings
WHERE total_amount_original < 0
   OR paid_amount_original < 0
   OR balance_due_original < 0;
```
- Nếu trả về **0 dòng** → an toàn để chạy `003_payment_idempotency_and_sequences.sql`.
- Nếu có dòng vi phạm → **DỪNG LẠI**, đối soát với kế toán trước khi thêm constraint.

---

## 3. HƯỚNG DẪN CHẠY TRÊN STAGING & ROLLBACK

**Áp dụng lên Staging PostgreSQL:**
```powershell
npx.cmd prisma db execute --file "prisma\migrations_manual\003_payment_idempotency_and_sequences.sql" --schema "prisma\schema.prisma"
```

**Kiểm tra sau khi chạy:**
```sql
SELECT column_name FROM information_schema.columns
WHERE table_name = 'payments'
  AND column_name IN ('bank_fee_vnd', 'idempotency_key', 'payload_hash');
```

**Rollback (nếu cần hoàn tác hoàn toàn Migration 003):**
```sql
DROP SEQUENCE IF EXISTS vh_doc_code_seq;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS chk_booking_non_negative_amounts;
DROP INDEX IF EXISTS payments_idempotency_key_key;
ALTER TABLE payments
  DROP COLUMN IF EXISTS payload_hash,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS bank_fee_vnd;
```
