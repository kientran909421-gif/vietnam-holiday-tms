# MIGRATION 003 — FINAL ROLLBACK GUIDE & LIMITATIONS

> [!CAUTION]
> **KHÔNG ĐƯỢC TỰ ĐỘNG CHẠY SQL ROLLBACK KHI BẢN CODE MỚI ĐANG CHẠY HOẶC ĐÃ PHÁT SINH GIAO DỊCH PAYMENT MỚI.**

---

## 1. PHÂN BIỆT ROLLBACK CODE vs ROLLBACK DATABASE

### A. Rollback Code (Ưu tiên số 1 — An toàn, không mất dữ liệu)
- Thực hiện `vercel rollback <deployment-cũ>` về commit `1c3a517`.
- **Giữ nguyên 3 cột mới trên `payments` và `chk_booking_non_negative_amounts` trên `bookings`.**
- Lý do: Bản code cũ (`1c3a517`) không truy vấn 3 cột mới nên hoàn toàn tương thích khi giữ nguyên cột, đồng thời **bảo toàn 100% dữ liệu `idempotency_key` và `bank_fee_vnd`** nếu đã có giao dịch phát sinh.

### B. Rollback Database (Chỉ dùng khi CHƯA có dữ liệu thực tế trên 3 cột mới)
Chỉ được cân nhắc chạy SQL rollback dưới đây khi đáp ứng **ĐỒNG THỜI 2 điều kiện**:
1. Ứng dụng đang chạy là bản cũ (`1c3a517`), **KHÔNG** có instance nào đang truy vấn `payments.bank_fee_vnd` / `payments.idempotency_key` / `payments.payload_hash`.
2. Kiểm tra trước bằng `SELECT` cho thấy **0 dòng** có dữ liệu mới cần giữ:
   ```sql
   SELECT COUNT(*) AS rows_with_new_data
   FROM public.payments
   WHERE idempotency_key IS NOT NULL
      OR payload_hash IS NOT NULL
      OR bank_fee_vnd <> 0;
   ```
   - Nếu `rows_with_new_data > 0`: **DỪNG ROLLBACK DATABASE.** Chỉ Rollback Code và giữ nguyên cột.
   - Nếu `rows_with_new_data = 0`: mới được chạy lệnh sau trong 1 transaction:

```sql
BEGIN;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS chk_booking_non_negative_amounts;

DROP INDEX IF EXISTS public.payments_idempotency_key_key;

ALTER TABLE public.payments
  DROP COLUMN IF EXISTS payload_hash,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS bank_fee_vnd;

COMMIT;
```
*(Đã loại bỏ hoàn toàn `DROP SEQUENCE vh_doc_code_seq` vì sequence này không còn nằm trong `MIGRATION_003_FINAL.sql`.)*

---

## 2. GIỚI HẠN CỦA ROLLBACK
- **Không an toàn sau khi đã có Payment thực tế dùng 3 cột mới:** `DROP COLUMN` là thao tác hủy dữ liệu không thể hoàn tác nếu không restore từ backup; làm mất `idempotency_key` có thể khiến các request thanh toán retry tạo **trùng phiếu thu**.
- **Gây Crash HTTP 500 nếu chạy trước khi Rollback Code:** Các endpoint `/api/finance/payments` và `/api/finance/overview` của bản code mới sẽ lỗi ngay lập tức khi thiếu cột `bank_fee_vnd` hoặc `idempotency_key`.
