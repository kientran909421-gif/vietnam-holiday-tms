# REGRESSION TEST REPORT — VIETNAM HOLIDAY TMS

- **Ngày kiểm thử:** 2026-12-28
- **Commit kiểm thử:** `1c3a517` (branch `main`)
- **Môi trường:** Local workspace `c:\Projects\VietNam Holiday`
- **Cảnh báo môi trường Test/Staging:** **KHÔNG CÓ MÔI TRƯỜNG TEST/STAGING ĐỘC LẬP.** File `.env` hiện tại trỏ thẳng tới cơ sở dữ liệu **Production Supabase** (`aws-0-ap-southeast-1.pooler.supabase.com`). Tuân thủ nguyên tắc an toàn tuyệt đối, toàn bộ các ca kiểm thử ghi/xóa/đồng thời (mutation/concurrency) trực tiếp lên DB **KHÔNG ĐƯỢC CHẠY TRÊN PRODUCTION** và được đánh dấu `BLOCKED` (hoặc `FAIL` nếu lỗi đã được chứng minh chắc chắn qua kiểm tra mã nguồn tĩnh hoặc kiểm thử độc lập).

---

## 1. KẾT QUẢ KIỂM TRA BUILD & CÔNG CỤ TỰ ĐỘNG

| Test ID | Hạng mục | Lệnh thực thi | Kết quả thực tế | Trạng thái | Mức độ |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **BLD-01** | TypeScript Check | `npm.cmd run typecheck` (`tsc --noEmit`) | Exit code `0`, 0 lỗi kiểu dữ liệu | **PASS** | — |
| **BLD-02** | ESLint | `npm.cmd run lint` (`next lint`) | Exit code `1` — ESLint chưa cấu hình, hiện prompt tương tác chọn config | **FAIL** | **MEDIUM** |
| **BLD-03** | Production Build | `npm.cmd run build` (`prisma generate && next build`) | Exit code `0`, 45/45 routes build thành công, nhưng phát sinh cảnh báo Edge Runtime kéo `@prisma/client` vào Middleware (tăng từ 39.9 kB lên 112 kB) | **PASS (WITH WARNINGS)** | **MEDIUM** |
| **BLD-04** | Unit Test Suite | Kiểm tra `package.json` | Không có script `test` / Jest / Vitest nào được cài đặt | **NOT TESTED** | **HIGH** |
| **BLD-05** | Integration / Regression Suite | Kiểm tra `package.json` | Không có bộ test tự động integration/E2E | **NOT TESTED** | **HIGH** |

---

## 2. KẾT QUẢ KIỂM THỬ THỰC THI ĐỘC LẬP (IN-MEMORY, KHÔNG ĐỤNG DB)

| Test ID | Nội dung | Điều kiện đầu vào | Kết quả mong đợi | Kết quả thực tế | Trạng thái | Mức độ |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **UNIT-01** | `calculateQuotationPricing` (MARKUP + FOC 15+1 + USD) | `PER_GROUP` 10tr + `PER_PAX` 1tr × 16 pax, Markup 20%, rate 25,000 | Total cost 26tr, Sell 31.2tr (1,248 USD), Per paying pax 83.2 USD, Profit 5.2tr | Khớp chính xác: `totalCostVnd: 26000000`, `totalSellOriginal: 1248`, `sellPricePerPaxOriginal: 83.2`, `estimatedProfitVnd: 5200000` | **PASS** | — |
| **UNIT-02** | `calculateQuotationPricing` (MARGIN 20%) | `PER_GROUP` 10tr, 10 pax, Margin 20%, VND | Sell = `10tr / 0.8 = 12.5tr`, Profit = `2.5tr` | Khớp chính xác: `totalSellVnd: 12500000`, `estimatedProfitVnd: 2500000` | **PASS** | — |
| **UNIT-03** | `generateCode("BK")` độ duy nhất trên 10,000 mã | Sinh 10,000 mã liên tiếp qua `tsx` | 10,000 mã duy nhất, hoặc có cơ chế retry khi trùng `P2002` | Chỉ có **9,993/10,000** mã duy nhất (**7 lần trùng mã**) và không có cơ chế retry khi trùng `Unique constraint` | **FAIL** | **HIGH** |

---

## 3. MA TRẬN KIỂM THỬ HỒI QUY (REGRESSION MATRIX)

| Test ID | Phân hệ | Nội dung kiểm thử | Kết quả thực tế / Bằng chứng | Trạng thái | Mức độ |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **REG-SEC-01** | Bảo mật | `assertDepartureOpsScope` khi `departure.opsStaffId = null` | `scope-guard.ts#L57-L67`: điều kiện `if (departureOpsStaffId && ...)` bỏ qua hoàn toàn khi `opsStaffId` là `null` (mọi Departure tạo từ Convert Quotation đều có `opsStaffId = null`) → `OPS_STAFF` sửa được đoàn chưa gán | **FAIL** | **CRITICAL** |
| **REG-SEC-02** | Bảo mật | `PATCH /api/service-orders` kiểm tra quyền `GUIDE` & `DataScope` | `service-orders/route.ts#L121-L148`: không gọi `assertDepartureOpsScope` → `GUIDE` và `OPS_STAFF` sửa được mọi `ServiceOrder` toàn công ty | **FAIL** | **CRITICAL** |
| **REG-SEC-03** | Bảo mật | `GET /api/search` kiểm tra `DataScope` (`DEPARTMENT` & `ASSIGNED`) | `search/route.ts#L31-L97`: chỉ lọc `OWN` và `GUIDE`; `SALES_MGR` (`DEPARTMENT`) và `OPS_STAFF` (`ASSIGNED`) thấy toàn bộ dữ liệu công ty; thiếu tìm Báo giá & Nhà cung cấp | **FAIL** | **HIGH** |
| **REG-SEC-04** | Bảo mật | `GET /api/reports/analytics` phân quyền `reports:export` & `DataScope` | `reports/analytics/route.ts#L18-L55`: đã check `reports:export` & sanitize CSV, nhưng truy vấn `expenses` (dòng 50–55) **không lọc `DataScope`** → rò rỉ chi phí toàn công ty cho `DEPARTMENT`/`OWN` | **FAIL** | **HIGH** |
| **REG-SEC-05** | Bảo mật | `rate-limit.ts` xử lý lỗi DB & IP `unknown` | `rate-limit.ts#L15-L27`: nếu `ipAddress = "unknown"`, 8 lần sai từ 1 người khóa toàn bộ user khác (DoS); lỗi DB bị `catch` im lặng fail-open không log | **FAIL** | **MEDIUM** |
| **REG-FIN-01** | Tài chính | Hủy `ServiceOrder` có xóa/hủy `Expense(PLANNED)` không | `service-orders/route.ts#L121-L148`: đổi `ServiceOrder.status = CANCELLED` không xóa/hủy `Expense(PLANNED)` liên kết → tồn tại chi phí dự toán ma | **FAIL** | **HIGH** |
| **REG-FIN-02** | Tài chính | Nhân đôi `PLANNED` khi `QuotationItem` có sẵn `supplierId` | `service-orders/route.ts#L78-L86`: chỉ xóa `Expense(PLANNED)` nơi `supplierId: null`. Nếu `QuotationItem` đã gán `supplierId`, tạo `ServiceOrder` vẫn gây nhân đôi chi phí dự toán | **FAIL** | **HIGH** |
| **REG-FIN-03** | Tài chính | Convert Quotation đồng thời (2 request cùng lúc) | `quotations/[id]/convert/route.ts#L22-L62`: đọc `quotation` ngoài `$transaction`, không `FOR UPDATE` → request thứ 2 chạy tạo Departure rồi crash 500 ở unique constraint thay vì trả 409 sạch | **FAIL** | **HIGH** |
| **REG-FIN-04** | Tài chính | Hủy Booking đồng thời (2 request cùng lúc) & mở lại Booking đã hủy | `bookings/[id]/route.ts#L153-L216`: đọc `existing` ngoài `$transaction`, không `FOR UPDATE` → 2 request hủy đồng thời trừ `bookedPax` 2 lần và tạo **2 phiếu hoàn tiền (Double Refund)** | **FAIL** | **CRITICAL** |
| **REG-FIN-05** | Tài chính | Ghi nhận Thanh toán trùng request (Double-click / Retry) | `finance/payments/route.ts`: đã có `SELECT FOR UPDATE` chống Lost Update và chặn vượt tổng tiền, nhưng **thiếu `idempotencyKey`** → bấm nộp cọc 2 lần liên tiếp tạo 2 phiếu thu trùng nhau | **FAIL** | **HIGH** |
| **REG-FIN-06** | Tài chính | `GET /api/finance/overview` lọc ngày/tháng/năm, AP theo mảng, booking hủy | `finance/overview/route.ts`: thiếu filter `from`/`to`; `settlements` không loại `CANCELLED`/`REFUNDED` booking (dòng 135); `supplierPayable` không lọc theo `businessLine` (dòng 119, 185); không trừ `refunds` | **FAIL** | **HIGH** |
| **REG-OPS-01** | Vận hành | In PDF (Print CSS) nhiều trang / bảng dài | `globals.css#L64-L74`: Modal in dùng `max-h-[90vh] overflow-y-auto` (trong `modal.tsx#L38`) làm **cắt cụt nội dung từ trang 2 trở đi**, thiếu `@page { size: A4 }`, thiếu `thead { display: table-header-group }` | **FAIL** | **MEDIUM** |
| **REG-LIVE-01** | E2E Live | Thực thi live API tests (IDOR, Concurrency, ACID rollback) | Bị chặn do không có môi trường test/staging tách khỏi Production Supabase | **BLOCKED** | **HIGH** |
