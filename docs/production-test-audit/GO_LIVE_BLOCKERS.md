# GO-LIVE BLOCKERS — VIETNAM HOLIDAY TMS

Danh sách các điểm chặn bắt buộc phải hoàn tất trước khi đưa **VietNam Holiday TMS** vào vận hành thực tế với dữ liệu khách hàng & tài chính thật:

---

## BLOCKER 1 (CRITICAL) — Schema Drift & RBAC Drift giữa mã nguồn local và Production
- **Hiện trạng:**
  - Production Supabase chưa có Migration `003` (`bank_fee_vnd`, `idempotency_key`, `payload_hash`, `chk_booking_non_negative_amounts`, `vh_doc_code_seq`).
  - Production `role_permissions` của vai trò `GUIDE` vẫn còn `operations:edit` và `finance:create`.
  - Vercel Production vẫn đang chạy commit cũ `1c3a517` (chưa có 20 bản vá).
- **Hành động gỡ chặn:** Backup DB → Chạy Migration `003` → Đồng bộ `role_permissions` của `GUIDE` → Deploy bản mới.

## BLOCKER 2 (CRITICAL) — 11 lỗi nghiệp vụ/bảo mật chưa được kiểm thử live trên DB thực
- **Hiện trạng:** Các bản vá cho `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`, `BUG-07`, `BUG-08`, `BUG-09`, `BUG-10`, `BUG-20` mới được xác minh qua `typecheck`, `eslint`, `next build` và 23 unit tests; **chưa chạy live concurrency & IDOR test trên PostgreSQL thực**.
- **Hành động gỡ chặn:** Thực thi đầy đủ 10 nhóm kiểm thử trong [PRODUCTION_TEST_PLAN.md](file:///c:/Projects/VietNam%20Holiday/docs/production-test-audit/PRODUCTION_TEST_PLAN.md) sau khi hoàn tất Blocker 1.

## BLOCKER 3 (HIGH) — Chưa tách GitHub remote & quy trình CI trước deploy
- **Hiện trạng:** `git remote -v` hiện trống, toàn bộ 20 bản vá đang nằm ở working tree local chưa commit/push qua Pull Request để `.github/workflows/ci.yml` chạy tự động.
- **Hành động gỡ chặn:** Cấu hình GitHub remote riêng cho dự án VietNam Holiday, tạo nhánh `fix/20-bugs` để CI kiểm tra tự động trước khi merge.

## BLOCKER 4 (HIGH) — Kế hoạch dọn sạch dữ liệu thử nghiệm trước ngày Go-Live
- **Hiện trạng:** Các trigger bất biến (`trg_audit_logs_immutable`, `trg_booking_status_history_immutable`, `trg_prevent_paid_booking_delete`) không cho phép xóa các bản ghi test bằng `DELETE` thông thường.
- **Hành động gỡ chặn:** Sau khi hoàn tất toàn bộ bài test trên Production, bắt buộc thực hiện **Clean-Slate Restore** (khôi phục về bản backup sạch đã áp dụng Migration 001 + 002 + 003 + `seed.ts` + `seed-rbac.ts`, không giữ dữ liệu `[QA_TEST]` hay demo) trước khi bàn giao nhập dữ liệu kinh doanh thật.

## BLOCKER 5 (MEDIUM) — Bảo vệ chống chạy nhầm `prisma migrate reset` sau Go-Live
- **Hành động gỡ chặn:** Sau Go-Live, không lưu `DIRECT_URL` Production trong `.env` máy phát triển cá nhân; tách hẳn 1 Supabase Staging/Test riêng cho mọi nâng cấp về sau.
