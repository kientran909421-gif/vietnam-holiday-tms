# PRODUCTION DATABASE SAFETY AUDIT — VIETNAM HOLIDAY TMS

- **Database đối tượng:** Supabase `dedsraildjllurgrayns` (Singapore `ap-southeast-1`).
- **Xác nhận cô lập:** Không có bất kỳ cấu hình, biến môi trường hay chuỗi kết nối nào trong repository trỏ tới project Supabase của Hoàng Linh.

---

## 1. TRẠNG THÁI MIGRATION & RÀNG BUỘC TRÊN PRODUCTION

| Migration / File | Trạng thái trên Production DB | Chứa DROP / TRUNCATE / DELETE hàng loạt? |
| :--- | :---: | :--- |
| `prisma/schema.prisma` (45+ bảng cơ sở) | **ĐÃ ÁP DỤNG** (trừ 3 cột mới trên `payments`) | Không |
| `001_exclusion_constraints.sql` (`btree_gist` HDV/Xe + `chk_departure_*`) | **ĐÃ ÁP DỤNG** *(đã xác minh qua `pg_constraint`)* | Không (chỉ `DROP CONSTRAINT IF EXISTS` rồi `ADD CONSTRAINT`) |
| `002_rls_and_security.sql` (4 triggers bất biến) | **ĐÃ ÁP DỤNG** *(đã xác minh qua `information_schema.triggers`)* | Không |
| `003_payment_idempotency_and_sequences.sql` | **CHƯA ÁP DỤNG** *(xác minh `cols = []`, `seqs = []`)* | Không — chỉ `ADD COLUMN IF NOT EXISTS`, `UPDATE` backfill an toàn, `CREATE UNIQUE INDEX`, `ADD CONSTRAINT`, `CREATE SEQUENCE` |

---

## 2. ĐÁNH GIÁ RỦI RO TỪNG NHÓM KIỂM THỬ (SAFE / CONDITIONAL / BLOCKED)

| Nhóm kiểm thử | Phân loại | Phân tích rủi ro & Điều kiện bắt buộc |
| :--- | :---: | :--- |
| **1. Kiểm thử Read-Only (Dashboard, Reports, Global Search, DataScope GET)** | **SAFE** | Không ghi dữ liệu, không ảnh hưởng schema. Không gửi email/thông báo thật. |
| **2. Kiểm thử RBAC & IDOR (403 Forbidden trên tài khoản test)** | **CONDITIONAL** | Yêu cầu đã đồng bộ `role_permissions` của `GUIDE` và tạo bộ tài khoản `qa.*@test.vietnamholiday.vn`. Lưu ý: mỗi lần test 403 sẽ ghi 1 dòng bất biến vào `audit_logs`. |
| **3. Kiểm thử Booking Cancellation (đơn & 2 request song song)** | **CONDITIONAL** | Chỉ chạy trên Booking gắn tiền tố `QA_TEST_` sau khi backup DB. Không chạy trên dữ liệu demo hiện có. Dữ liệu `Refund` & `BookingStatusHistory` sinh ra sẽ không thể xóa bằng `DELETE` thông thường do trigger. |
| **4. Kiểm thử Payment Idempotency (2 request cùng key)** | **CONDITIONAL** | **Bắt buộc đã áp dụng Migration 003** trước khi chạy. Hệ thống không kết nối cổng thanh toán/ngân hàng thật nên không phát sinh giao dịch tiền thật. |
| **5. Kiểm thử Quotation Convert Concurrency (2 request song song)** | **CONDITIONAL** | Chạy tối đa 2–5 request song song trên 1 Quotation `QA_TEST_` (không chạy stress test). |
| **6. Kiểm thử ServiceOrder & Planned/Actual Expense** | **CONDITIONAL** | Chạy trên Departure `QA_TEST_` chưa khóa sổ. |
| **7. Kiểm thử Migration 003 lần đầu** | **CONDITIONAL** | Chỉ thực hiện sau khi chạy `pg_dump` backup đầy đủ và xác minh pre-flight query trả về 0 dòng âm. |
| **8. Stress Test / High-Concurrency Load Test (hàng trăm request/giây)** | **BLOCKED** | Không được chạy trên Supabase Production (nguy cơ cạn connection pool PgBouncer, khóa bảng, phình `audit_logs`). Bắt buộc chạy ở môi trường Test/Staging riêng. |
| **9. Tự động xóa dữ liệu test bằng `DELETE` / `TRUNCATE` / `prisma migrate reset`** | **BLOCKED** | Bị chặn bởi triggers bất biến (`trg_audit_logs_immutable`, `trg_prevent_paid_booking_delete`) và tiềm ẩn rủi ro xóa nhầm tài khoản quản trị. Làm sạch chỉ được phép thực hiện qua **Restore Backup sạch** trước Go-Live. |
| **10. Kiểm thử xóa / sửa tài khoản quản trị hiện có (`admin@vietnamholiday.vn`)** | **BLOCKED** | Tuyệt đối không tác động vào tài khoản quản trị hiện tại. |

---

## 3. PHƯƠNG ÁN BACKUP, KHÔI PHỤC & BẢO VỆ RESET

1. **Backup trước kiểm thử (Bắt buộc):**
   - **Cách A (Supabase Dashboard):** Vào *Database → Backups* tải/tạo bản sao lưu trước khi áp dụng Migration 003.
   - **Cách B (PostgreSQL `pg_dump` qua `DIRECT_URL` cổng 5432):**
     ```powershell
     pg_dump "$DIRECT_URL" --format=custom --no-owner --no-acl -f "backup_pre_qa_20261228.dump"
     ```
2. **Khôi phục sau khi kết thúc kiểm thử (Pre-Go-Live Clean Slate):**
   - Dùng `pg_restore` từ bản backup sạch (hoặc chạy Migration 003 trên bản sạch đã restore rồi nạp lại chỉ dữ liệu danh mục chuẩn `seed.ts` + `seed-rbac.ts`, không nạp `seed-demo.ts`).
3. **Lỗ hổng bảo vệ `prisma migrate reset`:**
   - Hiện tại `package.json` và Supabase **không có cơ chế chặn tự động** nếu developer gõ nhầm `npx prisma migrate reset` trên terminal có `.env` Production. Khuyến nghị: không lưu `DIRECT_URL` Production thường trực trong `.env` sau khi Go-Live, và chỉ cấp quyền `migrations` cho tài khoản DBA riêng.
4. **Xác nhận kênh bên ngoài:**
   - Rà soát mã nguồn xác nhận **KHÔNG có tích hợp Email SMTP, Zalo OA, WhatsApp, Telegram hay Payment Gateway thật** → kiểm thử sẽ **không** gửi email/thông báo thật cho khách và **không** phát sinh giao dịch ngân hàng thật.
