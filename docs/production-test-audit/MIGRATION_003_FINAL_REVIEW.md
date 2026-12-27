# MIGRATION 003 — FINAL DBRE REVIEW & VERDICT

## 1. CÁC FILE ĐÃ ĐƯỢC ĐỐI CHIẾU TRỰC TIẾP
1. `prisma/schema.prisma` (model `Payment` dòng 1345–1371, model `Booking` dòng 975–1029)
2. `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` (bản cũ)
3. `src/app/api/finance/payments/route.ts` (logic tính `bankFeeVnd = Number((d.bankFeeOriginal * d.exchangeRate).toFixed(2))` & xử lý `idempotencyKey`/`payloadHash`)
4. `src/app/api/finance/overview/route.ts` (truy vấn `aggregate({ _sum: { vndAmount: true, bankFeeVnd: true } })`)
5. `docs/production-test-audit/MIGRATION_003_FINAL_PREFLIGHT.md`
6. `docs/production-test-audit/MIGRATION_003_EXECUTION_RUNBOOK.md`
7. `docs/production-test-audit/MIGRATION_003_ROLLBACK_LIMITATIONS.md`

---

## 2. KHÁC BIỆT GIỮA SQL CŨ (`003_payment_idempotency_and_sequences.sql`) VÀ SQL MỚI (`MIGRATION_003_FINAL.sql`)

| Hạng mục | Bản cũ (`003_payment_idempotency_and_sequences.sql`) | Bản cuối (`MIGRATION_003_FINAL.sql`) |
| :--- | :--- | :--- |
| **Transaction** | Chạy các câu lệnh rời, không bọc `BEGIN; ... COMMIT;` | Toàn bộ bọc trong **1 transaction nguyên tử** (`BEGIN; ... COMMIT;`) |
| **Sequence `vh_doc_code_seq`** | Có `CREATE SEQUENCE` & `DROP SEQUENCE` (mồ côi, 0 code dùng) | **Đã loại bỏ hoàn toàn** ở cả migration lẫn rollback |
| **3 cột `payments`** | Dùng `ADD COLUMN IF NOT EXISTS` (âm thầm bỏ qua nếu cột sai kiểu) | Kiểm tra `information_schema.columns` từng cột (kiểu, precision/scale/length, nullable, default) → **RAISE EXCEPTION nếu sai định nghĩa** |
| **Backfill `bank_fee_vnd`** | Chạy `UPDATE` trực tiếp không kiểm tra NULL/âm | Kiểm tra `IS NULL`, `< 0`, `exchange_rate <= 0` trước → **RAISE EXCEPTION nếu dữ liệu bẩn** |
| **Unique Index `payments_idempotency_key_key`** | Partial index (`WHERE idempotency_key IS NOT NULL`) + `IF NOT EXISTS` | **FULL UNIQUE INDEX** khớp 100% Prisma `@unique`; kiểm tra trùng key, kiểm tra `indexdef` trước & sau khi tạo → **RAISE EXCEPTION nếu sai định nghĩa** |
| **Booking CHECK constraint** | Dùng `DROP CONSTRAINT IF EXISTS` rồi tạo lại | **Không DROP** constraint đang tồn tại; kiểm tra `NULL` và `< 0`, kiểm tra định nghĩa nếu đã có, chỉ `ADD CONSTRAINT` nếu chưa tồn tại |

---

## 3. CÁC ĐIỂM ĐÃ HIỆU CHỈNH TRONG FINAL IMPLEMENTATION

1. **Booking CHECK Constraint (`chk_booking_non_negative_amounts`):**
   - Đã thay thế hoàn toàn 3 điều kiện `NOT LIKE '%...%'` bằng kiểm tra chính xác toàn bộ định nghĩa trong `pg_constraint`: `contype = 'c'`, `convalidated = TRUE`, và `regexp_replace(btrim(condef), '\s+', ' ', 'g') = 'CHECK (((total_amount_original >= (0)::numeric) AND (paid_amount_original >= (0)::numeric) AND (balance_due_original >= (0)::numeric)))'` (áp dụng cho cả nhánh `IF FOUND` lẫn kiểm tra hậu tạo trong nhánh `ELSE`).
2. **Đồng bộ file repository:**
   - Đã đồng bộ nguyên văn `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` khớp 100% với `docs/production-test-audit/MIGRATION_003_FINAL.sql` (không chứa truy vấn post-check, không tạo `vh_doc_code_seq`, bọc trong 1 transaction `BEGIN; ... COMMIT;`).
3. **Xác minh tương thích mã nguồn (Code Compatibility):**
   - `prisma/schema.prisma`: `bankFeeVnd Decimal @default(0) @db.Decimal(18,2)`, `idempotencyKey String? @unique @db.VarChar(128)`, `payloadHash String? @db.VarChar(64)` — khớp 100%.
   - `src/app/api/finance/payments/route.ts`: dùng `idempotencyKey` (`min(8).max(128)`), `payloadHash` (SHA-256 64 ký tự từ `src/lib/finance/idempotency.ts`), `bankFeeVnd = Number((d.bankFeeOriginal * d.exchangeRate).toFixed(2))` — khớp 100%.
   - `src/app/api/finance/overview/route.ts`: tổng hợp `_sum: { vndAmount: true, bankFeeVnd: true }` — khớp 100%.
4. **Backfill & Default Validation:**
   - Catalog Production `dedsraildjllurgrayns` đã xác minh thực tế: `bank_fee_original` là `numeric(18,2) NOT NULL DEFAULT 0` (0 NULL, 0 âm), `exchange_rate` là `numeric(18,6) NOT NULL DEFAULT 1` (0 NULL, 0 `<= 0`).
   - `bank_fee_vnd` default check dùng chuẩn hóa regex `^0(\.0+)?$` sau khi bỏ type cast và ngoặc `(...)`.
   - `MIGRATION_003_POSTCHECK.sql` kiểm tra chính xác `convalidated = TRUE`, biểu thức CHECK chuẩn hóa, và chỉ kiểm tra `sequencename = 'vh_doc_code_seq'` (kỳ vọng 0 dòng).

---

## 4. CÁC RỦI RO CÒN TỒN TẠI
1. **Rủi ro lệch thứ tự triển khai:** Phải chạy `MIGRATION_003_FINAL.sql` + `MIGRATION_003_POSTCHECK.sql` **TRƯỚC** khi deploy bản code mới lên Vercel.
2. **RBAC Drift trên Production:** Bảng `role_permissions` của `GUIDE` vẫn còn `operations:edit` và `finance:create` — cần đồng bộ riêng sau khi chạy Migration 003.
3. **12 loại mã chứng từ ngoài `payments` chưa bọc `withUniqueCodeRetry`:** Nên bổ sung ở đợt nâng cấp code sau (không ảnh hưởng Migration 003).

---

## 5. KẾT LUẬN CUỐI CÙNG

# 🟢 GO — PRODUCTION-SAFE IMPLEMENTATION READY FOR MANUAL EXECUTION

**Lý do cụ thể:**
- Toàn bộ 5 yêu cầu an toàn (Transaction nguyên tử, Schema strict validation, Backfill an toàn, Full Unique Index khớp Prisma `@unique`, Booking CHECK exact canonical verification, loại bỏ hoàn toàn `vh_doc_code_seq`) đã được triển khai đồng bộ trên cả `prisma/migrations_manual/003_payment_idempotency_and_sequences.sql` và `docs/production-test-audit/MIGRATION_003_FINAL.sql`.
- Đã xác minh tương thích 100% với toàn bộ mã nguồn (`schema.prisma`, `payments/route.ts`, `overview/route.ts`, `idempotency.ts`) và catalog Production `dedsraildjllurgrayns`.
