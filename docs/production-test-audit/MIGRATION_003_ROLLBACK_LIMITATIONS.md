# MIGRATION 003 ROLLBACK LIMITATIONS — VIETNAM HOLIDAY TMS

> [!WARNING]
> **KHÔNG ĐƯỢC TUYÊN BỐ ROLLBACK AN TOÀN 100% VÔ ĐIỀU KIỆN.**
> Rollback của Migration 003 là **thao tác phá hủy cấu trúc (`DROP COLUMN`)** — chỉ an toàn không mất dữ liệu trong một cửa sổ thời gian rất hẹp.

---

## 1. ĐỌC CHÍNH XÁC ROLLBACK SQL HIỆN CÓ

```sql
DROP SEQUENCE IF EXISTS vh_doc_code_seq;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS chk_booking_non_negative_amounts;
DROP INDEX IF EXISTS payments_idempotency_key_key;
ALTER TABLE payments
  DROP COLUMN IF EXISTS payload_hash,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS bank_fee_vnd;
```

### Các đối tượng bị `DROP`
1. Sequence `vh_doc_code_seq` (nếu đã tạo).
2. Constraint `chk_booking_non_negative_amounts` trên `bookings`.
3. Unique Index `payments_idempotency_key_key` trên `payments`.
4. 3 cột dữ liệu thực trên `payments`: `payload_hash`, `idempotency_key`, `bank_fee_vnd`.

---

## 2. PHỤ THUỘC TỪ MÃ NGUỒN & DATABASE OBJECT

- **Phụ thuộc từ mã nguồn mới (20 bản vá local):**
  - `prisma/schema.prisma` khai báo 3 trường `bankFeeVnd`, `idempotencyKey`, `payloadHash` trên model `Payment`.
  - `src/app/api/finance/payments/route.ts` trực tiếp đọc/ghi `idempotencyKey`, `payloadHash`, `bankFeeVnd`.
  - `src/app/api/finance/overview/route.ts` trực tiếp gọi `prisma.payment.aggregate({ _sum: { vndAmount: true, bankFeeVnd: true } })`.
- **Phụ thuộc từ bản Vercel hiện tại (`1c3a517`):** Không phụ thuộc 3 cột mới.
- **Phụ thuộc từ Database Object (View / Trigger / FK):** Không có Trigger, View hay Foreign Key nào tham chiếu 3 cột mới.

---

## 3. PHÂN ĐỊNH RÕ KHI NÀO ROLLBACK AN TOÀN vs KHÔNG AN TOÀN

| Thời điểm thực hiện Rollback | Mức độ an toàn | Hậu quả thực tế |
| :--- | :---: | :--- |
| **Giai đoạn A:** Đã chạy Migration 003 nhưng **CHƯA deploy code mới** và chưa có giao dịch mới ghi vào 3 cột | **SAFE (Lossless)** | Không mất dữ liệu giao dịch; app Vercel bản cũ (`1c3a517`) không bị ảnh hưởng. |
| **Giai đoạn B:** **ĐÃ deploy code mới** lên Vercel và có request gọi `/api/finance/payments` hoặc `/api/finance/overview` | **UNSAFE (Gây Crash App)** | Chạy `DROP COLUMN` trong khi bản code mới đang chạy sẽ làm **sập ngay lập tức (HTTP 500)** các API Tài chính (`column payments.bank_fee_vnd does not exist`). **Bắt buộc phải `vercel rollback` về bản cũ TRƯỚC khi chạy SQL rollback.** |
| **Giai đoạn C:** Đã có giao dịch Payment thực tế ghi `idempotency_key`, `payload_hash`, `bank_fee_vnd` | **UNSAFE (Mất dữ liệu vĩnh viễn)** | `DROP COLUMN` xóa vĩnh viễn toàn bộ khóa chống trùng thanh toán (`idempotency_key`) và lịch sử quy đổi `bank_fee_vnd` đã ghi nhận — các request retry sau rollback có thể **tạo thanh toán trùng**. Nếu cần hoàn tác ở giai đoạn này, **chỉ nên rollback code và giữ nguyên 3 cột** (hoặc dump backup 3 cột trước khi drop). |
