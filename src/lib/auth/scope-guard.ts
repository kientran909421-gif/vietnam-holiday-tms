import { NextResponse } from "next/server";
import type { AuthorizedApiContext } from "./session";

/**
 * Fail-closed Row-level DataScope ownership guards for single-record endpoints
 * (Resolves BUG-01, BUG-02, BUG-17).
 */
export function assertSalesRecordScope(
  auth: AuthorizedApiContext,
  ownerSalesStaffId: string | null | undefined,
  entityLabel = "bản ghi"
): NextResponse | null {
  if (auth.scope === "ALL") return null;

  if (auth.scope === "OWN") {
    if (!auth.session.employeeId || !ownerSalesStaffId || ownerSalesStaffId !== auth.session.employeeId) {
      return NextResponse.json(
        { error: `Từ chối truy cập (403): Bạn chỉ được thao tác trên ${entityLabel} do mình phụ trách.` },
        { status: 403 }
      );
    }
    return null;
  }

  if (auth.scope === "DEPARTMENT") {
    if (
      auth.departmentEmployeeIds.length === 0 ||
      !ownerSalesStaffId ||
      !auth.departmentEmployeeIds.includes(ownerSalesStaffId)
    ) {
      return NextResponse.json(
        { error: `Từ chối truy cập (403): ${entityLabel} không thuộc phòng ban của bạn.` },
        { status: 403 }
      );
    }
    return null;
  }

  // Fail-closed for any other scope (e.g., ASSIGNED on sales records)
  return NextResponse.json(
    { error: `Từ chối truy cập (403): Phạm vi quyền '${auth.scope}' không cho phép thao tác trên ${entityLabel}.` },
    { status: 403 }
  );
}

export function assertDepartureOpsScope(
  auth: AuthorizedApiContext,
  departureOpsStaffId: string | null | undefined
): NextResponse | null {
  // BUG-02: GUIDE is strictly forbidden from assigning resources, editing ServiceOrders, or changing departure status
  if (auth.session.role === "GUIDE") {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Hướng dẫn viên không có quyền điều phối tài nguyên, đơn dịch vụ hoặc trạng thái chuyến tour." },
      { status: 403 }
    );
  }

  if (auth.scope === "ALL") return null;

  // BUG-01: Never fail-open when departureOpsStaffId is null or mismatched
  if (auth.scope === "ASSIGNED") {
    if (
      !auth.session.employeeId ||
      !departureOpsStaffId ||
      departureOpsStaffId !== auth.session.employeeId
    ) {
      return NextResponse.json(
        { error: "Từ chối truy cập (403): Chuyến khởi hành chưa được phân công cho bạn hoặc do điều hành viên khác phụ trách." },
        { status: 403 }
      );
    }
    return null;
  }

  if (auth.scope === "DEPARTMENT") {
    if (
      auth.departmentEmployeeIds.length === 0 ||
      !departureOpsStaffId ||
      !auth.departmentEmployeeIds.includes(departureOpsStaffId)
    ) {
      return NextResponse.json(
        { error: "Từ chối truy cập (403): Chuyến khởi hành không thuộc phòng ban của bạn." },
        { status: 403 }
      );
    }
    return null;
  }

  return NextResponse.json(
    { error: "Từ chối truy cập (403): Không đủ phạm vi quyền điều hành chuyến tour này." },
    { status: 403 }
  );
}
