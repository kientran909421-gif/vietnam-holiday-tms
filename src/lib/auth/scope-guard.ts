import { NextResponse } from "next/server";
import type { AuthorizedApiContext } from "./session";

/**
 * Row-level DataScope ownership guards for single-record mutation endpoints
 * (prevents IDOR across OWN / DEPARTMENT / ASSIGNED scopes).
 */
export function assertSalesRecordScope(
  auth: AuthorizedApiContext,
  ownerSalesStaffId: string | null | undefined,
  entityLabel = "bản ghi"
): NextResponse | null {
  if (auth.scope === "ALL") return null;

  if (auth.scope === "OWN") {
    if (!auth.session.employeeId || ownerSalesStaffId !== auth.session.employeeId) {
      return NextResponse.json(
        { error: `Từ chối truy cập (403): Bạn chỉ được thao tác trên ${entityLabel} do mình phụ trách.` },
        { status: 403 }
      );
    }
    return null;
  }

  if (auth.scope === "DEPARTMENT") {
    if (
      auth.departmentEmployeeIds.length > 0 &&
      ownerSalesStaffId &&
      !auth.departmentEmployeeIds.includes(ownerSalesStaffId)
    ) {
      return NextResponse.json(
        { error: `Từ chối truy cập (403): ${entityLabel} không thuộc phòng ban của bạn.` },
        { status: 403 }
      );
    }
    return null;
  }

  return null;
}

export function assertDepartureOpsScope(
  auth: AuthorizedApiContext,
  departureOpsStaffId: string | null | undefined
): NextResponse | null {
  // P0-2: GUIDE is strictly forbidden from assigning resources or changing departure status
  if (auth.session.role === "GUIDE") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Hướng dẫn viên không có quyền điều phối tài nguyên hoặc đổi trạng thái chuyến tour." },
      { status: 403 }
    );
  }

  if (auth.scope === "ALL") return null;

  if (auth.scope === "ASSIGNED") {
    if (
      departureOpsStaffId &&
      auth.session.employeeId &&
      departureOpsStaffId !== auth.session.employeeId
    ) {
      return NextResponse.json(
        { error: "Từ chối truy cập (403): Chuyến khởi hành này do nhân viên điều hành khác phụ trách." },
        { status: 403 }
      );
    }
  }

  return null;
}
