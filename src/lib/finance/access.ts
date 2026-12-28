import type { RoleCode } from "@prisma/client";
import { ApiError } from "@/lib/api-error";
import type { AuthorizedApiContext } from "@/lib/auth/session";

function requireRole(auth: AuthorizedApiContext, roles: RoleCode[], message: string): void {
  if (!roles.includes(auth.session.role)) {
    throw new ApiError(403, `Từ chối truy cập (403): ${message}`);
  }
}

/** Money in and out of the company is recorded by accounting only. */
export function requireCashier(auth: AuthorizedApiContext): void {
  requireRole(
    auth,
    ["SUPER_ADMIN", "ACCOUNTANT"],
    "Chỉ Kế toán hoặc Super Admin mới được ghi nhận thu chi tiền."
  );
}

export function requireFinanceApprover(auth: AuthorizedApiContext): void {
  requireRole(
    auth,
    ["SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT"],
    "Chỉ Kế toán, Ban Giám Đốc hoặc Super Admin mới được thực hiện thao tác này."
  );
}

export function requireDirector(auth: AuthorizedApiContext): void {
  requireRole(
    auth,
    ["SUPER_ADMIN", "DIRECTOR"],
    "Chỉ Ban Giám Đốc hoặc Super Admin mới được mở khóa sổ quyết toán."
  );
}
