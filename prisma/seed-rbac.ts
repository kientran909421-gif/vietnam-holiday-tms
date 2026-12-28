import { PrismaClient, RoleCode, DataScope } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertDemoAllowed, readSeedPassword } from "./seed-env";
import { RBAC_MATRIX, type ActionKey, type ModuleKey } from "../src/lib/auth/rbac";

const prisma = new PrismaClient();

const ALL_MODULES: ModuleKey[] = [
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

const ALL_ACTIONS: ActionKey[] = ["view", "create", "edit", "delete", "approve", "export"];

async function main() {
  console.log("Syncing granular Permissions & RolePermissions to PostgreSQL...");

  // 1. Upsert all module:action permissions
  const permMap = new Map<string, string>();
  for (const mod of ALL_MODULES) {
    for (const action of ALL_ACTIONS) {
      const code = `${mod}:${action}`;
      const perm = await prisma.permission.upsert({
        where: { code },
        update: { module: mod, action },
        create: {
          module: mod,
          action,
          code,
          description: `Quyền ${action.toUpperCase()} trên phân hệ ${mod.toUpperCase()}`,
        },
      });
      permMap.set(code, perm.id);
    }
  }

  // 2. Sync RolePermissions from RBAC_MATRIX into DB
  const roles = await prisma.role.findMany();
  const roleByCode = new Map<RoleCode, string>(roles.map((r) => [r.code, r.id]));

  for (const [roleCode, moduleRules] of Object.entries(RBAC_MATRIX) as Array<
    [RoleCode, Partial<Record<ModuleKey, { actions: ActionKey[]; scope: DataScope }>>]
  >) {
    const roleId = roleByCode.get(roleCode);
    if (!roleId) continue;

    // Keep permissions edited in the app. "--reset" puts the default matrix back.
    if (process.argv.includes("--reset")) {
      await prisma.rolePermission.deleteMany({ where: { roleId } });
    } else if ((await prisma.rolePermission.count({ where: { roleId } })) > 0) {
      continue;
    }

    const rows: Array<{ roleId: string; permissionId: string; dataScope: DataScope }> = [];
    for (const [mod, rule] of Object.entries(moduleRules) as Array<
      [ModuleKey, { actions: ActionKey[]; scope: DataScope }]
    >) {
      if (!rule) continue;
      for (const act of rule.actions) {
        const permId = permMap.get(`${mod}:${act}`);
        if (permId) {
          rows.push({ roleId, permissionId: permId, dataScope: rule.scope });
        }
      }
    }

    if (rows.length > 0) {
      await prisma.rolePermission.createMany({ data: rows });
    }
  }

  // 3. Sample accounts for the other roles, only with "--demo"
  if (!process.argv.includes("--demo")) {
    console.log("RBAC sync complete (no sample accounts; pass --demo to add them).");
    return;
  }
  assertDemoAllowed();
  const passHash = await hashPassword(readSeedPassword("SEED_DEMO_PASSWORD"));
  const salesDomDept = await prisma.department.findUniqueOrThrow({ where: { code: "SALES_DOM" } });
  const opsDept = await prisma.department.findUniqueOrThrow({ where: { code: "OPS" } });
  const finDept = await prisma.department.findUniqueOrThrow({ where: { code: "FIN" } });
  const bodDept = await prisma.department.findUniqueOrThrow({ where: { code: "BOD" } });

  const extraUsers: Array<{
    email: string;
    roleCode: RoleCode;
    empCode: string;
    fullName: string;
    deptId: string;
    position: string;
  }> = [
    {
      email: "sales.staff@vietnamholiday.vn",
      roleCode: RoleCode.SALES_STAFF,
      empCode: "VH-EMP-005",
      fullName: "Phạm Minh Anh (Sales Staff)",
      deptId: salesDomDept.id,
      position: "Chuyên viên Kinh doanh",
    },
    {
      email: "ops.staff@vietnamholiday.vn",
      roleCode: RoleCode.OPS_STAFF,
      empCode: "VH-EMP-006",
      fullName: "Đỗ Quốc Bảo (Ops Staff)",
      deptId: opsDept.id,
      position: "Chuyên viên Điều hành",
    },
    {
      email: "ketoan@vietnamholiday.vn",
      roleCode: RoleCode.ACCOUNTANT,
      empCode: "VH-EMP-007",
      fullName: "Vũ Thị Lan Hương (Kế toán)",
      deptId: finDept.id,
      position: "Kế toán Tài chính",
    },
    {
      email: "hdv@vietnamholiday.vn",
      roleCode: RoleCode.GUIDE,
      empCode: "VH-EMP-008",
      fullName: "Nguyễn Đức Anh (HDV)",
      deptId: opsDept.id,
      position: "Hướng dẫn viên Quốc tế",
    },
    {
      email: "viewer@vietnamholiday.vn",
      roleCode: RoleCode.READ_ONLY,
      empCode: "VH-EMP-009",
      fullName: "Trần Kiểm Toán (Read-Only)",
      deptId: bodDept.id,
      position: "Kiểm soát viên (Chỉ xem)",
    },
  ];

  for (const u of extraUsers) {
    const rId = roleByCode.get(u.roleCode);
    if (!rId) continue;

    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { roleId: rId },
      create: {
        email: u.email,
        passwordHash: passHash,
        roleId: rId,
        isActive: true,
      },
    });

    await prisma.employee.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        departmentId: u.deptId,
        employeeCode: u.empCode,
        fullName: u.fullName,
        position: u.position,
      },
    });

    // Link GUIDE user to existing demo Guide profile VH-GD-001
    if (u.roleCode === RoleCode.GUIDE) {
      await prisma.guide.updateMany({
        where: { code: "VH-GD-001", userId: null },
        data: { userId: user.id },
      });
    }
  }

  const totalPerms = await prisma.permission.count();
  const totalRolePerms = await prisma.rolePermission.count();
  console.log(`RBAC DB sync complete: ${totalPerms} permissions, ${totalRolePerms} role_permissions.`);
}

main()
  .catch((e) => {
    console.error("RBAC seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
