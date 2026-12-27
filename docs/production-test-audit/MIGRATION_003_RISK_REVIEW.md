# MIGRATION 003 RISK REVIEW — VIETNAM HOLIDAY TMS

- **File đánh giá:** `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql`
- **Trạng thái hiện tại trên Production:** **CHƯA ÁP DỤNG** (đã xác minh Read-Only).

---

## 1. PHÂN TÍCH CHI TIẾT TỪNG CÂU LỆNH SQL

| Thành phần trong Migration 003 | Mức rủi ro mất dữ liệu | Phân tích kỹ thuật |
| :--- | :---: | :--- |
| `ALTER TABLE payments ADD COLUMN IF NOT EXISTS bank_fee_vnd DECIMAL(18,2) NOT NULL DEFAULT 0, idempotency_key VARCHAR(128), payload_hash VARCHAR(64)` | **KHÔNG (0%)** | Thao tác additive hoàn toàn tương thích ngược. PostgreSQL 11+ thêm cột có `DEFAULT` hằng số tức thời (metadata-only, không rewrite bảng). |
| `UPDATE payments SET bank_fee_vnd = ROUND(bank_fee_original * exchange_rate, 2) WHERE bank_fee_original > 0 AND bank_fee_vnd = 0` | **KHÔNG (0%)** | Backfill idempotent, chỉ cập nhật cột mới `bank_fee_vnd`, không đụng cột lịch sử `original_amount`, `vnd_amount`, `bank_fee_original`. Hiện bảng `payments` chỉ có 2 dòng. |
| `CREATE UNIQUE INDEX IF NOT EXISTS payments_idempotency_key_key ON payments (idempotency_key) WHERE idempotency_key IS NOT NULL` | **KHÔNG (0%)** | Partial unique index cho phép tất cả bản ghi lịch sử có `idempotency_key = NULL` mà không xung đột. |
| `ALTER TABLE bookings ADD CONSTRAINT chk_booking_non_negative_amounts CHECK (...)` | **KHÔNG (0%)** | Đã chạy pre-flight `SELECT COUNT(*)` thực tế trên Production: **0 dòng vi phạm** (`negBookings: 0`). |
| `CREATE SEQUENCE IF NOT EXISTS vh_doc_code_seq START 100001 INCREMENT 1` | **KHÔNG (0%)** | Tạo object mới độc lập, không ảnh hưởng dữ liệu hiện có. |

---

## 2. ĐIỀU KIỆN ÁP DỤNG & KẾT LUẬN

- **Migration 003 CÓ ĐỦ ĐIỀU KIỆN ÁP DỤNG KHÔNG?**
  - **CÓ — AN TOÀN VỀ MẶT DỮ LIỆU (ZERO DATA-LOSS RISK)**, với **2 điều kiện vận hành bắt buộc**:
    1. **Thứ tự bắt buộc:** Phải chạy **Migration 003 TRƯỚC** khi deploy mã nguồn mới lên Vercel (nếu deploy code trước khi chạy Migration 003, API `/api/finance/payments` và `/api/finance/overview` sẽ lỗi 500 vì truy vấn cột `bank_fee_vnd` chưa tồn tại).
    2. **Backup trước khi chạy:** Phải tạo bản backup `pg_dump` hoặc Supabase snapshot trước khi thực thi, và kiểm tra lại bằng câu lệnh `SELECT` sau khi chạy.
- **Khả năng đảo ngược (Rollback):** 100% có thể rollback sạch bằng 4 dòng lệnh `DROP` ở cuối file `003_payment_idempotency_and_sequences.sql` mà không làm mất bất kỳ bản ghi `payments` hay `bookings` nào.
