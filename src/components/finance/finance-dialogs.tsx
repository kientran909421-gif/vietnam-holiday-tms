"use client";

import { FormDialog } from "@/components/ui/form-dialog";
import { sendJson, todayVn } from "@/lib/client-api";
import {
  CURRENCIES,
  currencyFields,
  EXPENSE_CATEGORIES,
  fillRate,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  toOptions,
  withEmpty,
} from "@/lib/form-options";
import { formatCurrency } from "@/lib/utils";
import type { FinanceData, FinanceDialog } from "./finance-types";

interface Props {
  dialog: FinanceDialog;
  data: FinanceData;
  onDone: () => void;
  onClose: () => void;
}

const method = {
  name: "paymentMethod",
  label: "Hình thức",
  type: "select" as const,
  options: toOptions(PAYMENT_METHODS),
};
const reference = { name: "referenceNo", label: "Mã giao dịch / số UNC" };

export function FinanceDialogs({ dialog, data, onDone, onClose }: Props) {
  const openDepartures = data.expenseDepartures.map((d) => ({
    value: d.id,
    label: `${d.code}: ${d.tour.name}`,
  }));

  async function send(verb: "POST" | "PATCH", url: string, body: unknown) {
    await sendJson(verb, url, body);
    onDone();
  }

  switch (dialog.type) {
    case "payment": {
      const payable = data.bookings.filter(
        (b) => !["CANCELLED", "REFUNDED"].includes(b.status) && Number(b.balanceDueOriginal) > 0
      );
      const find = (id: string) => payable.find((b) => b.id === id);
      return (
        <FormDialog
          title="Ghi nhận Phiếu thu"
          description="Phiếu thu theo đúng loại tiền của Booking."
          initial={{
            paymentType: "DEPOSIT",
            paymentMethod: "BANK_TRANSFER",
            paymentDate: todayVn(),
            exchangeRate: "1",
          }}
          fields={(values) => {
            const currency = find(values.bookingId)?.currencyCode ?? "VND";
            return [
              {
                name: "bookingId",
                label: "Booking",
                type: "select",
                required: true,
                wide: true,
                options: withEmpty(
                  "-- Chọn Booking --",
                  payable.map((b) => ({
                    value: b.id,
                    label: `${b.code} (còn nợ ${formatCurrency(
                      Number(b.balanceDueOriginal),
                      b.currencyCode
                    )})`,
                  }))
                ),
              },
              {
                name: "originalAmount",
                label: `Số tiền thu (${currency})`,
                type: "number",
                required: true,
              },
              ...(currency === "VND"
                ? []
                : [
                    {
                      name: "exchangeRate",
                      label: "Tỷ giá thực thu",
                      type: "number" as const,
                      required: true,
                    },
                  ]),
              {
                name: "paymentType",
                label: "Loại thu",
                type: "select",
                options: toOptions(PAYMENT_TYPES),
              },
              method,
              { name: "paymentDate", label: "Ngày thu", type: "date", required: true },
              reference,
            ];
          }}
          onFieldChange={(values, name) => {
            const booking = name === "bookingId" ? find(values.bookingId) : undefined;
            return booking
              ? {
                  ...values,
                  exchangeRate: String(Number(booking.exchangeRate)),
                  originalAmount: String(Number(booking.balanceDueOriginal)),
                }
              : values;
          }}
          submitLabel="Lưu phiếu thu"
          onSubmit={(values, idempotencyKey) =>
            send("POST", "/api/finance/payments", {
              ...values,
              currencyCode: find(values.bookingId)?.currencyCode,
              idempotencyKey,
            })
          }
          onClose={onClose}
        />
      );
    }

    case "expense":
      return (
        <FormDialog
          title="Ghi nhận Chi phí Tour"
          initial={{
            expenseStage: "ACTUAL",
            category: "HOTEL",
            currencyCode: "VND",
            exchangeRate: "1",
            incurredDate: todayVn(),
          }}
          fields={(values) => [
            {
              name: "departureId",
              label: "Chuyến khởi hành",
              type: "select",
              required: true,
              wide: true,
              options: withEmpty("-- Chọn chuyến --", openDepartures),
            },
            {
              name: "expenseStage",
              label: "Loại chi phí",
              type: "select",
              options: toOptions({ ACTUAL: "Thực tế", PLANNED: "Dự kiến" }),
            },
            {
              name: "category",
              label: "Hạng mục",
              type: "select",
              options: toOptions(EXPENSE_CATEGORIES),
            },
            {
              name: "supplierId",
              label: "Nhà cung cấp",
              type: "select",
              wide: true,
              options: withEmpty(
                "-- Không có --",
                data.suppliers.map((s) => ({ value: s.id, label: s.name }))
              ),
            },
            ...currencyFields(values),
            {
              name: "originalAmount",
              label: `Số tiền chi (${values.currencyCode})`,
              type: "number",
              required: true,
            },
            { name: "incurredDate", label: "Ngày phát sinh", type: "date", required: true },
            { name: "notes", label: "Ghi chú", wide: true },
            { name: "paidByGuide", label: "HDV trả từ tiền tạm ứng", type: "checkbox" },
          ]}
          onFieldChange={(values, name) => fillRate(values, name, data.exchangeRates)}
          submitLabel="Lưu chi phí"
          onSubmit={(values) =>
            send("POST", "/api/finance/expenses", {
              ...values,
              paidByGuide: values.paidByGuide === "true",
              supplierId: values.supplierId || null,
            })
          }
          onClose={onClose}
        />
      );

    case "advance":
      return (
        <FormDialog
          title="Tạm ứng cho Hướng dẫn viên"
          description="Chỉ chọn được HDV đã được phân công vào chuyến."
          fields={[
            {
              name: "assignment",
              label: "Chuyến và HDV",
              type: "select",
              required: true,
              wide: true,
              options: withEmpty(
                "-- Chọn --",
                data.guideAssignments.map((a) => ({
                  value: `${a.departureId}|${a.guide.id}`,
                  label: `${a.departure.code}: ${a.guide.fullName}`,
                }))
              ),
            },
            {
              name: "issuedAmountVnd",
              label: "Số tiền tạm ứng (VND)",
              type: "number",
              required: true,
            },
            { name: "notes", label: "Ghi chú" },
          ]}
          submitLabel="Lưu tạm ứng"
          onSubmit={({ assignment, ...values }) => {
            const [departureId, guideId] = assignment.split("|");
            return send("POST", "/api/finance/advances", { ...values, departureId, guideId });
          }}
          onClose={onClose}
        />
      );

    case "rate":
      return (
        <FormDialog
          title="Cập nhật Tỷ giá"
          description="Tỷ giá mới chỉ dùng cho chứng từ lập sau này."
          initial={{ fromCurrency: "USD" }}
          fields={[
            {
              name: "fromCurrency",
              label: "Ngoại tệ",
              type: "select",
              wide: true,
              options: CURRENCIES.filter((c) => c !== "VND").map((c) => ({ value: c, label: c })),
            },
            { name: "buyRate", label: "Tỷ giá mua vào (VND)", type: "number", required: true },
            { name: "sellRate", label: "Tỷ giá bán ra (VND)", type: "number", required: true },
          ]}
          onSubmit={(values) => send("POST", "/api/finance/exchange-rates", values)}
          onClose={onClose}
        />
      );

    case "void":
      return (
        <FormDialog
          title={`Hủy phiếu thu ${dialog.payment.receiptNo}`}
          description="Chỉ dùng khi phiếu thu nhập sai. Công nợ của khách sẽ được cộng lại."
          fields={[{ name: "reason", label: "Lý do hủy", type: "textarea", required: true }]}
          submitLabel="Hủy phiếu thu"
          onSubmit={(values) =>
            send("POST", `/api/finance/payments/${dialog.payment.id}/void`, values)
          }
          onClose={onClose}
        />
      );

    case "paySupplier": {
      const p = dialog.payable;
      const rate = data.exchangeRates.find((r) => r.fromCurrency === p.currencyCode);
      return (
        <FormDialog
          title={`Trả tiền ${p.supplier.name}`}
          description={`Chuyến ${p.departure.code}, còn nợ ${formatCurrency(
            Number(p.outstandingOriginal),
            p.currencyCode
          )}.`}
          initial={{
            originalAmount: String(Number(p.outstandingOriginal)),
            exchangeRate: p.currencyCode === "VND" ? "1" : rate ? String(Number(rate.sellRate)) : "",
            paymentMethod: "BANK_TRANSFER",
            paymentDate: todayVn(),
          }}
          fields={[
            {
              name: "originalAmount",
              label: `Số tiền trả (${p.currencyCode})`,
              type: "number",
              required: true,
            },
            ...(p.currencyCode === "VND"
              ? []
              : [
                  {
                    name: "exchangeRate",
                    label: "Tỷ giá thực trả",
                    type: "number" as const,
                    required: true,
                  },
                ]),
            method,
            { name: "paymentDate", label: "Ngày trả", type: "date", required: true },
            reference,
          ]}
          submitLabel="Ghi nhận đã trả"
          onSubmit={(values, idempotencyKey) =>
            send("POST", `/api/finance/payables/${p.id}/payments`, { ...values, idempotencyKey })
          }
          onClose={onClose}
        />
      );
    }

    case "approveRefund": {
      const r = dialog.refund;
      return (
        <FormDialog
          title={`Duyệt hoàn tiền ${r.refundNo}`}
          description={`Booking ${r.booking.code} đã thu ${formatCurrency(
            Number(r.booking.paidAmountOriginal),
            r.currencyCode
          )}. Số tiền hoàn bằng số đã thu trừ phí hủy.`}
          initial={{ cancellationFeeOriginal: "0" }}
          fields={[
            {
              name: "cancellationFeeOriginal",
              label: `Phí hủy giữ lại (${r.currencyCode})`,
              type: "number",
              required: true,
              wide: true,
            },
          ]}
          submitLabel="Duyệt hoàn tiền"
          onSubmit={(values) =>
            send("PATCH", `/api/finance/refunds/${r.id}`, { action: "APPROVE", ...values })
          }
          onClose={onClose}
        />
      );
    }

    case "rejectRefund":
      return (
        <FormDialog
          title={`Từ chối hoàn tiền ${dialog.refund.refundNo}`}
          fields={[{ name: "reason", label: "Lý do từ chối", type: "textarea", required: true }]}
          submitLabel="Từ chối"
          onSubmit={(values) =>
            send("PATCH", `/api/finance/refunds/${dialog.refund.id}`, {
              action: "REJECT",
              ...values,
            })
          }
          onClose={onClose}
        />
      );

    case "payRefund": {
      const r = dialog.refund;
      return (
        <FormDialog
          title={`Ghi nhận đã hoàn tiền ${r.refundNo}`}
          description={`Số tiền hoàn cho khách: ${formatCurrency(
            Number(r.originalAmount),
            r.currencyCode
          )}.`}
          initial={{ refundedAt: todayVn() }}
          fields={[
            { name: "refundedAt", label: "Ngày hoàn tiền", type: "date", required: true },
            reference,
          ]}
          submitLabel="Xác nhận đã chi"
          onSubmit={(values) =>
            send("PATCH", `/api/finance/refunds/${r.id}`, { action: "PAY", ...values })
          }
          onClose={onClose}
        />
      );
    }

    case "settleAdvance": {
      const a = dialog.advance;
      return (
        <FormDialog
          title={`Hoàn ứng ${a.code}`}
          description={`${a.guide.fullName} đã nhận ${formatCurrency(
            Number(a.issuedAmountVnd)
          )}. HDV trả lại = tạm ứng + thu hộ - đã chi.`}
          initial={{ collectedAmountVnd: "0", category: "GUIDE", incurredDate: todayVn(), createExpense: "true" }}
          fields={[
            {
              name: "spentAmountVnd",
              label: "Số tiền đã chi (VND)",
              type: "number",
              required: true,
            },
            {
              name: "collectedAmountVnd",
              label: "HDV thu hộ: tip, phí đầu khách (VND)",
              type: "number",
              required: true,
            },
            { name: "incurredDate", label: "Ngày hoàn ứng", type: "date", required: true },
            {
              name: "category",
              label: "Hạng mục chi phí",
              type: "select",
              options: toOptions(EXPENSE_CATEGORIES),
            },
            { name: "notes", label: "Ghi chú" },
            {
              name: "createExpense",
              label: "Ghi số tiền đã chi vào chi phí thực tế của chuyến",
              type: "checkbox",
            },
          ]}
          submitLabel="Hoàn ứng"
          onSubmit={(values) =>
            send("PATCH", `/api/finance/advances/${a.id}`, {
              ...values,
              createExpense: values.createExpense === "true",
            })
          }
          onClose={onClose}
        />
      );
    }

    case "unlock":
      return (
        <FormDialog
          title={`Mở khóa sổ ${dialog.settlement.code}`}
          description="Chuyến trở về trạng thái Hoàn thành để sửa chi phí, sau đó cần chốt sổ lại."
          fields={[{ name: "reason", label: "Lý do mở khóa", type: "textarea", required: true }]}
          submitLabel="Mở khóa"
          onSubmit={(values) =>
            send("POST", "/api/finance/settlement/unlock", {
              departureId: dialog.settlement.id,
              ...values,
            })
          }
          onClose={onClose}
        />
      );
  }
}
