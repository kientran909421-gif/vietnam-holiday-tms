# VietNam Holiday — Enterprise Tour Management System (TMS)

Hệ thống ERP/TMS quản trị toàn bộ vòng đời kinh doanh & điều hành tour du lịch cho **VietNam Holiday** (quản lý hợp nhất **Domestic Tour** và **Inbound Tour** trên một cơ sở dữ liệu PostgreSQL duy nhất).

## Kiến trúc công nghệ
- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons, TanStack Table, Recharts, next-themes.
- **Backend & ORM:** Next.js Route Handlers, Prisma ORM, PostgreSQL 16+, Zod Validation.
- **Security:** JWT HttpOnly Session (`jose`), Password Hashing (`bcryptjs`), Backend-enforced RBAC (9 vai trò × 15 module + Data Scope), Immutable Audit Logs.

## Hướng dẫn cài đặt & triển khai Production

1. **Cài đặt thư viện:**
   ```bash
   npm install
   ```

2. **Cấu hình biến môi trường:**
   Sao chép `.env.example` thành `.env` và điền `DATABASE_URL`, `DIRECT_URL` (PostgreSQL 16+ hoặc Supabase), `AUTH_SECRET` (chuỗi ngẫu nhiên từ 32 ký tự) và `SEED_ADMIN_PASSWORD`.

3. **Khởi tạo database trống:**
   ```bash
   npm run db:generate
   npm run db:push
   ```
   Sau đó chạy lần lượt từng file `001` đến `007` trong `prisma/migrations_manual/`:
   ```bash
   npx prisma db execute --schema prisma/schema.prisma --file prisma/migrations_manual/001_exclusion_constraints.sql
   ```
   Các file này tạo ràng buộc chống trùng lịch HDV và xe, bật RLS cho mọi bảng, chống ghi trùng phiếu thu và thêm phần trả tiền nhà cung cấp.

   Với database đang có dữ liệu, chỉ chạy các file chưa áp dụng. File `006` và `007` phải chạy **trước** khi triển khai phiên bản mã nguồn này.

4. **Tạo danh mục, Super Admin và phân quyền:**
   ```bash
   npm run db:seed
   npm run db:seed:rbac
   ```
   - Không có mật khẩu mặc định. Super Admin đầu tiên dùng `SEED_ADMIN_EMAIL` và `SEED_ADMIN_PASSWORD` trong `.env`.
   - Phân quyền chỉ đọc từ database, nên bắt buộc chạy `db:seed:rbac`. Lệnh này giữ các quyền đã sửa trong app. Thêm `-- --reset` để đưa về mặc định.
   - Dữ liệu mẫu (`npx tsx prisma/seed-demo.ts`, `npm run db:seed:rbac -- --demo`) chỉ chạy được trên database ở máy này.

5. **Kiểm tra chất lượng & Chạy Production:**
   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run test:integration
   npm run build
   npm run start
   ```

   `test:integration` ghi dữ liệu thử, nên chỉ nhận `TEST_DATABASE_URL` trỏ tới database trên máy này và có chữ `test` trong tên.

## Chiến lược sao lưu & vận hành (Backup & Ops)
- Kích hoạt Automated Daily Snapshot + Point-in-Time Recovery (PITR) trên PostgreSQL/Supabase.
- Toàn bộ bảng tài chính (`payments`, `refunds`, `expenses`, `audit_logs`, `booking_status_history`) áp dụng cơ chế bất biến / không xóa vật lý.
- Chuyến tour sau khi chốt sổ quyết toán (`isLocked = true`) tự động khóa mọi chỉnh sửa điều phối và chi phí.

## Tính năng hiện có
- **Bán hàng:** khách hàng (báo trùng số điện thoại, email), đại lý B2B, sản phẩm tour có phiên bản lịch trình, báo giá đa tiền tệ có duyệt, chuyển báo giá thành booking, vòng đời booking.
- **Điều hành:** chuyến khởi hành, phân công HDV và xe (chống trùng lịch, kiểm tra sức chứa), đặt dịch vụ, lệnh điều hành, giao việc.
- **Tài chính:** phiếu thu và hủy phiếu thu, công nợ khách, chi phí, trả nhà cung cấp, hoàn tiền, tạm ứng HDV, tỷ giá, chốt sổ và mở khóa sổ.
- **Hồ sơ đoàn** (mở từ mã đoàn ở trang Điều hành): việc còn thiếu, chuyến bay, chương trình từng ngày, dịch vụ do công ty hay HDV trả, khách và chia phòng (dán từ Excel), quyết toán theo 5 nhóm chi phí, tiền tip và thu khác, tạm ứng và hoàn ứng HDV, hóa đơn đầu vào.
- **In giấy tờ:** 14 mẫu của đoàn (bảng điều tour, lệnh điều tour, hợp đồng HDV, 團體合約書, quyết toán...) và 團體報價單 cho đại lý. Tên, địa chỉ, giấy phép công ty nhập ở trang Cài đặt.
- **Quản trị:** tài khoản, 9 vai trò, ma trận phân quyền, nhật ký, đổi mật khẩu, thông báo, báo cáo.

## Chưa có
Database đã có bảng nhưng app chưa có màn hình cho: khách tiềm năng (leads), nhật ký chăm sóc khách, sự cố tour, bảng giá nhà cung cấp.

Chưa có: xuất Excel, hóa đơn đầu ra, nhập kết quả phiếu ý kiến khách, bảng giá tour tự chọn cho đại lý.
