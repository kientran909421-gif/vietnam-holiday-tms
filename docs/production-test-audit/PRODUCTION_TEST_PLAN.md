# PRODUCTION CONTROLLED TEST PLAN (PRE-GO-LIVE)

> [!IMPORTANT]
> Kế hoạch này chỉ được thực thi **sau khi anh/chị phê duyệt**, đã hoàn tất **Backup DB**, và đã chạy **Migration 003 + đồng bộ RBAC**. Không tự động chạy trước khi có xác nhận.

---

## 1. QUY ƯỚC NHẬN DIỆN DỮ LIỆU THỬ NGHIỆM (ISOLATION NAMING)

Để **100% phân biệt dữ liệu test với dữ liệu thật** và dễ kiểm kê/dọn sạch trước Go-Live:
- **Email tài khoản test:** `qa.<role>@test.vietnamholiday.vn` (ví dụ: `qa.sales1@test.vietnamholiday.vn`, `qa.sales2@test.vietnamholiday.vn`, `qa.ops1@test.vietnamholiday.vn`, `qa.ops2@test.vietnamholiday.vn`, `qa.guide@test.vietnamholiday.vn`, `qa.accountant@test.vietnamholiday.vn`, `qa.viewer@test.vietnamholiday.vn`).
- **Tên thực thể (Customer, Agent, Tour, Quotation, Supplier):** Luôn bắt đầu bằng tiền tố **`[QA_TEST]`** (ví dụ: `[QA_TEST] Khách Nội địa A`, `[QA_TEST] Tour Hạ Long 2N1Đ`).
- **Trường `notes` / `referenceNo` / `idempotencyKey`:** Luôn chứa chuỗi **`QA_TEST_20261228`**.
- **Tuyệt đối không dùng** email thật của khách hàng hay tài khoản `admin@vietnamholiday.vn` để chạy bài test hủy/khóa/xóa.

---

## 2. KỊCH BẢN KIỂM THỬ 10 NHÓM NGHIỆP VỤ

| Nhóm | Mục tiêu kiểm thử | Cách thực hiện an toàn (tải tối thiểu) | Tiêu chí PASS |
| :---: | :--- | :--- | :--- |
| **1. Dữ liệu test** | Tạo 1 Tour Domestic, 1 Tour Inbound, 2 Customer, 1 Agent, 1 Supplier, 1 HDV, 1 Xe mang tiền tố `[QA_TEST]` | Tạo qua API/UI sau khi đăng nhập bằng tài khoản `qa.salesmgr` & `qa.opsmgr` | Lưu thành công, mã đúng định dạng 8 ký tự hex (`VH-*-YYYYMM-XXXXXXXX`) |
| **2. Tài khoản 9 vai trò** | Tạo đủ nhóm tài khoản `qa.*@test.vietnamholiday.vn` theo 9 vai trò | Tạo qua `/settings` | Đăng nhập được, sidebar lọc đúng quyền |
| **3. Phân quyền & IDOR** | `qa.sales1` gọi `PATCH /api/bookings/{id_cua_sales2}`; `qa.ops1` gọi `PATCH /api/service-orders` trên đoàn chưa gán (`opsStaffId = null`); `qa.guide` gọi `POST /api/operations/assignments` & `PATCH /api/service-orders`; `qa.viewer` gọi `GET /api/reports/analytics?format=csv` | Gửi 1 request/case bằng cookie của từng vai trò | **100% trả về HTTP `403 Forbidden`** và ghi `ACCESS_DENIED` vào `audit_logs` |
| **4. Booking Cancellation** | Gửi **2 request đồng thời** (`Promise.all`) `PATCH /api/bookings/{id}` `{ status: "CANCELLED" }` trên 1 Booking `[QA_TEST]` đã cọc | Tối đa 2 request song song trên 1 booking test | `Departure.bookedPax` giảm đúng **1 lần**, chỉ tạo đúng **1 `Refund`**, `CustomerReceivable.outstanding = 0`; thử chuyển ngược `CANCELLED → CONFIRMED` trả về **`409 Conflict`** |
| **5. Payment Idempotency** | (a) Gửi 2 request `POST /api/finance/payments` đồng thời cùng `Idempotency-Key: QA_TEST_KEY_01` + cùng payload.<br>(b) Gửi lại cùng key nhưng đổi `originalAmount`.<br>(c) Gửi sai `currencyCode` so với Booking. | Chạy trên 1 Booking `[QA_TEST]` | (a) Chỉ tạo **1 Payment**, request 2 trả `idempotentReplay: true`.<br>(b) Trả **`409 Conflict`**.<br>(c) Trả **`400 Bad Request`**. |
| **6. Quotation Convert Concurrency** | (a) Thử convert báo giá `DRAFT` / `EXPIRED`.<br>(b) Duyệt báo giá (`APPROVED`) rồi gửi **2 request đồng thời** `POST /api/quotations/{id}/convert`. | Tối đa 2 request song song | (a) Trả **`400 Bad Request`**.<br>(b) Tạo duy nhất **1 Booking + 1 Departure**, request 2 trả **`409 Conflict`** (không lỗi 500, không tạo Departure mồ côi). |
| **7. Tài chính & Bank Fee** | Ghi nhận Payment có `bankFeeOriginal > 0`; lọc `/api/finance/overview?from=...&to=...&businessLine=INBOUND` | Kiểm tra JSON trả về | `bankFeeVnd` được tính chính xác; `netCashInVnd = totalCollectedVnd - totalBankFeeVnd - totalRefundedVnd`; Booking `CANCELLED` không xuất hiện trong `settlements.revenueVnd`; `SupplierPayable` chỉ tính đúng mảng Inbound. |
| **8. ServiceOrder & Expense** | Convert Quotation (có `QuotationItem` gắn `supplierId`) → tạo 2 `ServiceOrder` cùng nhóm → hủy 1 `ServiceOrder` | Kiểm tra bảng `expenses` | Dự toán báo giá không bị nhân đôi; hủy 1 `ServiceOrder` chỉ xóa `Expense(PLANNED, UNPAID)` của riêng nó, không ảnh hưởng `ServiceOrder` còn lại hay `Expense(ACTUAL)`. |
| **9. DataScope Search & Analytics** | Đăng nhập `qa.sales1` (`OWN`), `qa.salesmgr` (`DEPARTMENT`), `qa.ops1` (`ASSIGNED`) gọi `/api/search?q=QA_TEST` và `/api/reports/analytics` | Đối chiếu kết quả trả về | Không lộ bất kỳ bản ghi nào ngoài phạm vi `OWN`/`DEPARTMENT`/`ASSIGNED`; `costStructure` phản ánh đúng scope. |
| **10. Migration 003** | Kiểm tra sau khi áp dụng `003_payment_idempotency_and_sequences.sql` | Truy vấn `SELECT` kiểm tra cột, index, constraint, sequence | Đủ 3 cột trên `payments`, 1 partial unique index, 1 check constraint, 1 sequence, 0 mất dữ liệu cũ. |
