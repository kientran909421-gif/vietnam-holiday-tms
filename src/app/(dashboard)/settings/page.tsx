import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { hasPermission, RBAC_MATRIX, ROLE_LABELS, type ModuleKey } from "@/lib/auth/rbac";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { RoleCode } from "@prisma/client";

const MODULES: ModuleKey[] = [
  "dashboard",
  "crm",
  "agents",
  "tours",
  "quotations",
  "bookings",
  "operations",
  "guides",
  "vehicles",
  "suppliers",
  "finance",
  "hr",
  "reports",
  "documents",
  "settings",
];

export default async function SettingsPage() {
  const session = await getSession();
  if (!session || !hasPermission(session.role, "settings", "view")) {
    redirect("/");
  }

  const roles = Object.keys(RBAC_MATRIX) as RoleCode[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Cài đặt Hệ thống & Ma trận Phân quyền (RBAC)
        </h1>
        <p className="text-xs text-muted-foreground">
          Phân quyền được cưỡng chế trực tiếp tại Backend API và tầng dữ liệu theo 9 vai trò chuẩn.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ma trận phân quyền 9 vai trò × 15 module</CardTitle>
          <CardDescription>
            Mỗi quyền gắn kèm Data Scope (ALL / DEPARTMENT / OWN / ASSIGNED)
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Vai trò</th>
                {MODULES.map((m) => (
                  <th key={m} className="px-2 py-2.5 font-semibold uppercase">
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {roles.map((role) => (
                <tr key={role} className="hover:bg-muted/30">
                  <td className="whitespace-nowrap px-3 py-2.5 font-medium text-foreground">
                    {ROLE_LABELS[role]}
                  </td>
                  {MODULES.map((mod) => {
                    const rule = RBAC_MATRIX[role]?.[mod];
                    return (
                      <td key={mod} className="px-2 py-2.5">
                        {rule ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {rule.scope}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
