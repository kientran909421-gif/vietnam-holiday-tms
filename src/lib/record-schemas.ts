import { z } from "zod";
import {
  CustomerSource,
  CustomerType,
  GuideType,
  InboundMarket,
  LanguageProficiency,
  SupplierType,
  TourStatus,
  VehicleOwnership,
  VehicleType,
} from "@prisma/client";
import { currencyCodeSchema, dateOnlySchema, toDate } from "@/lib/validation";

/** Shared by the create and edit endpoints, so both accept exactly the same values. */

/** Only the people who prepare the guide's contract may see these. */
export const GUIDE_PRIVATE = { idCardNumber: true, dateOfBirth: true } as const;

/** An empty date field clears the date. */
const optionalDate = dateOnlySchema
  .or(z.literal(""))
  .nullable()
  .transform((v) => (v ? toDate(v) : null))
  .optional();

export const createCustomerSchema = z.object({
  customerType: z.nativeEnum(CustomerType),
  fullName: z.string().min(2, "Vui lòng nhập họ tên"),
  passportName: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email("Email không hợp lệ").optional().or(z.literal("")),
  nationality: z.string().optional().nullable(),
  language: z.string().optional().nullable(),
  countryOfResidence: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  taxCode: z.string().optional().nullable(),
  source: z.nativeEnum(CustomerSource).default("OTHER"),
  dietaryRequirements: z.string().optional().nullable(),
  specialRequests: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const createAgentSchema = z.object({
  companyName: z.string().min(2, "Vui lòng nhập tên công ty đại lý"),
  country: z.string().min(2, "Vui lòng nhập quốc gia"),
  market: z.nativeEnum(InboundMarket).default("OTHER"),
  website: z.string().optional().nullable(),
  preferredLanguage: z.string().optional().nullable(),
  paymentTerms: z.string().optional().nullable(),
  defaultCommissionRate: z.coerce.number().min(0).max(50).default(0),
  creditLimitVnd: z.coerce.number().min(0).default(0),
  contactName: z.string().optional().nullable(),
  contactEmail: z.string().email("Email liên hệ không hợp lệ").optional().or(z.literal("")),
  contactPhone: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const createSupplierSchema = z.object({
  name: z.string().min(2),
  supplierType: z.nativeEnum(SupplierType),
  city: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  contactName: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email().optional().or(z.literal("")),
  paymentTerms: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const createGuideSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(8),
  email: z.string().email().optional().or(z.literal("")),
  guideType: z.nativeEnum(GuideType).default("BOTH"),
  licenseNumber: z.string().optional().nullable(),
  licenseExpiry: optionalDate,
  foreignName: z.string().trim().optional().nullable(),
  dateOfBirth: optionalDate,
  /** Printed on the guide's contract. A wrong length is the usual typing mistake. */
  idCardNumber: z
    .string()
    .trim()
    .regex(/^(\d{9}|\d{12})$/, "Số CCCD phải có 12 chữ số (CMND cũ 9 chữ số)")
    .or(z.literal(""))
    .optional()
    .nullable(),
  operatingRegions: z.array(z.string()).default(["Miền Bắc"]),
  defaultDailyRateVnd: z.coerce.number().min(0).default(1000000),
  languages: z
    .array(
      z.object({
        languageCode: z.string().min(2).max(10),
        proficiency: z.nativeEnum(LanguageProficiency).default("FLUENT"),
      })
    )
    .default([{ languageCode: "VI", proficiency: "NATIVE" }]),
});

export const createVehicleSchema = z.object({
  plateNumber: z.string().min(4, "Vui lòng nhập biển số xe"),
  vehicleType: z.nativeEnum(VehicleType),
  seatCapacity: z.coerce.number().int().min(4).max(60),
  ownership: z.nativeEnum(VehicleOwnership).default("SUPPLIER"),
  supplierId: z.string().uuid().optional().nullable(),
  defaultDailyCostVnd: z.coerce.number().min(0).default(2500000),
});

export const itineraryDaySchema = z.object({
  dayNumber: z.coerce.number().int().min(1),
  title: z.string().min(2),
  description: z.string().optional().nullable(),
  meals: z.string().optional().nullable(),
  hotelStandard: z.string().optional().nullable(),
  overnightCity: z.string().optional().nullable(),
});

export const createTourSchema = z.object({
  name: z.string().min(3, "Tên tour tối thiểu 3 ký tự"),
  businessLine: z.enum(["DOMESTIC", "INBOUND"]),
  tourTypeId: z.string().uuid("Vui lòng chọn loại tour"),
  departureCity: z.string().min(2, "Vui lòng nhập điểm khởi hành"),
  destinations: z.array(z.string()).min(1, "Vui lòng nhập ít nhất 1 điểm đến"),
  durationDays: z.coerce.number().int().min(1),
  durationNights: z.coerce.number().int().min(0),
  minPax: z.coerce.number().int().min(1).default(1),
  maxPax: z.coerce.number().int().min(1).default(40),
  basePrice: z.coerce.number().min(0),
  currencyCode: currencyCodeSchema.default("VND"),
  inclusions: z.string().optional().nullable(),
  exclusions: z.string().optional().nullable(),
  cancellationPolicy: z.string().optional().nullable(),
  status: z.nativeEnum(TourStatus).default("ACTIVE"),
  itineraryDays: z.array(itineraryDaySchema).optional().default([]),
});

type WithoutDefault<T> = T extends z.ZodDefault<infer Inner> ? Inner : T;

/**
 * The same fields for an edit, all optional. Defaults are removed: `.partial()` alone would keep
 * them, and saving one field would then reset every field that was left out.
 */
export function patchSchemaOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [
      key,
      (field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : (field as z.ZodType)).optional(),
    ])
  );
  return z.object(shape as unknown as { [K in keyof S]: z.ZodOptional<WithoutDefault<S[K]>> });
}

/** For edits: an empty text field clears the value. */
export function emptyToNull<T extends Record<string, unknown>>(data: T): T {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, value === "" ? null : value])
  ) as T;
}
