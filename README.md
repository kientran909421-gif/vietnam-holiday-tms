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
   Sao chép `.env.example` thành `.env` và điền `DATABASE_URL`, `DIRECT_URL` (PostgreSQL 16+ hoặc Supabase) và `AUTH_SECRET` (chuỗi ngẫu nhiên >= 64 ký tự).

3. **Khởi tạo Database & Ràng buộc nghiệp vụ PostgreSQL:**
   ```bash
   npm run db:generate
   npm run db:push
   ```
   Sau khi push schema, chạy file `prisma/migrations_manual/001_exclusion_constraints.sql` trên PostgreSQL để kích hoạt ràng buộc `btree_gist` chống trùng lịch Hướng dẫn viên & Phương tiện và kiểm tra sức chứa Departure ở tầng cơ sở dữ liệu.

4. **Seed dữ liệu danh mục chuẩn & tài khoản Super Admin:**
   ```bash
   npm run db:seed
   ```
   - Tài khoản mặc định: `admin@vietnamholiday.vn` / `Admin@2026!` *(đổi ngay khi đưa lên production)*.

5. **Kiểm tra chất lượng & Chạy Production:**
   ```bash
   npm run typecheck
   npm run build
   npm run start
   ```

## Chiến lược sao lưu & vận hành (Backup & Ops)
- Kích hoạt Automated Daily Snapshot + Point-in-Time Recovery (PITR) trên PostgreSQL/Supabase.
- Toàn bộ bảng tài chính (`payments`, `refunds`, `expenses`, `audit_logs`, `booking_status_history`) áp dụng cơ chế bất biến / không xóa vật lý.
- Chuyến tour sau khi chốt sổ quyết toán (`isLocked = true`) tự động khóa mọi chỉnh sửa điều phối và chi phí.

## Tiến độ triển khai (Hoàn thành 7/7 Phases)
- [x] **Phase 1 – Product Discovery:** PRD, ERD, Schema 48 bảng, RBAC Matrix, Gap Analysis & Roadmap.
- [x] **Phase 2 – Foundation:** Next.js + TS + Tailwind + Prisma PostgreSQL Schema + Exclusion Constraints + Auth/RBAC + Design System + App Shell + Executive Dashboard.
- [x] **Phase 3 – Sales Core:** CRM (phát hiện trùng lặp), Travel Agents B2B, Tour Products (versioning + clone), Quotation Builder (Cost Calculator + FOC + Markup/Margin + Multi-currency + PDF + 1-Click Convert), Booking Lifecycle (10 trạng thái + khóa xóa booking đã thu tiền).
- [x] **Phase 4 – Operation Core:** Tour Control Center, Operation Sheet PDF, Guide & Vehicle Management (chống trùng lịch & kiểm tra sức chứa), Suppliers, Service Orders (tự sinh chi phí dự kiến), HR & Operation Tasks.
- [x] **Phase 5 – Financial Core:** Multi-currency Payments (ACID transaction + tính chênh lệch tỷ giá FX), Planned vs Actual Expenses, AR/AP, và Khóa sổ Quyết toán Tour.
- [x] **Phase 6 – Reporting & Automation:** Analytics & Biểu đồ Recharts, Xuất Excel (CSV UTF-8) & In PDF, Document Management API, Notification API.
- [x] **Phase 7 – Testing & Production:** Kiểm thử TypeScript, Build Production sạch toàn bộ routes & tài liệu vận hành.
