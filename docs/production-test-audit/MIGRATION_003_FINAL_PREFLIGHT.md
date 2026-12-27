# MIGRATION 003 FINAL PREFLIGHT AUDIT — VIETNAM HOLIDAY TMS

- **Database đối tượng:** Supabase Production `dedsraildjllurgrayns` (PostgreSQL 16, `ap-southeast-1`)
- **Migration đánh giá:** `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql`
- **Chế độ kiểm định:** **100% READ-ONLY** (`SELECT` metadata catalog & đọc source code, không thực thi bất kỳ DDL/DML nào).

---

## 1. UNIQUE INDEX PREFLIGHT (`payments_idempotency_key_key`)

### Bằng chứng catalog thực tế trên `dedsraildjllurgrayns`
- Các index hiện có trên bảng `payments` (`pg_indexes`):
  1. `payments_pkey` → `CREATE UNIQUE INDEX payments_pkey ON public.payments USING btree (id)`
  2. `payments_receipt_no_key` → `CREATE UNIQUE INDEX payments_receipt_no_key ON public.payments USING btree (receipt_no)`
  3. `payments_booking_id_payment_date_idx` → `CREATE INDEX payments_booking_id_payment_date_idx ON public.payments USING btree (booking_id, payment_date)`
- **Trả lời 5 câu hỏi preflight:**
  1. **Index `payments_idempotency_key_key` đã tồn tại chưa?** → **CHƯA.**
  2. **Định nghĩa thực tế hiện tại:** Không tồn tại.
  3. **Có index/constraint trùng chức năng không?** → **KHÔNG.**
  4. **Có dữ liệu `idempotency_key` trùng không?** → **KHÔNG** (cột chưa tồn tại; bảng `payments` hiện chỉ có 2 dòng, tất cả sẽ nhận giá trị `NULL`).
  5. **`IF NOT EXISTS` có thể che giấu index sai định nghĩa không?** → **CÓ về mặt kỹ thuật.** Nếu một môi trường khác đã tạo sẵn index trùng tên `payments_idempotency_key_key` nhưng thiếu `UNIQUE` hoặc sai cột, `CREATE UNIQUE INDEX IF NOT EXISTS` sẽ bỏ qua im lặng mà không báo lỗi. Ngoài ra, trong `003` đang dùng **partial index** (`WHERE idempotency_key IS NOT NULL`) trong khi Prisma `@unique` kỳ vọng **full unique index** (`ON payments (idempotency_key)` — vốn vẫn cho phép nhiều `NULL` trong PostgreSQL). **Khuyến nghị DBRE:** đổi thành full unique index và xác minh định nghĩa bằng `pg_indexes` sau khi chạy.

---

## 2. SEQUENCE PREFLIGHT (`vh_doc_code_seq`)

### Kiểm kê toàn bộ 13 loại mã chứng từ trong mã nguồn (`src/app/api/**`)

| Loại mã | Bảng & Cột | Unique Constraint | Mã lớn nhất hiện tại trên Prod | Đang dùng `vh_doc_code_seq`? | Đã bọc `withUniqueCodeRetry`? |
| :--- | :--- | :---: | :--- | :---: | :---: |
| `PT` | `payments.receipt_no` | Có (`@unique`) | `VH-PT-2026-002` (2 dòng) | **KHÔNG** (`generateCode`) | **CÓ** (`payments/route.ts`) |
| `BK` | `bookings.code` | Có (`@unique`) | `VH-BK-2026-003` (3 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `DEP` | `departures.code` | Có (`@unique`) | `VH-DEP-2026-003` (3 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `QT` | `quotations.code` | Có (`@unique`) | `VH-QT-2026-001` (1 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `SO` | `service_orders.code` | Có (`@unique`) | `VH-SO-2026-001` (1 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `PC`/`EXP`/`DT` | `expenses.voucher_no` | Có (`@unique`) | `VH-PC-2026-003` (3 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `RF` | `refunds.refund_no` | Có (`@unique`) | `null` (0 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `CUS` | `customers.code` | Có (`@unique`) | `VH-CUS-2026-003` (3 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `AGT` | `travel_agents.code` | Có (`@unique`) | `VH-AGT-KR-001` (2 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `DOM`/`INB` | `tours.code` | Có (`@unique`) | `VH-INB-VNCROSS-8D` (6 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `SUP` | `suppliers.code` | Có (`@unique`) | `VH-SUP-TRP-03` (3 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `GD` | `guides.code` | Có (`@unique`) | `VH-GD-002` (2 dòng) | **KHÔNG** (`generateCode`) | **CHƯA** |
| `EMP` | `employees.employee_code` | Có (`@unique`) | `VH-EMP-009` | **KHÔNG** (`generateCode`) | **CHƯA** |

### Kết luận Sequence Preflight
- **Không có bất kỳ dòng code nào gọi `nextval('vh_doc_code_seq')`.** Nếu tạo `vh_doc_code_seq` trong Migration 003, đây sẽ là **đối tượng mồ côi (unused DB object)**.
- Dãy `START 100001` không trùng với các mã demo hiện tại (`001..009`), nhưng việc dùng chung 1 sequence toàn cục cho 13 bảng sẽ làm số chứng từ kế toán (`PT`, `PC`, `BK`) bị nhảy cóc (không liên tục theo loại phiếu).
- **Đề xuất chỉnh sửa Migration 003:** **LOẠI BỎ `CREATE SEQUENCE vh_doc_code_seq`** khỏi Migration 003. Giữ `generateCode()` 32-bit hex kết hợp bọc `withUniqueCodeRetry()` cho các route quan trọng, hoặc thiết kế sequence riêng cho từng loại chứng từ kế toán (`seq_payment_receipt`, `seq_expense_voucher`) ở một migration độc lập khi cần số phiếu liên tục chuẩn kế toán.

---

## 3. KẾT LUẬN GO / NO-GO TỪNG THÀNH PHẦN MIGRATION 003

| Thành phần | Quyết định | Điều kiện / Lý do |
| :--- | :---: | :--- |
| **1. `ADD COLUMN bank_fee_vnd, idempotency_key, payload_hash` trên `payments`** | **GO** | Additive, instant metadata-only, không mất dữ liệu (hiện có 2 dòng). |
| **2. `UPDATE payments SET bank_fee_vnd = ...` (Backfill)** | **GO** | Hiện có `0` dòng có `bank_fee_original > 0`; idempotent 100%. |
| **3. `CREATE UNIQUE INDEX payments_idempotency_key_key`** | **CONDITIONAL GO** | Đổi từ partial index (`WHERE idempotency_key IS NOT NULL`) sang full unique index `ON payments (idempotency_key)` để khớp 100% với Prisma `@unique` và tránh drift; xác minh lại `indexdef` sau khi chạy. |
| **4. `ADD CONSTRAINT chk_booking_non_negative_amounts` trên `bookings`** | **GO** | Đã xác minh thực tế 0/3 dòng vi phạm số âm. |
| **5. `CREATE SEQUENCE vh_doc_code_seq START 100001`** | **NO-GO** | Không có code nào sử dụng (`orphan object`) và không phù hợp dùng chung cho 13 loại chứng từ. Bỏ khỏi Migration 003. |
