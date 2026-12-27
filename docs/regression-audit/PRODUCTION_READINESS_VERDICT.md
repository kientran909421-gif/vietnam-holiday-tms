# PRODUCTION READINESS VERDICT — VIETNAM HOLIDAY TMS

## KẾT LUẬN CHÍNH THỨC

# 🔴 NOT READY - CRITICAL ISSUES

---

## 1. CĂN CỨ RA QUYẾT ĐỊNH

Hệ thống **CHƯA ĐẠT ĐIỀU KIỆN** để đưa vào vận hành thử nghiệm có kiểm soát (Controlled Pilot) hoặc Production chính thức với dữ liệu tài chính thật, dựa trên 3 lý do thực chứng:

1. **Còn 3 lỗi CRITICAL chưa khắc phục:**
   - **BUG-01:** `OPS_STAFF` (scope `ASSIGNED`) vượt qua kiểm tra `assertDepartureOpsScope` trên mọi chuyến khởi hành chưa gán nhân viên (`opsStaffId = null`).
   - **BUG-02:** `GUIDE` và `OPS_STAFF` có thể gọi `PATCH /api/service-orders` sửa đơn đặt dịch vụ NCC của toàn công ty (IDOR + leo thang quyền).
   - **BUG-03:** Hủy Booking đồng thời không khóa dòng `SELECT FOR UPDATE` trong transaction, có nguy cơ trừ `bookedPax` 2 lần và **tạo 2 phiếu hoàn tiền (Double Refund)**.
2. **Còn 10 lỗi HIGH ảnh hưởng trực tiếp tới số liệu tài chính, bảo mật và tính ổn định:**
   - Thiếu `idempotencyKey` khi ghi nhận thanh toán (nguy cơ thu trùng 2 lần).
   - `GET /api/finance/overview` tính cả Booking đã hủy vào doanh thu Quyết toán, thiếu lọc ngày/tháng/năm, AP không lọc theo mảng Domestic/Inbound, chưa trừ Hoàn tiền (`Refund`).
   - Hủy `ServiceOrder` để lại chi phí dự toán ma; `QuotationItem` có sẵn `supplierId` vẫn gây nhân đôi chi phí dự toán.
   - `generateCode()` đã chứng minh trùng **7/10,000 mã** trong thử nghiệm thực tế và không có retry.
   - Global Search (`/api/search`) và Báo cáo (`/api/reports/analytics`) còn rò rỉ dữ liệu ngoài `DEPARTMENT`/`ASSIGNED`.
   - Rate Limiter có nguy cơ tự khóa toàn hệ thống (DoS) nếu IP là `"unknown"`.
3. **Thiếu hạ tầng kiểm thử bắt buộc:**
   - Chưa có cơ sở dữ liệu Test/Staging độc lập (mọi test live mutation trên DB đều bị `BLOCKED`).
   - `npm run lint` đang FAIL (exit code 1) và chưa có bộ Unit/Integration test tự động.

---

## 2. ĐIỀU KIỆN ĐỂ ĐẠT `READY FOR CONTROLLED PILOT` (GO-LIVE GATES)

Chỉ được chuyển trạng thái sang **READY FOR CONTROLLED PILOT** sau khi hoàn tất đủ 5 tiêu chí sau:

1. **Vá sạch 100% lỗi CRITICAL (BUG-01 → BUG-03)** và toàn bộ lỗi **HIGH về tài chính & bảo mật (BUG-04 → BUG-12)**.
2. **Thiết lập 1 database Staging/Test riêng biệt** (ví dụ Supabase branch hoặc PostgreSQL Docker local) để chạy thực tế các bài kiểm thử IDOR, Concurrency (`Promise.all` cho Payment / Cancel / Convert) và Rollback.
3. **Bổ sung bộ kiểm thử tự động (Vitest)** tối thiểu cho: `scope-guard`, `calculateQuotationPricing`, `generateCode`, state machine chuyển trạng thái Booking/Quotation, và `sanitizeCsvCell`.
4. **Cấu hình ESLint sạch** (`npm run lint` exit code `0`) và tách Edge JWT khỏi Prisma để Edge Middleware không còn cảnh báo.
5. **Chạy lại Regression Testing trên Staging** với 0 lỗi CRITICAL, 0 lỗi HIGH và 100% test case tài chính/bảo mật đạt **PASS thực chứng**.

---

## 3. TRẠNG THÁI DỪNG CHỜ PHÊ DUYỆT

Tuân thủ chỉ đạo kiểm thử: **chưa chỉnh sửa bất kỳ file source code hay dữ liệu nào, chưa chạy migration, chưa deploy, chưa push GitHub.**
Đang chờ anh/chị phê duyệt kế hoạch xử lý danh sách 20 lỗi trong [REMAINING_BUGS.md](file:///c:/Projects/VietNam%20Holiday/docs/regression-audit/REMAINING_BUGS.md) trước khi bắt đầu sửa code.
