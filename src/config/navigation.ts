import {
  LayoutDashboard,
  Users,
  Map,
  FileSpreadsheet,
  CalendarCheck,
  Compass,
  UserCheck,
  Bus,
  Building2,
  Wallet,
  Briefcase,
  BarChart3,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { ModuleKey } from "@/lib/auth/rbac";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  module: ModuleKey;
  phase: string;
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard, module: "dashboard", phase: "Phase 2" },
  { label: "Khách hàng & CRM", href: "/crm", icon: Users, module: "crm", phase: "Phase 3" },
  { label: "Quản lý tour", href: "/tours", icon: Map, module: "tours", phase: "Phase 3" },
  { label: "Báo giá", href: "/quotations", icon: FileSpreadsheet, module: "quotations", phase: "Phase 3" },
  { label: "Booking", href: "/bookings", icon: CalendarCheck, module: "bookings", phase: "Phase 3" },
  { label: "Điều hành tour", href: "/operations", icon: Compass, module: "operations", phase: "Phase 4" },
  { label: "Hướng dẫn viên", href: "/guides", icon: UserCheck, module: "guides", phase: "Phase 4" },
  { label: "Phương tiện", href: "/vehicles", icon: Bus, module: "vehicles", phase: "Phase 4" },
  { label: "Nhà cung cấp", href: "/suppliers", icon: Building2, module: "suppliers", phase: "Phase 4" },
  { label: "Tài chính", href: "/finance", icon: Wallet, module: "finance", phase: "Phase 5" },
  { label: "Nhân sự & công việc", href: "/hr", icon: Briefcase, module: "hr", phase: "Phase 4" },
  { label: "Báo cáo", href: "/reports", icon: BarChart3, module: "reports", phase: "Phase 6" },
  { label: "Cài đặt", href: "/settings", icon: Settings, module: "settings", phase: "Phase 2" },
];
