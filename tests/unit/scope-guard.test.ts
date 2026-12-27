import { describe, it, expect } from "vitest";
import type { DataScope, RoleCode } from "@prisma/client";
import {
  assertDepartureOpsScope,
  assertSalesRecordScope,
} from "@/lib/auth/scope-guard";
import type { AuthorizedApiContext } from "@/lib/auth/session";

function makeAuth(overrides: {
  role?: RoleCode;
  scope?: DataScope;
  employeeId?: string;
  departmentEmployeeIds?: string[];
}): AuthorizedApiContext {
  return {
    session: {
      userId: "u-1",
      email: "user@vietnamholiday.vn",
      fullName: "Test User",
      role: overrides.role ?? "SALES_STAFF",
      employeeId: overrides.employeeId,
    },
    scope: overrides.scope ?? "OWN",
    departmentEmployeeIds: overrides.departmentEmployeeIds ?? [],
    permissionMap: {},
  };
}

describe("BUG-01 & BUG-02: assertDepartureOpsScope", () => {
  it("blocks GUIDE role unconditionally with 403", () => {
    const res = assertDepartureOpsScope(
      makeAuth({ role: "GUIDE", scope: "ASSIGNED", employeeId: "emp-1" }),
      "emp-1"
    );
    expect(res?.status).toBe(403);
  });

  it("blocks OPS_STAFF (ASSIGNED) when departureOpsStaffId is null (no fail-open)", () => {
    const res = assertDepartureOpsScope(
      makeAuth({ role: "OPS_STAFF", scope: "ASSIGNED", employeeId: "emp-1" }),
      null
    );
    expect(res?.status).toBe(403);
  });

  it("blocks OPS_STAFF (ASSIGNED) when departureOpsStaffId belongs to another employee", () => {
    const res = assertDepartureOpsScope(
      makeAuth({ role: "OPS_STAFF", scope: "ASSIGNED", employeeId: "emp-1" }),
      "emp-2"
    );
    expect(res?.status).toBe(403);
  });

  it("allows OPS_STAFF (ASSIGNED) when departureOpsStaffId matches employeeId", () => {
    const res = assertDepartureOpsScope(
      makeAuth({ role: "OPS_STAFF", scope: "ASSIGNED", employeeId: "emp-1" }),
      "emp-1"
    );
    expect(res).toBeNull();
  });

  it("allows OPS_MGR with ALL scope even on unassigned departure", () => {
    const res = assertDepartureOpsScope(
      makeAuth({ role: "OPS_MGR", scope: "ALL", employeeId: "emp-mgr" }),
      null
    );
    expect(res).toBeNull();
  });
});

describe("BUG-17: assertSalesRecordScope (fail-closed)", () => {
  it("allows ALL scope", () => {
    const res = assertSalesRecordScope(
      makeAuth({ role: "SUPER_ADMIN", scope: "ALL" }),
      null
    );
    expect(res).toBeNull();
  });

  it("blocks OWN scope when ownerSalesStaffId is null or mismatched", () => {
    const auth = makeAuth({ role: "SALES_STAFF", scope: "OWN", employeeId: "emp-1" });
    expect(assertSalesRecordScope(auth, null)?.status).toBe(403);
    expect(assertSalesRecordScope(auth, "emp-2")?.status).toBe(403);
    expect(assertSalesRecordScope(auth, "emp-1")).toBeNull();
  });

  it("blocks DEPARTMENT scope when departmentEmployeeIds is empty (no fail-open)", () => {
    const auth = makeAuth({
      role: "SALES_MGR",
      scope: "DEPARTMENT",
      employeeId: "emp-mgr",
      departmentEmployeeIds: [],
    });
    expect(assertSalesRecordScope(auth, "emp-1")?.status).toBe(403);
  });

  it("blocks DEPARTMENT scope when ownerSalesStaffId is null or outside department", () => {
    const auth = makeAuth({
      role: "SALES_MGR",
      scope: "DEPARTMENT",
      employeeId: "emp-mgr",
      departmentEmployeeIds: ["emp-mgr", "emp-1"],
    });
    expect(assertSalesRecordScope(auth, null)?.status).toBe(403);
    expect(assertSalesRecordScope(auth, "emp-outside")?.status).toBe(403);
    expect(assertSalesRecordScope(auth, "emp-1")).toBeNull();
  });
});
