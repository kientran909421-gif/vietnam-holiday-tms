"use client";

import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { sendJson } from "@/lib/client-api";
import {
  currencyFields,
  EXPENSE_CATEGORIES,
  fillRate,
  MEAL_TYPES,
  PAYERS,
  type RateRow,
  toOptions,
  withEmpty,
} from "@/lib/form-options";
import type { DossierOrder } from "./types";

/** Service category that fits each type of supplier. */
const CATEGORY_OF: Record<string, string> = {
  HOTEL: "HOTEL",
  RESTAURANT: "RESTAURANT",
  TRANSPORT: "TRANSPORT",
  GUIDE_AGENCY: "GUIDE",
  ATTRACTION: "TICKET",
  EXPERIENCE: "TICKET",
  AIRLINE: "FLIGHT",
};

const nightsBetween = (from: string, to: string) =>
  Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) || 1);

const detailFields = (values: FormValues) => [
  {
    name: "serviceName",
    label: "Tên dịch vụ",
    placeholder: values.serviceCategory === "HOTEL" ? "Hạng phòng" : "Tùy chọn",
  },
  {
    name: "payer",
    label: "Người trả tiền",
    type: "select" as const,
    options: toOptions(PAYERS),
  },
  ...(values.serviceCategory === "RESTAURANT"
    ? [
        {
          name: "mealType",
          label: "Bữa ăn",
          type: "select" as const,
          options: withEmpty("-- Không ghi --", toOptions(MEAL_TYPES)),
        },
        {
          name: "menu",
          label: "Thực đơn",
          type: "textarea" as const,
          hint: "Mỗi món một dòng, in ra bảng kiểm tra thực đơn.",
        },
      ]
    : []),
  { name: "notes", label: "Ghi chú cho HDV", wide: true, placeholder: "Nước uống, bàn, người liên hệ" },
];

interface Props {
  departure: {
    id: string;
    code: string;
    departureDate: string;
    returnDate: string;
    bookings: Array<{ id: string; code: string; status: string }>;
  };
  suppliers: Array<{ id: string; name: string; supplierType?: string }>;
  rates?: RateRow[];
  /** Given to correct an order. Its price is changed by cancelling and ordering again. */
  order?: DossierOrder;
  onDone: () => void;
  onClose: () => void;
}

export function ServiceOrderDialog({ departure, suppliers, rates, order, onDone, onClose }: Props) {
  if (order) {
    return (
      <FormDialog
        title={`Sửa dịch vụ ${order.code}`}
        description="Muốn đổi giá hoặc số lượng, hãy hủy đơn này và đặt lại."
        initial={{
          serviceCategory: order.serviceCategory,
          serviceName: order.serviceName ?? "",
          payer: order.payer,
          mealType: order.mealType ?? "",
          menu: order.menu ?? "",
          confirmationCode: order.confirmationCode ?? "",
          notes: order.notes ?? "",
        }}
        fields={(values) => [
          ...detailFields(values),
          { name: "confirmationCode", label: "Mã xác nhận của nhà cung cấp" },
        ]}
        onSubmit={async (values) => {
          await sendJson("PATCH", "/api/service-orders", { ...values, id: order.id });
          onDone();
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <FormDialog
      title={`Đặt dịch vụ: ${departure.code}`}
      description="Chi phí dự kiến = số lượng x số đêm x đơn giá."
      initial={{
        serviceCategory: "HOTEL",
        payer: "COMPANY",
        serviceDateFrom: departure.departureDate.slice(0, 10),
        serviceDateTo: departure.returnDate.slice(0, 10),
        nights: String(
          nightsBetween(departure.departureDate.slice(0, 10), departure.returnDate.slice(0, 10))
        ),
        quantity: "1",
        currencyCode: "VND",
        exchangeRate: "1",
      }}
      fields={(values) => [
        {
          name: "supplierId",
          label: "Nhà cung cấp",
          type: "select",
          required: true,
          options: withEmpty(
            "-- Chọn --",
            suppliers.map((s) => ({ value: s.id, label: s.name }))
          ),
        },
        {
          name: "serviceCategory",
          label: "Loại dịch vụ",
          type: "select",
          options: toOptions(EXPENSE_CATEGORIES),
        },
        { name: "serviceDateFrom", label: "Từ ngày", type: "date", required: true },
        { name: "serviceDateTo", label: "Đến ngày", type: "date", required: true },
        {
          name: "quantity",
          label: values.serviceCategory === "HOTEL" ? "Số phòng" : "Số lượng",
          type: "number",
          required: true,
        },
        ...(values.serviceCategory === "HOTEL"
          ? [
              {
                name: "nights",
                label: "Số đêm",
                type: "number" as const,
                min: 1,
                required: true,
              },
            ]
          : []),
        {
          name: "unitCostOriginal",
          label: `Đơn giá (${values.currencyCode})`,
          type: "number",
          required: true,
        },
        ...currencyFields(values),
        ...detailFields(values),
        {
          name: "bookingId",
          label: "Cho riêng Booking",
          type: "select",
          options: withEmpty(
            "Cả đoàn",
            departure.bookings
              .filter((b) => b.status !== "CANCELLED" && b.status !== "REFUNDED")
              .map((b) => ({ value: b.id, label: b.code }))
          ),
        },
        { name: "cancellationDeadline", label: "Hạn hủy không phạt", type: "date" },
      ]}
      onFieldChange={(values, name) => {
        if (name === "supplierId") {
          const type = suppliers.find((s) => s.id === values.supplierId)?.supplierType;
          const category = type && CATEGORY_OF[type];
          if (!category || category === values.serviceCategory) return values;
          values = { ...values, serviceCategory: category };
          name = "serviceCategory";
        }
        if (name === "serviceCategory" && values.serviceCategory !== "HOTEL") {
          // A meal or a ticket is for one day, a hotel for several nights.
          return { ...values, serviceDateTo: values.serviceDateFrom };
        }
        if (name === "serviceDateFrom" || name === "serviceDateTo" || name === "serviceCategory") {
          const next =
            values.serviceDateTo < values.serviceDateFrom ||
            (name === "serviceDateFrom" && values.serviceCategory !== "HOTEL")
              ? { ...values, serviceDateTo: values.serviceDateFrom }
              : values;
          return { ...next, nights: String(nightsBetween(next.serviceDateFrom, next.serviceDateTo)) };
        }
        return fillRate(values, name, rates);
      }}
      submitLabel="Đặt dịch vụ"
      onSubmit={async (values) => {
        await sendJson("POST", "/api/service-orders", {
          ...values,
          departureId: departure.id,
          nights: values.serviceCategory === "HOTEL" ? values.nights : 1,
          mealType: values.serviceCategory === "RESTAURANT" ? values.mealType : "",
          bookingId: values.bookingId || null,
          cancellationDeadline: values.cancellationDeadline || null,
        });
        onDone();
      }}
      onClose={onClose}
    />
  );
}
