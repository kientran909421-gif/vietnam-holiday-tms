# MIGRATION 003 — LAST READ-ONLY VALIDATION

- **Database đối tượng:** Supabase Production `dedsraildjllurgrayns` (PostgreSQL 16)
- **Chế độ kiểm định:** **100% READ-ONLY** (`SELECT` catalog & aggregate, 0 DDL/DML, 0 sửa DB/code, 0 deploy/push).

---

## 1. KIỂM TRA `chk_booking_non_negative_amounts` (BOOKING CHECK CONSTRAINT)

### A. Hiện trạng trên `dedsraildjllurgrayns`
- Truy vấn `pg_constraint` cho `public.bookings` trả về **0 dòng** (`chk_booking_non_negative_amounts` **chưa tồn tại** trên Production).

### B. Đánh giá nhược điểm của kiểm tra `LIKE` hiện tại trong `MIGRATION_003_FINAL.sql`
Trong `MIGRATION_003_FINAL.sql` (nhánh `IF FOUND`), biểu thức hiện tại đang viết:
```sql
IF v_condef NOT LIKE '%total_amount_original >= (0)::numeric%'
   OR v_condef NOT LIKE '%paid_amount_original >= (0)::numeric%'
   OR v_condef NOT LIKE '%balance_due_original >= (0)::numeric%' THEN
```
- **Lỗ hổng logic:** Kiểm tra 3 chuỗi con `LIKE` riêng lẻ **KHÔNG chứng minh được tương đương logic `AND`**. Một constraint sai hoàn toàn như:
  - `CHECK (((total_amount_original >= (0)::numeric) OR (paid_amount_original >= (0)::numeric) OR (balance_due_original >= (0)::numeric)))` *(dùng `OR`)*
  - hoặc `CHECK ((NOT ((total_amount_original >= (0)::numeric) AND ...)))` *(phủ định `NOT`)*
  vẫn sẽ **vượt qua sai lệch** cả 3 điều kiện `LIKE`!

### C. Cách kiểm tra chính xác toàn bộ biểu thức `CHECK` trên PostgreSQL 16 Catalog
PostgreSQL 16 chuẩn hóa đầu ra của `pg_get_constraintdef(oid)` thành chuỗi canonical duy nhất:
```text
CHECK (((total_amount_original >= (0)::numeric) AND (paid_amount_original >= (0)::numeric) AND (balance_due_original >= (0)::numeric)))
```
Do đó, cách kiểm tra chính xác phải xác minh **đồng thời 3 thuộc tính trong `pg_constraint`**:
1. `contype = 'c'` (CHECK constraint)
2. `convalidated = true` (đã được PostgreSQL validate, không phải `NOT VALID`)
3. So khớp **toàn bộ biểu thức chuẩn hóa** (không dùng `LIKE '%...%'` từng vế):

```sql
SELECT
  contype,
  convalidated,
  pg_get_constraintdef(oid) AS condef
INTO v_con
FROM pg_constraint
WHERE conrelid = 'public.bookings'::regclass
  AND conname = 'chk_booking_non_negative_amounts';

IF FOUND THEN
  IF v_con.contype <> 'c'
     OR v_con.convalidated IS DISTINCT FROM TRUE
     OR regexp_replace(btrim(v_con.condef), '\s+', ' ', 'g') <>
        'CHECK (((total_amount_original >= (0)::numeric) AND (paid_amount_original >= (0)::numeric) AND (balance_due_original >= (0)::numeric)))'
  THEN
    RAISE EXCEPTION 'Migration 003 aborted: Existing constraint chk_booking_non_negative_amounts mismatch (contype=%, validated=%, def=%).',
      v_con.contype, v_con.convalidated, v_con.condef;
  END IF;
END IF;
```

---

## 2. KẾT QUẢ READ-ONLY CATALOG QUERY TRÊN PRODUCTION (`dedsraildjllurgrayns`)

### A. Định nghĩa thực tế của 2 cột nguồn trên `public.payments`

| `column_name` | `data_type` | `numeric_precision` | `numeric_scale` | `is_nullable` | `column_default` | Khớp `prisma/schema.prisma`? |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `bank_fee_original` | `numeric` | `18` | `2` | `NO` | `0` | **KHỚP 100%** |
| `exchange_rate` | `numeric` | `18` | `6` | `NO` | `1` | **KHỚP 100%** |

### B. Thống kê dữ liệu thực tế trên `public.payments`

| Chỉ số kiểm tra | Giá trị thực tế | Kết luận |
| :--- | :---: | :---: |
| `COUNT(*)` tổng số dòng `payments` | `2` | Sạch |
| `COUNT(*)` `bank_fee_original IS NULL` | `0` | Hợp lệ (`NOT NULL`) |
| `COUNT(*)` `exchange_rate IS NULL` | `0` | Hợp lệ (`NOT NULL`) |
| `COUNT(*)` `bank_fee_original < 0` | `0` | Hợp lệ |
| `COUNT(*)` `exchange_rate <= 0` | `0` | Hợp lệ |

---

## 3. KẾT LUẬN CUỐI CÙNG

# 🟢 GO (CHO LẦN CHẠY HIỆN TẠI TRÊN `dedsraildjllurgrayns`)

**Lý do cụ thể:**
1. **Dữ liệu & Catalog `payments` sạch 100%:** Cả `bank_fee_original` (`numeric(18,2) NOT NULL DEFAULT 0`) và `exchange_rate` (`numeric(18,6) NOT NULL DEFAULT 1`) đều khớp tuyệt đối `prisma/schema.prisma`, có **0 dòng NULL**, **0 dòng âm**, **0 dòng `exchange_rate <= 0`**.
2. **An toàn khi chạy trên `dedsraildjllurgrayns`:** Constraint `chk_booking_non_negative_amounts` **chưa tồn tại** (`0` dòng trong `pg_constraint`), nên nhánh `ELSE` sẽ chạy và tạo đúng biểu thức `AND` toàn phần.
3. **Khuyến nghị hoàn thiện trước khi tái sử dụng cho môi trường khác:** Nên thay thế 3 dòng `NOT LIKE` trong nhánh `IF FOUND` của `MIGRATION_003_FINAL.sql` bằng biểu thức so khớp toàn phần `contype = 'c' AND convalidated = TRUE AND regexp_replace(...) = 'CHECK (...)'` ở Mục 1C nếu muốn script đạt chuẩn idempotent tuyệt đối trên mọi môi trường đã có constraint từ trước.
