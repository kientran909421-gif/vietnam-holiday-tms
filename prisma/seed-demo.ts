import {
  PrismaClient,
  RoleCode,
  BusinessLine,
  CustomerType,
  CustomerSource,
  InboundMarket,
  SupplierType,
  GuideType,
  VehicleType,
  VehicleOwnership,
  ExpenseCategory,
  ExpenseStage,
  PaymentType,
  PaymentMethod,
  TaskPhase,
  TaskPriority,
} from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertDemoAllowed, readSeedPassword } from "./seed-env";

const prisma = new PrismaClient();

async function main() {
  assertDemoAllowed();
  console.log("Seeding realistic VietNam Holiday demo operations data...");

  // Ensure base roles & departments exist
  const directorRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.DIRECTOR } });
  const salesMgrRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.SALES_MGR } });
  const opsMgrRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.OPS_MGR } });

  const bodDept = await prisma.department.findUniqueOrThrow({ where: { code: "BOD" } });
  const salesInbDept = await prisma.department.findUniqueOrThrow({ where: { code: "SALES_INB" } });
  const opsDept = await prisma.department.findUniqueOrThrow({ where: { code: "OPS" } });

  // 1. Director, Sales Manager & Ops Manager accounts
  const directorPass = await hashPassword(readSeedPassword("SEED_DEMO_PASSWORD"));
  const staffPass = directorPass;

  const directorUser = await prisma.user.upsert({
    where: { email: "giamdoc@vietnamholiday.vn" },
    update: {},
    create: { email: "giamdoc@vietnamholiday.vn", passwordHash: directorPass, roleId: directorRole.id },
  });
  await prisma.employee.upsert({
    where: { userId: directorUser.id },
    update: {},
    create: {
      userId: directorUser.id,
      departmentId: bodDept.id,
      employeeCode: "VH-EMP-002",
      fullName: "Trần Minh Quân (Giám đốc)",
      phone: "0912345678",
      position: "Giám đốc điều hành",
    },
  });

  const salesUser = await prisma.user.upsert({
    where: { email: "sales@vietnamholiday.vn" },
    update: {},
    create: { email: "sales@vietnamholiday.vn", passwordHash: staffPass, roleId: salesMgrRole.id },
  });
  const salesEmp = await prisma.employee.upsert({
    where: { userId: salesUser.id },
    update: {},
    create: {
      userId: salesUser.id,
      departmentId: salesInbDept.id,
      employeeCode: "VH-EMP-003",
      fullName: "Nguyễn Thu Hà",
      phone: "0987654321",
      position: "Trưởng phòng Kinh doanh",
    },
  });

  const opsUser = await prisma.user.upsert({
    where: { email: "ops@vietnamholiday.vn" },
    update: {},
    create: { email: "ops@vietnamholiday.vn", passwordHash: staffPass, roleId: opsMgrRole.id },
  });
  const opsEmp = await prisma.employee.upsert({
    where: { userId: opsUser.id },
    update: {},
    create: {
      userId: opsUser.id,
      departmentId: opsDept.id,
      employeeCode: "VH-EMP-004",
      fullName: "Lê Hoàng Nam",
      phone: "0934567890",
      position: "Trưởng phòng Điều hành",
    },
  });

  // Skip duplicating business records if already seeded
  const existingTour = await prisma.tour.findUnique({ where: { code: "VH-DOM-HLNB-3D" } });
  if (existingTour) {
    console.log("Demo business records already exist. Skipping duplicate creation.");
    return;
  }

  // 2. Tour Types
  const domGroupType = await prisma.tourType.findUniqueOrThrow({ where: { code: "DOM_GROUP" } });
  const domCorpType = await prisma.tourType.findUniqueOrThrow({ where: { code: "DOM_CORP" } });
  const inbGitType = await prisma.tourType.findUniqueOrThrow({ where: { code: "INB_GIT" } });
  const inbFitType = await prisma.tourType.findUniqueOrThrow({ where: { code: "INB_FIT" } });

  // 3. Tour Products (Domestic & Inbound)
  const tourDom1 = await prisma.tour.create({
    data: {
      code: "VH-DOM-HLNB-3D",
      name: "Hà Nội - Vịnh Hạ Long - Tràng An Ninh Bình 3N2Đ (4 Sao)",
      businessLine: BusinessLine.DOMESTIC,
      tourTypeId: domGroupType.id,
      departureCity: "Hà Nội",
      destinations: ["Hạ Long", "Ninh Bình"],
      durationDays: 3,
      durationNights: 2,
      minPax: 10,
      maxPax: 40,
      basePrice: 4650000,
      currencyCode: "VND",
      status: "ACTIVE",
      inclusions: "Xe 29-45 chỗ, Du thuyền 4* Hạ Long, Khách sạn 4* Ninh Bình, 5 bữa chính, HDV, Bảo hiểm.",
      exclusions: "Đồ uống, Chi phí cá nhân, VAT.",
      versions: {
        create: {
          versionNumber: 1,
          changeSummary: "Chương trình tiêu chuẩn 2026",
          itineraryDays: {
            create: [
              { dayNumber: 1, title: "Hà Nội - Hạ Long - Du thuyền ngủ đêm", meals: "Trưa, Tối", overnightCity: "Hạ Long" },
              { dayNumber: 2, title: "Vịnh Hạ Long - Ninh Bình - Hang Múa", meals: "Sáng, Trưa, Tối", overnightCity: "Ninh Bình" },
              { dayNumber: 3, title: "Tràng An - Bái Đính - Trở về Hà Nội", meals: "Sáng, Trưa", overnightCity: "Hà Nội" },
            ],
          },
        },
      },
    },
  });

  const tourDom2 = await prisma.tour.create({
    data: {
      code: "VH-DOM-PQMICE-4D",
      name: "Phú Quốc Teambuilding & Gala Dinner Doanh nghiệp 4N3Đ (5 Sao)",
      businessLine: BusinessLine.DOMESTIC,
      tourTypeId: domCorpType.id,
      departureCity: "TP. Hồ Chí Minh",
      destinations: ["Phú Quốc", "Hòn Thơm", "Grand World"],
      durationDays: 4,
      durationNights: 3,
      minPax: 20,
      maxPax: 100,
      basePrice: 7850000,
      currencyCode: "VND",
      status: "ACTIVE",
      versions: { create: { versionNumber: 1, changeSummary: "Gói MICE doanh nghiệp" } },
    },
  });

  const tourInb1 = await prisma.tour.create({
    data: {
      code: "VH-INB-DNHA-5D",
      name: "Central Vietnam Heritage: Da Nang - Ba Na Hills - Hoi An 5D4N",
      businessLine: BusinessLine.INBOUND,
      tourTypeId: inbGitType.id,
      departureCity: "Da Nang International Airport",
      destinations: ["Da Nang", "Ba Na Hills", "Hoi An", "Hue"],
      durationDays: 5,
      durationNights: 4,
      minPax: 10,
      maxPax: 35,
      basePrice: 485,
      currencyCode: "USD",
      status: "ACTIVE",
      versions: { create: { versionNumber: 1, changeSummary: "Korea & Japan Market GIT" } },
    },
  });

  const tourInb2 = await prisma.tour.create({
    data: {
      code: "VH-INB-VNCROSS-8D",
      name: "Essential Vietnam Luxury Discovery: Hanoi - Halong - Hoi An - Saigon 8D7N",
      businessLine: BusinessLine.INBOUND,
      tourTypeId: inbFitType.id,
      departureCity: "Noi Bai Airport (HAN)",
      destinations: ["Hanoi", "Halong Bay", "Hoi An", "Ho Chi Minh City"],
      durationDays: 8,
      durationNights: 7,
      minPax: 2,
      maxPax: 16,
      basePrice: 1290,
      currencyCode: "USD",
      status: "ACTIVE",
      versions: { create: { versionNumber: 1, changeSummary: "Europe Luxury FIT" } },
    },
  });

  // 4. Customers & Travel Agents
  const cusCorp = await prisma.customer.create({
    data: {
      code: "VH-CUS-2026-001",
      customerType: CustomerType.CORPORATE,
      fullName: "Công ty Cổ phần Công nghệ Minh Phát",
      phone: "0904112233",
      email: "hr@minhphattech.vn",
      nationality: "Việt Nam",
      language: "Tiếng Việt",
      source: CustomerSource.REFERRAL,
      assignedSalesId: salesEmp.id,
      totalSpentVnd: 235500000,
    },
  });

  const cusDom = await prisma.customer.create({
    data: {
      code: "VH-CUS-2026-002",
      customerType: CustomerType.DOMESTIC,
      fullName: "Phạm Anh Tuấn",
      phone: "0918556677",
      email: "tuan.pham@gmail.com",
      nationality: "Việt Nam",
      language: "Tiếng Việt",
      source: CustomerSource.FACEBOOK,
      assignedSalesId: salesEmp.id,
      totalSpentVnd: 69750000,
    },
  });

  const cusInb = await prisma.customer.create({
    data: {
      code: "VH-CUS-2026-003",
      customerType: CustomerType.INBOUND,
      fullName: "Sophie Laurent",
      passportName: "LAURENT SOPHIE MARIE",
      phone: "+33 6 45 78 90 12",
      email: "sophie.laurent@orange.fr",
      nationality: "France",
      language: "French / English",
      countryOfResidence: "France",
      dietaryRequirements: "Vegetarian",
      source: CustomerSource.WEBSITE,
      assignedSalesId: salesEmp.id,
      totalSpentVnd: 131322000,
    },
  });

  const agentKorea = await prisma.travelAgent.create({
    data: {
      code: "VH-AGT-KR-001",
      companyName: "Seoul Star Holidays Co., Ltd",
      country: "South Korea",
      market: InboundMarket.SOUTH_KOREA,
      preferredLanguage: "Korean / English",
      paymentTerms: "50% deposit upon confirmation, 50% 14 days prior arrival",
      defaultCommissionRate: 12,
      creditLimitVnd: 500000000,
      assignedSalesId: salesEmp.id,
      contacts: {
        create: {
          fullName: "Park Ji-hoon",
          role: "Outbound Manager",
          email: "jihun.park@seoulstarholidays.kr",
          phone: "+82 10 9988 7766",
          isPrimary: true,
        },
      },
    },
  });

  const agentEu = await prisma.travelAgent.create({
    data: {
      code: "VH-AGT-EU-002",
      companyName: "EuroAsia Voyages Paris",
      country: "France",
      market: InboundMarket.EUROPE,
      preferredLanguage: "French / English",
      paymentTerms: "Bank transfer TT 10 days before arrival",
      defaultCommissionRate: 15,
      creditLimitVnd: 800000000,
      assignedSalesId: salesEmp.id,
      contacts: {
        create: {
          fullName: "Claire Moreau",
          role: "Vietnam Product Manager",
          email: "c.moreau@euroasiavoyages.fr",
          phone: "+33 1 42 68 55 00",
          isPrimary: true,
        },
      },
    },
  });

  // 5. Suppliers, Guides & Vehicles
  const supHotel = await prisma.supplier.create({
    data: {
      code: "VH-SUP-HTL-01",
      name: "Vinpearl Resort & Spa Phú Quốc",
      supplierType: SupplierType.HOTEL,
      city: "Phú Quốc",
      contactName: "Ms. Ngọc Anh",
      phone: "0297 3550 550",
      paymentTerms: "Thanh toán trước check-in 7 ngày",
    },
  });

  const supCruise = await prisma.supplier.create({
    data: {
      code: "VH-SUP-CRS-02",
      name: "Ambassador Cruise Hạ Long",
      supplierType: SupplierType.EXPERIENCE,
      city: "Hạ Long",
      contactName: "Mr. Đức Mạnh",
      phone: "0203 3846 888",
      paymentTerms: "Cọc 50%, tất toán trước khởi hành 5 ngày",
    },
  });

  const supTransport = await prisma.supplier.create({
    data: {
      code: "VH-SUP-TRP-03",
      name: "Nhà xe Du lịch Hải Vân Express",
      supplierType: SupplierType.TRANSPORT,
      city: "Hà Nội / Đà Nẵng",
      contactName: "Mr. Hùng",
      phone: "0903224466",
      paymentTerms: "Công nợ đối chiếu cuối tháng",
    },
  });

  const guideViEn = await prisma.guide.create({
    data: {
      code: "VH-GD-001",
      fullName: "Nguyễn Đức Anh",
      phone: "0913445566",
      guideType: GuideType.BOTH,
      licenseNumber: "101245890",
      operatingRegions: ["Miền Bắc", "Miền Trung"],
      defaultDailyRateVnd: 1500000,
      languages: {
        create: [
          { languageCode: "VI", proficiency: "NATIVE" },
          { languageCode: "EN", proficiency: "FLUENT" },
        ],
      },
    },
  });

  const guideKo = await prisma.guide.create({
    data: {
      code: "VH-GD-002",
      fullName: "Trần Thanh Hương",
      phone: "0988776655",
      guideType: GuideType.INBOUND,
      licenseNumber: "202567123",
      operatingRegions: ["Đà Nẵng", "Hội An", "Huế"],
      defaultDailyRateVnd: 2200000,
      languages: {
        create: [
          { languageCode: "VI", proficiency: "NATIVE" },
          { languageCode: "KO", proficiency: "FLUENT" },
          { languageCode: "EN", proficiency: "FLUENT" },
        ],
      },
    },
  });

  const vehicle45 = await prisma.vehicle.create({
    data: {
      plateNumber: "29B-886.99",
      vehicleType: VehicleType.SEAT_45,
      seatCapacity: 45,
      ownership: VehicleOwnership.SUPPLIER,
      supplierId: supTransport.id,
      defaultDailyCostVnd: 4500000,
    },
  });

  const vehicle29 = await prisma.vehicle.create({
    data: {
      plateNumber: "43B-552.18",
      vehicleType: VehicleType.SEAT_29,
      seatCapacity: 29,
      ownership: VehicleOwnership.SUPPLIER,
      supplierId: supTransport.id,
      defaultDailyCostVnd: 3200000,
    },
  });

  // 6. Departures, Bookings, Quotations, Payments, Expenses & Alerts
  const now = new Date();
  const addDays = (d: number) => new Date(now.getTime() + d * 86400000);

  // Departure 1: Operating Domestic MICE (with Guide, Vehicle, Paid & Expenses)
  const dep1 = await prisma.departure.create({
    data: {
      code: "VH-DEP-2026-001",
      tourId: tourDom2.id,
      businessLine: BusinessLine.DOMESTIC,
      departureDate: addDays(-1),
      returnDate: addDays(3),
      maxCapacity: 45,
      bookedPax: 30,
      opsStaffId: opsEmp.id,
      status: "OPERATING",
      operationSheet: { create: { meetingPoint: "Sân bay Tân Sơn Nhất - Ga Quốc Nội", meetingTime: "06:30" } },
      guideAssignments: {
        create: {
          guideId: guideViEn.id,
          startDate: addDays(-1),
          endDate: addDays(3),
          dailyRateVnd: 1500000,
          totalFeeVnd: 6000000,
          status: "CONFIRMED",
        },
      },
      vehicleAssignments: {
        create: {
          vehicleId: vehicle45.id,
          supplierId: supTransport.id,
          startDate: addDays(-1),
          endDate: addDays(3),
          plannedCostVnd: 18000000,
          status: "CONFIRMED",
        },
      },
    },
  });

  const bk1 = await prisma.booking.create({
    data: {
      code: "VH-BK-2026-001",
      businessLine: BusinessLine.DOMESTIC,
      tourId: tourDom2.id,
      departureId: dep1.id,
      customerId: cusCorp.id,
      bookingSource: CustomerSource.REFERRAL,
      departureDate: addDays(-1),
      returnDate: addDays(3),
      adultCount: 30,
      totalPax: 30,
      currencyCode: "VND",
      exchangeRate: 1,
      totalAmountOriginal: 235500000,
      totalAmountVnd: 235500000,
      depositRequiredOriginal: 100000000,
      paidAmountOriginal: 235500000,
      balanceDueOriginal: 0,
      salesStaffId: salesEmp.id,
      status: "OPERATING",
    },
  });

  await prisma.payment.create({
    data: {
      receiptNo: "VH-PT-2026-001",
      bookingId: bk1.id,
      customerId: cusCorp.id,
      paymentType: PaymentType.FINAL,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      currencyCode: "VND",
      originalAmount: 235500000,
      exchangeRate: 1,
      vndAmount: 235500000,
      paymentDate: addDays(-5),
      referenceNo: "VCB-2026-88912",
    },
  });

  await prisma.expense.createMany({
    data: [
      {
        voucherNo: "VH-PC-2026-001",
        departureId: dep1.id,
        supplierId: supHotel.id,
        category: ExpenseCategory.HOTEL,
        expenseStage: ExpenseStage.PLANNED,
        currencyCode: "VND",
        originalAmount: 145000000,
        exchangeRate: 1,
        vndAmount: 145000000,
        incurredDate: addDays(-1),
        notes: "Dự toán Vinpearl Phú Quốc 15 phòng x 3 đêm + Gala",
      },
      {
        voucherNo: "VH-PC-2026-002",
        departureId: dep1.id,
        supplierId: supHotel.id,
        category: ExpenseCategory.HOTEL,
        expenseStage: ExpenseStage.ACTUAL,
        currencyCode: "VND",
        originalAmount: 148500000,
        exchangeRate: 1,
        vndAmount: 148500000,
        incurredDate: addDays(-1),
        notes: "Chi phí thực tế khách sạn + phát sinh âm thanh Gala",
      },
      {
        voucherNo: "VH-PC-2026-003",
        departureId: dep1.id,
        supplierId: supTransport.id,
        category: ExpenseCategory.TRANSPORT,
        expenseStage: ExpenseStage.ACTUAL,
        currencyCode: "VND",
        originalAmount: 18000000,
        exchangeRate: 1,
        vndAmount: 18000000,
        incurredDate: addDays(-1),
        notes: "Xe 45 chỗ 4 ngày",
      },
    ],
  });

  // Departure 2: Upcoming Inbound Korea GIT (in 5 days — has Korean Guide & 29-seat bus, partially paid in USD)
  const dep2 = await prisma.departure.create({
    data: {
      code: "VH-DEP-2026-002",
      tourId: tourInb1.id,
      businessLine: BusinessLine.INBOUND,
      departureDate: addDays(5),
      returnDate: addDays(9),
      maxCapacity: 29,
      bookedPax: 21,
      opsStaffId: opsEmp.id,
      status: "CONFIRMED",
      operationSheet: { create: { meetingPoint: "Da Nang Airport - Gate A2", meetingTime: "10:15" } },
      guideAssignments: {
        create: {
          guideId: guideKo.id,
          startDate: addDays(5),
          endDate: addDays(9),
          dailyRateVnd: 2200000,
          totalFeeVnd: 11000000,
          status: "CONFIRMED",
        },
      },
      vehicleAssignments: {
        create: {
          vehicleId: vehicle29.id,
          supplierId: supTransport.id,
          startDate: addDays(5),
          endDate: addDays(9),
          plannedCostVnd: 16000000,
          status: "CONFIRMED",
        },
      },
    },
  });

  const bk2 = await prisma.booking.create({
    data: {
      code: "VH-BK-2026-002",
      businessLine: BusinessLine.INBOUND,
      tourId: tourInb1.id,
      departureId: dep2.id,
      travelAgentId: agentKorea.id,
      bookingSource: CustomerSource.AGENT,
      departureDate: addDays(5),
      returnDate: addDays(9),
      adultCount: 20,
      focCount: 1,
      totalPax: 21,
      currencyCode: "USD",
      exchangeRate: 25450,
      totalAmountOriginal: 9700,
      totalAmountVnd: 246865000,
      depositRequiredOriginal: 4850,
      paidAmountOriginal: 4850,
      balanceDueOriginal: 4850,
      salesStaffId: salesEmp.id,
      status: "PARTIALLY_PAID",
      specialRequests: "20+1 FOC Tour Leader. Korean speaking guide required.",
    },
  });

  await prisma.payment.create({
    data: {
      receiptNo: "VH-PT-2026-002",
      bookingId: bk2.id,
      travelAgentId: agentKorea.id,
      paymentType: PaymentType.DEPOSIT,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      currencyCode: "USD",
      originalAmount: 4850,
      exchangeRate: 25300,
      vndAmount: 122705000,
      fxGainLossVnd: -727500,
      paymentDate: addDays(-3),
      referenceNo: "SWIFT-KR-2026-441",
    },
  });

  await prisma.customerReceivable.create({
    data: {
      bookingId: bk2.id,
      travelAgentId: agentKorea.id,
      currencyCode: "USD",
      totalDueOriginal: 9700,
      paidOriginal: 4850,
      outstandingOriginal: 4850,
      outstandingVnd: 123432500,
      dueDate: addDays(2),
      status: "PARTIAL",
    },
  });

  // Departure 3: Upcoming Domestic in 4 days — INTENTIONALLY missing Guide & Vehicle so Operational Alerts light up!
  const dep3 = await prisma.departure.create({
    data: {
      code: "VH-DEP-2026-003",
      tourId: tourDom1.id,
      businessLine: BusinessLine.DOMESTIC,
      departureDate: addDays(4),
      returnDate: addDays(6),
      maxCapacity: 29,
      bookedPax: 15,
      opsStaffId: opsEmp.id,
      status: "CONFIRMED",
      operationSheet: { create: { meetingPoint: "Nhà Hát Lớn Hà Nội", meetingTime: "07:30" } },
      serviceOrders: {
        create: {
          code: "VH-SO-2026-001",
          supplierId: supCruise.id,
          serviceCategory: ExpenseCategory.HOTEL,
          serviceDateFrom: addDays(4),
          serviceDateTo: addDays(5),
          quantity: 8,
          unitCostOriginal: 3500000,
          currencyCode: "VND",
          exchangeRate: 1,
          plannedCostVnd: 28000000,
          cancellationDeadline: addDays(2),
          status: "REQUESTED",
          notes: "Chờ du thuyền xác nhận cabin view vịnh",
        },
      },
    },
  });

  await prisma.booking.create({
    data: {
      code: "VH-BK-2026-003",
      businessLine: BusinessLine.DOMESTIC,
      tourId: tourDom1.id,
      departureId: dep3.id,
      customerId: cusDom.id,
      bookingSource: CustomerSource.FACEBOOK,
      departureDate: addDays(4),
      returnDate: addDays(6),
      adultCount: 15,
      totalPax: 15,
      currencyCode: "VND",
      exchangeRate: 1,
      totalAmountOriginal: 69750000,
      totalAmountVnd: 69750000,
      depositRequiredOriginal: 25000000,
      paidAmountOriginal: 25000000,
      balanceDueOriginal: 44750000,
      salesStaffId: salesEmp.id,
      status: "PARTIALLY_PAID",
    },
  });

  // Quotation expiring in 2 days (Inbound Europe FIT)
  await prisma.quotation.create({
    data: {
      code: "VH-QT-2026-001",
      businessLine: BusinessLine.INBOUND,
      title: "Luxury Vietnam 8D7N — EuroAsia Voyages (4 Pax FIT)",
      tourId: tourInb2.id,
      customerId: cusInb.id,
      travelAgentId: agentEu.id,
      departureDate: addDays(25),
      returnDate: addDays(32),
      validUntil: addDays(2),
      currencyCode: "USD",
      exchangeRate: 25450,
      salesStaffId: salesEmp.id,
      status: "SENT",
      versions: {
        create: {
          versionNumber: 1,
          pricingMode: "MARGIN",
          targetProfitPercent: 22,
          totalCostVnd: 102431160,
          totalSellOriginal: 5160,
          totalSellVnd: 131322000,
          estimatedProfitVnd: 28890840,
          paxTiers: {
            create: {
              tierLabel: "4 khách FIT",
              payingPax: 4,
              focPax: 0,
              totalCostVnd: 102431160,
              sellPricePerPaxOriginal: 1290,
              totalSellOriginal: 5160,
              estimatedProfitVnd: 28890840,
            },
          },
          items: {
            create: [
              {
                category: ExpenseCategory.HOTEL,
                description: "5-Star Boutique Hotels & Halong Luxury Cruise (2 rooms x 7 nights)",
                costBasis: "PER_ROOM",
                quantity: 7,
                unitCostOriginal: 4500000,
                currencyCode: "VND",
                exchangeRate: 1,
                totalCostVnd: 63000000,
              },
              {
                category: ExpenseCategory.TRANSPORT,
                description: "Private Limousine & Airport Transfers",
                costBasis: "PER_GROUP",
                quantity: 8,
                unitCostOriginal: 2800000,
                currencyCode: "VND",
                exchangeRate: 1,
                totalCostVnd: 22400000,
              },
            ],
          },
        },
      },
    },
  });

  // Operation Tasks (1 overdue for alert demo)
  await prisma.operationTask.createMany({
    data: [
      {
        departureId: dep3.id,
        phase: TaskPhase.PRE_TOUR,
        title: "Chốt danh sách bảo hiểm & phân công xe 29 chỗ đoàn Hạ Long",
        assignedToId: opsEmp.id,
        dueDate: addDays(-1),
        priority: TaskPriority.URGENT,
        status: "TODO",
      },
      {
        departureId: dep2.id,
        phase: TaskPhase.PRE_TOUR,
        title: "Gửi biển đón sân bay & xác nhận thực đơn Hàn Quốc tại Hội An",
        assignedToId: opsEmp.id,
        dueDate: addDays(2),
        priority: TaskPriority.HIGH,
        status: "IN_PROGRESS",
      },
    ],
  });

  console.log("Realistic demo data seeded successfully!");
}

main()
  .catch((e) => {
    console.error("Demo seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
