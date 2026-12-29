import { PrismaClient, RoleCode, BusinessLine } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { readSeedPassword } from "./seed-env";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding VietNam Holiday TMS master data...");

  // 1. Currencies
  const currencies = [
    { code: "VND", name: "Vietnamese Dong", symbol: "₫", decimalPlaces: 0 },
    { code: "USD", name: "US Dollar", symbol: "$", decimalPlaces: 2 },
    { code: "EUR", name: "Euro", symbol: "€", decimalPlaces: 2 },
    { code: "CNY", name: "Chinese Yuan", symbol: "¥", decimalPlaces: 2 },
    { code: "KRW", name: "South Korean Won", symbol: "₩", decimalPlaces: 0 },
    { code: "JPY", name: "Japanese Yen", symbol: "¥", decimalPlaces: 0 },
    { code: "TWD", name: "New Taiwan Dollar", symbol: "NT$", decimalPlaces: 0 },
  ];

  for (const c of currencies) {
    await prisma.currency.upsert({
      where: { code: c.code },
      update: c,
      create: c,
    });
  }

  // 2. Initial Exchange Rates (snapshot reference)
  const existingRates = await prisma.exchangeRate.count();
  if (existingRates === 0) {
    await prisma.exchangeRate.createMany({
      data: [
        { fromCurrency: "USD", toCurrency: "VND", buyRate: 25100, sellRate: 25450 },
        { fromCurrency: "EUR", toCurrency: "VND", buyRate: 26800, sellRate: 27400 },
        { fromCurrency: "CNY", toCurrency: "VND", buyRate: 3450, sellRate: 3560 },
        { fromCurrency: "KRW", toCurrency: "VND", buyRate: 17.5, sellRate: 18.6 },
        { fromCurrency: "JPY", toCurrency: "VND", buyRate: 162, sellRate: 170 },
        { fromCurrency: "TWD", toCurrency: "VND", buyRate: 780, sellRate: 820 },
      ],
    });
  }

  // 3. Roles
  const rolesData: Array<{ code: RoleCode; name: string; description: string }> = [
    { code: RoleCode.SUPER_ADMIN, name: "Super Admin", description: "Toàn quyền quản trị hệ thống và cấu hình" },
    { code: RoleCode.DIRECTOR, name: "Ban Giám Đốc", description: "Giám sát toàn bộ kinh doanh, phê duyệt và báo cáo" },
    { code: RoleCode.SALES_MGR, name: "Trưởng phòng Kinh doanh", description: "Quản lý đội ngũ Sales, đại lý, duyệt báo giá" },
    { code: RoleCode.SALES_STAFF, name: "Nhân viên Kinh doanh", description: "Tư vấn khách hàng, lập báo giá và quản lý booking" },
    { code: RoleCode.OPS_MGR, name: "Trưởng phòng Điều hành", description: "Quản lý toàn bộ chuyến tour, HDV, xe và nhà cung cấp" },
    { code: RoleCode.OPS_STAFF, name: "Nhân viên Điều hành", description: "Điều phối tour, đặt dịch vụ và cập nhật Operation Sheet" },
    { code: RoleCode.ACCOUNTANT, name: "Kế toán Tài chính", description: "Kiểm soát thu chi, công nợ AR/AP, tỷ giá và quyết toán" },
    { code: RoleCode.GUIDE, name: "Hướng dẫn viên", description: "Xem lịch trình đoàn được phân công và báo cáo sự cố" },
    { code: RoleCode.READ_ONLY, name: "Chỉ xem", description: "Quyền tra cứu báo cáo và dữ liệu chỉ đọc" },
  ];

  const roleMap = new Map<RoleCode, string>();
  for (const r of rolesData) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    roleMap.set(r.code, role.id);
  }

  // 4. Departments
  const departmentsData = [
    { code: "BOD", name: "Ban Giám Đốc" },
    { code: "SALES_DOM", name: "Kinh doanh Nội địa" },
    { code: "SALES_INB", name: "Kinh doanh Inbound" },
    { code: "OPS", name: "Điều hành Tour" },
    { code: "FIN", name: "Tài chính - Kế toán" },
    { code: "ADMIN", name: "Hành chính & Hệ thống" },
  ];

  const deptMap = new Map<string, string>();
  for (const d of departmentsData) {
    const dept = await prisma.department.upsert({
      where: { code: d.code },
      update: { name: d.name },
      create: d,
    });
    deptMap.set(d.code, dept.id);
  }

  // 5. Tour Types (Domestic & Inbound)
  const tourTypes = [
    { businessLine: BusinessLine.DOMESTIC, code: "DOM_SIC", name: "Tour ghép" },
    { businessLine: BusinessLine.DOMESTIC, code: "DOM_PRIVATE", name: "Tour riêng" },
    { businessLine: BusinessLine.DOMESTIC, code: "DOM_GROUP", name: "Tour đoàn" },
    { businessLine: BusinessLine.DOMESTIC, code: "DOM_CORP", name: "Tour doanh nghiệp" },
    { businessLine: BusinessLine.DOMESTIC, code: "DOM_CUSTOM", name: "Tour theo yêu cầu" },
    { businessLine: BusinessLine.INBOUND, code: "INB_FIT", name: "FIT (Free Independent Traveler)" },
    { businessLine: BusinessLine.INBOUND, code: "INB_GIT", name: "GIT (Group Inclusive Tour)" },
    { businessLine: BusinessLine.INBOUND, code: "INB_PRIVATE", name: "Private Tour" },
    { businessLine: BusinessLine.INBOUND, code: "INB_MICE", name: "MICE" },
    { businessLine: BusinessLine.INBOUND, code: "INB_CUSTOM", name: "Customized Tour" },
  ];

  for (const tt of tourTypes) {
    await prisma.tourType.upsert({
      where: { code: tt.code },
      update: { name: tt.name, businessLine: tt.businessLine },
      create: tt,
    });
  }

  // 6. First Super Admin account. The password only comes from the environment.
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@vietnamholiday.vn").trim().toLowerCase();
  const adminRoleId = roleMap.get(RoleCode.SUPER_ADMIN)!;
  const adminDeptId = deptMap.get("ADMIN")!;
  let adminUser = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!adminUser) {
    const passwordHash = await hashPassword(readSeedPassword("SEED_ADMIN_PASSWORD"));
    adminUser = await prisma.user.create({
      data: { email: adminEmail, passwordHash, roleId: adminRoleId, isActive: true },
    });
  }

  await prisma.employee.upsert({
    where: { userId: adminUser.id },
    update: {},
    create: {
      userId: adminUser.id,
      departmentId: adminDeptId,
      employeeCode: "VH-EMP-001",
      fullName: "Quản trị viên Hệ thống",
      phone: "0900000001",
      position: "Super Admin",
    },
  });

  console.log("Seed completed successfully.");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
