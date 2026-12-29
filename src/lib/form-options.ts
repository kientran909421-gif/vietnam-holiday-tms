import type { FormField, FormValues } from "@/components/ui/form-dialog";

type Option = { value: string; label: string };

export const toOptions = (labels: Record<string, string>): Option[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

export const withEmpty = (label: string, options: Option[]): Option[] => [
  { value: "", label },
  ...options,
];

export interface RateRow {
  fromCurrency: string;
  buyRate: string;
  sellRate: string;
}

export const CURRENCIES = ["VND", "USD", "TWD", "CNY", "EUR", "KRW", "JPY"];

/** Currency and rate fields. The rate only shows for foreign money: VND is always 1. */
export function currencyFields(values: FormValues): FormField[] {
  const code = values.currencyCode || "VND";
  return [
    {
      name: "currencyCode",
      label: "Loại tiền",
      type: "select",
      options: CURRENCIES.map((c) => ({ value: c, label: c })),
    },
    ...(code === "VND"
      ? []
      : [
          {
            name: "exchangeRate",
            label: `Tỷ giá (1 ${code} = ? VND)`,
            type: "number" as const,
            required: true,
          },
        ]),
  ];
}

/** Fills in the latest saved rate after the currency was changed. */
export function fillRate(values: FormValues, name: string, rates: RateRow[] = []): FormValues {
  if (name !== "currencyCode") return values;
  if (values.currencyCode === "VND") return { ...values, exchangeRate: "1" };
  const rate = rates.find((r) => r.fromCurrency === values.currencyCode);
  return { ...values, exchangeRate: rate ? String(Number(rate.sellRate)) : "" };
}

export const EXPENSE_CATEGORIES = {
  HOTEL: "Khách sạn",
  TRANSPORT: "Xe",
  RESTAURANT: "Nhà hàng",
  GUIDE: "Hướng dẫn viên",
  TICKET: "Vé tham quan",
  FLIGHT: "Vé máy bay",
  OPERATION: "Điều hành",
  INCIDENT: "Phát sinh",
  OTHER: "Khác",
};

export const PAYMENT_METHODS = {
  BANK_TRANSFER: "Chuyển khoản",
  CASH: "Tiền mặt",
  CARD: "Thẻ",
  ONLINE: "Cổng thanh toán",
};

export const PAYMENT_TYPES = {
  DEPOSIT: "Đặt cọc",
  INSTALLMENT: "Thanh toán từng phần",
  FINAL: "Thanh toán hết",
  EXTRA: "Thu thêm",
};

export const BOOKING_STATUS_LABELS: Record<string, string> = {
  NEW: "Mới",
  PENDING: "Chờ xử lý",
  QUOTATION_SENT: "Đã gửi báo giá",
  CONFIRMED: "Đã xác nhận",
  PARTIALLY_PAID: "Đã thu một phần",
  FULLY_PAID: "Đã thu đủ",
  OPERATING: "Đang đi tour",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  REFUNDED: "Đã hoàn tiền",
};

export const DEPARTURE_STATUS_LABELS: Record<string, string> = {
  PLANNED: "Dự kiến",
  CONFIRMED: "Đã xác nhận",
  OPERATING: "Đang chạy",
  COMPLETED: "Hoàn thành",
  SETTLED: "Đã quyết toán",
  CANCELLED: "Đã hủy",
};

export const REFUND_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt, chờ chi",
  REJECTED: "Từ chối",
  PAID: "Đã hoàn tiền",
};

export const VEHICLE_TYPES = {
  SEAT_4: "Xe 4 chỗ",
  SEAT_7: "Xe 7 chỗ",
  SEAT_16: "Xe 16 chỗ",
  SEAT_29: "Xe 29 chỗ",
  SEAT_35: "Xe 35 chỗ",
  SEAT_45: "Xe 45 chỗ",
  LIMOUSINE: "Limousine",
};

export const SUPPLIER_TYPES = {
  HOTEL: "Khách sạn",
  RESTAURANT: "Nhà hàng",
  TRANSPORT: "Nhà xe",
  GUIDE_AGENCY: "Đơn vị cung cấp HDV",
  ATTRACTION: "Điểm tham quan",
  EXPERIENCE: "Đơn vị trải nghiệm",
  AIRLINE: "Hàng không",
  OTHER: "Khác",
};

export const PASSENGER_TYPES = {
  ADULT: "Người lớn",
  CHILD: "Trẻ em",
  INFANT: "Em bé",
  TOUR_LEADER: "Trưởng đoàn (T/L)",
  FOC: "Miễn phí (FOC)",
};

export const PAYERS = { COMPANY: "Công ty thanh toán (CTTT)", GUIDE: "HDV thanh toán" };

export const MEAL_TYPES = { BREAKFAST: "Ăn sáng", LUNCH: "Ăn trưa", DINNER: "Ăn tối" };

export const INCOME_TYPES = {
  TIP: "Tiền tip",
  HEAD_FEE: "Phí đầu khách",
  VISA: "Visa",
  OPTIONAL_TOUR: "Tour tự chọn",
  SHOPPING: "Mua sắm",
  OTHER: "Khác",
};

export const BUSINESS_LINES = { DOMESTIC: "Nội địa", INBOUND: "Quốc tế (Inbound)" };

export const SERVICE_ORDER_STATUS: Record<string, string> = {
  DRAFT: "Nháp",
  REQUESTED: "Chờ NCC xác nhận",
  CONFIRMED: "Đã xác nhận",
  COMPLETED: "Đã sử dụng",
  CANCELLED: "Đã hủy",
};
