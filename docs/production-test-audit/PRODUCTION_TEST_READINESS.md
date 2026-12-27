# PRODUCTION TEST READINESS — VIETNAM HOLIDAY TMS

- **Ngày kiểm định:** 2026-12-28
- **Phạm vi:** Đánh giá khả năng sử dụng trực tiếp Supabase Production (`dedsraildjllurgrayns`) làm môi trường kiểm thử trước Go-Live.
- **Xác nhận an toàn:** Toàn bộ đánh giá chỉ dùng thao tác đọc (Read-Only). Tuyệt đối không truy cập project Supabase của Hoàng Linh, không ghi dữ liệu, không chạy migration, không deploy và không push GitHub.

---

## 1. KẾT QUẢ AUDIT CẤU HÌNH HỆ THỐNG (GIAI ĐOẠN 1)

| Hạng mục | Hiện trạng xác minh thực tế |
| :--- | :--- |
| **`DATABASE_URL`** | `postgresql://postgres.dedsraildjllurgrayns:***@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true` *(Transaction Pooler)* |
| **`DIRECT_URL`** | `postgresql://postgres.dedsraildjllurgrayns:***@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` *(Direct/Session)* |
| **Supabase Project** | `dedsraildjllurgrayns` (Region `ap-southeast-1`, Singapore). Chỉ chứa dữ liệu demo: `users: 6`, `customers: 3`, `tours: 6`, `quotations: 1`, `bookings: 3`, `departures: 3`, `payments: 2`, `expenses: 3`, `audit_logs: 20`. **Chưa có dữ liệu kinh doanh thật.** |
| **Vercel Project** | `vietnam-holiday-tms` (`prj_zWj1M9CcifsGUyGjJvMMIInd4Q6d`, region `sin1`, public URL `https://vietnam-holiday-tms.vercel.app`). Đang chạy commit `1c3a517` (chưa deploy 20 bản vá local). |
| **Git & GitHub** | Local branch `main` tại `1c3a517` kèm các bản vá chưa commit. `git remote -v` hiện **rỗng** (chưa cấu hình GitHub remote trong clone local). Workflow `.github/workflows/ci.yml` chỉ chạy CI verification (không auto-deploy Production). |
| **Prisma Schema vs DB** | **CÓ SCHEMA DRIFT:** `prisma/schema.prisma` đã có 3 cột mới (`payments.bank_fee_vnd`, `payments.idempotency_key`, `payments.payload_hash`) nhưng Production DB **chưa có** (Migration `003` chưa chạy). |
| **RBAC DB Drift** | Bảng `role_permissions` trên Production cho vai trò `GUIDE` **vẫn còn `operations:edit` và `finance:create`**, chưa đồng bộ với bản vá mới trong `src/lib/auth/rbac.ts`. |
| **API có khả năng ghi (19 endpoints)** | `/api/auth/login`, `/api/auth/logout`, `/api/customers`, `/api/agents`, `/api/tours`, `/api/tours/[id]/clone`, `/api/quotations`, `/api/quotations/[id]/approve`, `/api/quotations/[id]/convert`, `/api/bookings`, `/api/bookings/[id]` (PATCH/DELETE), `/api/bookings/[id]/passengers`, `/api/operations/assignments`, `/api/operations/departures/[id]/status`, `/api/service-orders` (POST/PATCH), `/api/guides`, `/api/vehicles`, `/api/suppliers`, `/api/tasks`, `/api/finance/payments`, `/api/finance/expenses`, `/api/finance/settlement`, `/api/documents`, `/api/notifications`, `/api/settings/users`, `/api/settings/roles`. |

---

## 2. TRẠNG THÁI 20 LỖI TRONG DEFECT REGISTER

- **Đã sửa & Unit-Verified (8 lỗi):** `BUG-01`, `BUG-11`, `BUG-12`, `BUG-14`, `BUG-15`, `BUG-16`, `BUG-17`, `BUG-18`, `BUG-19`.
- **Đã sửa mã nguồn nhưng CHƯA kiểm thử live trên DB thực (11 lỗi):** `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`, `BUG-07`, `BUG-08`, `BUG-09`, `BUG-10`, `BUG-13`, `BUG-20`.
- **Cần kiểm thử đồng thời (Concurrency — 4 nhóm):**
  1. `BUG-03`: Hủy đồng thời cùng 1 Booking (`PATCH /api/bookings/[id]`).
  2. `BUG-04`: Thanh toán đồng thời cùng `idempotencyKey` (`POST /api/finance/payments`).
  3. `BUG-08`: Convert đồng thời cùng 1 Quotation (`POST /api/quotations/[id]/convert`).
  4. `BUG-12`: Sinh mã chứng từ đồng thời dưới tải nhẹ (`P2002` retry).

---

## 3. KẾT LUẬN ĐIỀU KIỆN KIỂM THỬ TRỰC TIẾP TRÊN PRODUCTION

- **CÓ ĐIỀU KIỆN (CONDITIONAL YES)** để sử dụng tạm Supabase Production làm **Pre-Launch Controlled Test Environment** *chỉ vì hệ thống chưa Go-Live và chưa có dữ liệu kinh doanh thật*, **VỚI 4 ĐIỀU KIỆN BẮT BUỘC PHẢI ĐÁP ỨNG TRƯỚC:**
  1. Tạo **Manual Backup / pg_dump** của toàn bộ database `dedsraildjllurgrayns` trước khi làm bất kỳ thao tác nào.
  2. Áp dụng có kiểm soát **Migration 003** và đồng bộ `role_permissions` của `GUIDE` **trước** khi chạy bản code mới (tránh crash `column bank_fee_vnd does not exist`).
  3. Toàn bộ dữ liệu test phải gắn tiền tố nhận diện chuẩn (`QA_TEST_`) và dùng tài khoản test riêng (`qa.*@test.vietnamholiday.vn`), không sửa tài khoản quản trị hiện có.
  4. **Không chạy tải đồng thời lớn (load/stress test)** và **chấp nhận kế hoạch làm sạch trước Go-Live** (vì `audit_logs`, `booking_status_history` và `paid bookings` có trigger chống `DELETE` — sau khi test xong cần khôi phục từ backup sạch hoặc reset có chủ đích trước ngày Go-Live chính thức).
