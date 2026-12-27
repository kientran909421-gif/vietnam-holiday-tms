import type { RoleCode, DataScope } from "@prisma/client";

export type ModuleKey =
  | "dashboard"
  | "crm"
  | "agents"
  | "tours"
  | "quotations"
  | "bookings"
  | "operations"
  | "guides"
  | "vehicles"
  | "suppliers"
  | "finance"
  | "hr"
  | "reports"
  | "documents"
  | "settings";

export type ActionKey = "view" | "create" | "edit" | "delete" | "approve" | "export";

export interface PermissionRule {
  actions: ActionKey[];
  scope: DataScope;
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: "Super Admin",
  DIRECTOR: "Ban Giám Đốc",
  SALES_MGR: "Trưởng phòng Kinh doanh",
  SALES_STAFF: "Nhân viên Kinh doanh",
  OPS_MGR: "Trưởng phòng Điều hành",
  OPS_STAFF: "Nhân viên Điều hành",
  ACCOUNTANT: "Kế toán Tài chính",
  GUIDE: "Hướng dẫn viên",
  READ_ONLY: "Chỉ xem",
};

const ALL_ACTIONS: ActionKey[] = ["view", "create", "edit", "delete", "approve", "export"];
const CRUD_EXPORT: ActionKey[] = ["view", "create", "edit", "delete", "export"];
const VIEW_ONLY: ActionKey[] = ["view"];

/**
 * Backend-enforced RBAC matrix matching Phase 1 PRD Section 6.
 */
export const RBAC_MATRIX: Record<RoleCode, Partial<Record<ModuleKey, PermissionRule>>> = {
  SUPER_ADMIN: {
    dashboard: { actions: ALL_ACTIONS, scope: "ALL" },
    crm: { actions: ALL_ACTIONS, scope: "ALL" },
    agents: { actions: ALL_ACTIONS, scope: "ALL" },
    tours: { actions: ALL_ACTIONS, scope: "ALL" },
    quotations: { actions: ALL_ACTIONS, scope: "ALL" },
    bookings: { actions: ALL_ACTIONS, scope: "ALL" },
    operations: { actions: ALL_ACTIONS, scope: "ALL" },
    guides: { actions: ALL_ACTIONS, scope: "ALL" },
    vehicles: { actions: ALL_ACTIONS, scope: "ALL" },
    suppliers: { actions: ALL_ACTIONS, scope: "ALL" },
    finance: { actions: ALL_ACTIONS, scope: "ALL" },
    hr: { actions: ALL_ACTIONS, scope: "ALL" },
    reports: { actions: ALL_ACTIONS, scope: "ALL" },
    documents: { actions: ALL_ACTIONS, scope: "ALL" },
    settings: { actions: ALL_ACTIONS, scope: "ALL" },
  },
  DIRECTOR: {
    dashboard: { actions: ["view", "export"], scope: "ALL" },
    crm: { actions: VIEW_ONLY, scope: "ALL" },
    agents: { actions: ["view", "approve"], scope: "ALL" },
    tours: { actions: ["view", "approve"], scope: "ALL" },
    quotations: { actions: ["view", "approve", "export"], scope: "ALL" },
    bookings: { actions: ["view", "approve", "export"], scope: "ALL" },
    operations: { actions: ["view", "export"], scope: "ALL" },
    guides: { actions: VIEW_ONLY, scope: "ALL" },
    vehicles: { actions: VIEW_ONLY, scope: "ALL" },
    suppliers: { actions: VIEW_ONLY, scope: "ALL" },
    finance: { actions: ["view", "approve", "export"], scope: "ALL" },
    hr: { actions: VIEW_ONLY, scope: "ALL" },
    reports: { actions: ["view", "export"], scope: "ALL" },
    documents: { actions: ["view", "export"], scope: "ALL" },
    settings: { actions: VIEW_ONLY, scope: "ALL" },
  },
  SALES_MGR: {
    dashboard: { actions: ["view", "export"], scope: "DEPARTMENT" },
    crm: { actions: CRUD_EXPORT, scope: "DEPARTMENT" },
    agents: { actions: ALL_ACTIONS, scope: "ALL" },
    tours: { actions: CRUD_EXPORT, scope: "ALL" },
    quotations: { actions: ALL_ACTIONS, scope: "DEPARTMENT" },
    bookings: { actions: ALL_ACTIONS, scope: "DEPARTMENT" },
    operations: { actions: VIEW_ONLY, scope: "DEPARTMENT" },
    guides: { actions: VIEW_ONLY, scope: "ALL" },
    suppliers: { actions: VIEW_ONLY, scope: "ALL" },
    finance: { actions: VIEW_ONLY, scope: "DEPARTMENT" },
    hr: { actions: ["view", "create", "edit"], scope: "DEPARTMENT" },
    reports: { actions: ["view", "export"], scope: "DEPARTMENT" },
    documents: { actions: ["view", "create", "export"], scope: "DEPARTMENT" },
  },
  SALES_STAFF: {
    dashboard: { actions: VIEW_ONLY, scope: "OWN" },
    crm: { actions: ["view", "create", "edit"], scope: "OWN" },
    agents: { actions: VIEW_ONLY, scope: "ALL" },
    tours: { actions: VIEW_ONLY, scope: "ALL" },
    quotations: { actions: ["view", "create", "edit", "export"], scope: "OWN" },
    bookings: { actions: ["view", "create", "edit", "export"], scope: "OWN" },
    operations: { actions: VIEW_ONLY, scope: "OWN" },
    suppliers: { actions: VIEW_ONLY, scope: "ALL" },
    finance: { actions: VIEW_ONLY, scope: "OWN" },
    hr: { actions: ["view", "edit"], scope: "OWN" },
    documents: { actions: ["view", "create"], scope: "OWN" },
  },
  OPS_MGR: {
    dashboard: { actions: ["view", "export"], scope: "DEPARTMENT" },
    crm: { actions: VIEW_ONLY, scope: "ALL" },
    agents: { actions: VIEW_ONLY, scope: "ALL" },
    tours: { actions: ["view", "create", "edit"], scope: "ALL" },
    quotations: { actions: VIEW_ONLY, scope: "ALL" },
    bookings: { actions: VIEW_ONLY, scope: "ALL" },
    operations: { actions: ALL_ACTIONS, scope: "ALL" },
    guides: { actions: ALL_ACTIONS, scope: "ALL" },
    vehicles: { actions: ALL_ACTIONS, scope: "ALL" },
    suppliers: { actions: ALL_ACTIONS, scope: "ALL" },
    finance: { actions: ["view", "create", "edit", "approve"], scope: "DEPARTMENT" },
    hr: { actions: ["view", "create", "edit"], scope: "DEPARTMENT" },
    reports: { actions: ["view", "export"], scope: "DEPARTMENT" },
    documents: { actions: ["view", "create", "export"], scope: "ALL" },
  },
  OPS_STAFF: {
    dashboard: { actions: VIEW_ONLY, scope: "ASSIGNED" },
    crm: { actions: VIEW_ONLY, scope: "ASSIGNED" },
    agents: { actions: VIEW_ONLY, scope: "ALL" },
    tours: { actions: VIEW_ONLY, scope: "ALL" },
    bookings: { actions: VIEW_ONLY, scope: "ASSIGNED" },
    operations: { actions: ["view", "create", "edit", "export"], scope: "ASSIGNED" },
    guides: { actions: ["view", "edit"], scope: "ALL" },
    vehicles: { actions: ["view", "edit"], scope: "ALL" },
    suppliers: { actions: ["view", "create", "edit"], scope: "ALL" },
    finance: { actions: ["view", "create"], scope: "ASSIGNED" },
    hr: { actions: ["view", "edit"], scope: "OWN" },
    documents: { actions: ["view", "create"], scope: "ASSIGNED" },
  },
  ACCOUNTANT: {
    dashboard: { actions: ["view", "export"], scope: "ALL" },
    crm: { actions: VIEW_ONLY, scope: "ALL" },
    agents: { actions: VIEW_ONLY, scope: "ALL" },
    tours: { actions: VIEW_ONLY, scope: "ALL" },
    quotations: { actions: VIEW_ONLY, scope: "ALL" },
    bookings: { actions: ["view", "edit"], scope: "ALL" },
    operations: { actions: VIEW_ONLY, scope: "ALL" },
    guides: { actions: VIEW_ONLY, scope: "ALL" },
    vehicles: { actions: VIEW_ONLY, scope: "ALL" },
    suppliers: { actions: VIEW_ONLY, scope: "ALL" },
    finance: { actions: ALL_ACTIONS, scope: "ALL" },
    hr: { actions: ["view", "edit"], scope: "OWN" },
    reports: { actions: ["view", "export"], scope: "ALL" },
    documents: { actions: ["view", "create", "export"], scope: "ALL" },
    settings: { actions: ["view", "edit"], scope: "ALL" },
  },
  GUIDE: {
    tours: { actions: VIEW_ONLY, scope: "ASSIGNED" },
    operations: { actions: ["view", "edit"], scope: "ASSIGNED" },
    guides: { actions: VIEW_ONLY, scope: "OWN" },
    finance: { actions: ["view", "create"], scope: "ASSIGNED" },
    hr: { actions: ["view", "edit"], scope: "OWN" },
    documents: { actions: VIEW_ONLY, scope: "ASSIGNED" },
  },
  READ_ONLY: {
    dashboard: { actions: VIEW_ONLY, scope: "ALL" },
    crm: { actions: VIEW_ONLY, scope: "ALL" },
    agents: { actions: VIEW_ONLY, scope: "ALL" },
    tours: { actions: VIEW_ONLY, scope: "ALL" },
    quotations: { actions: VIEW_ONLY, scope: "ALL" },
    bookings: { actions: VIEW_ONLY, scope: "ALL" },
    operations: { actions: VIEW_ONLY, scope: "ALL" },
    guides: { actions: VIEW_ONLY, scope: "ALL" },
    vehicles: { actions: VIEW_ONLY, scope: "ALL" },
    suppliers: { actions: VIEW_ONLY, scope: "ALL" },
    finance: { actions: VIEW_ONLY, scope: "ALL" },
    reports: { actions: VIEW_ONLY, scope: "ALL" },
    documents: { actions: VIEW_ONLY, scope: "ALL" },
  },
};

export function hasPermission(role: RoleCode, module: ModuleKey, action: ActionKey): boolean {
  const rule = RBAC_MATRIX[role]?.[module];
  if (!rule) return false;
  return rule.actions.includes(action);
}

export function getDataScope(role: RoleCode, module: ModuleKey): DataScope | null {
  return RBAC_MATRIX[role]?.[module]?.scope ?? null;
}

export function canViewCostAndProfit(role: RoleCode): boolean {
  return (
    role === "SUPER_ADMIN" ||
    role === "DIRECTOR" ||
    role === "SALES_MGR" ||
    role === "OPS_MGR" ||
    role === "ACCOUNTANT"
  );
}
