"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { errorText, sendJson, todayVn } from "@/lib/client-api";
import { currencyFields, fillRate, INCOME_TYPES, toOptions } from "@/lib/form-options";
import { formatCurrency } from "@/lib/utils";
import { Total } from "./total";
import { vnd, type DossierData, type TabProps } from "./types";

/** Tip the company collects from each guest of a Taiwanese group per day. */
const DAILY_TIP = { currencyCode: "TWD", unitAmount: "150" };

function payingPax(data: DossierData): number {
  return data.departure.bookings.reduce((s, b) => s + b.totalPax - b.focCount, 0);
}

export function IncomeCard({ data, reload }: TabProps) {
  const [adding, setAdding] = React.useState(false);
  const pax = payingPax(data);
  const inbound = data.departure.businessLine === "INBOUND";

  function preset(values: FormValues): FormValues {
    if (values.incomeType === "TIP") {
      const next = {
        ...values,
        quantity: String(pax * data.dayCount),
        ...(inbound ? DAILY_TIP : {}),
      };
      return fillRate(next, "currencyCode", data.exchangeRates);
    }
    return {
      ...values,
      quantity: String(pax),
      unitAmount: "",
      currencyCode: "VND",
      exchangeRate: "1",
    };
  }

  async function remove(id: string) {
    if (!confirm("Xóa khoản thu này?")) return;
    try {
      await sendJson(
        "DELETE",
        `/api/operations/departures/${data.departure.id}/incomes?incomeId=${id}`
      );
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Thu khác của đoàn</CardTitle>
        {data.actions.money && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" />
            Thêm khoản thu
          </Button>
        )}
      </CardHeader>
      <CardContent className="divide-y text-xs">
        {data.incomes.length === 0 && (
          <p className="text-muted-foreground">Chưa có tiền tip, phí đầu khách hoặc visa.</p>
        )}
        {data.incomes.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-2 py-2">
            <div>
              <p className="font-medium">
                {INCOME_TYPES[i.incomeType]}
                {i.description ? `: ${i.description}` : ""}
              </p>
              <p className="text-muted-foreground">
                {Number(i.quantity)} x {formatCurrency(Number(i.unitAmount), i.currencyCode)} •{" "}
                {i.collectedByGuide ? "HDV thu" : "Công ty thu"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <span className="font-semibold">{vnd(i.vndAmount)}</span>
              {data.actions.removeMoney && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Xóa ${INCOME_TYPES[i.incomeType]}`}
                  onClick={() => remove(i.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              )}
            </div>
          </div>
        ))}
      </CardContent>
      {adding && (
        <FormDialog
          title="Thêm khoản thu của đoàn"
          description="Tiền tip = số khách x số ngày x mức tip mỗi ngày."
          initial={preset({ incomeType: "TIP", currencyCode: "VND", exchangeRate: "1", collectedByGuide: "true" })}
          fields={(values) => [
            {
              name: "incomeType",
              label: "Loại thu",
              type: "select",
              options: toOptions(INCOME_TYPES),
            },
            { name: "description", label: "Diễn giải" },
            { name: "quantity", label: "Số lượng", type: "number", required: true },
            {
              name: "unitAmount",
              label: `Đơn giá (${values.currencyCode})`,
              type: "number",
              required: true,
            },
            ...currencyFields(values),
            { name: "collectedByGuide", label: "HDV thu hộ công ty", type: "checkbox" },
          ]}
          onFieldChange={(values, name) =>
            name === "incomeType" ? preset(values) : fillRate(values, name, data.exchangeRates)
          }
          onSubmit={async (values) => {
            await sendJson("POST", `/api/operations/departures/${data.departure.id}/incomes`, {
              ...values,
              collectedByGuide: values.collectedByGuide === "true",
            });
            reload();
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </Card>
  );
}

/** What the guide received, collected and spent. The guide sees this tab for their own group. */
export function GuideMoneyTab({ data, reload }: TabProps) {
  const [dialog, setDialog] = React.useState<
    { type: "issue" } | { type: "settle"; advance: DossierData["advances"][number] } | null
  >(null);
  const g = data.guideBalance;
  if (!g) return null;
  const guides = data.departure.guideAssignments;
  const settled = data.advances.filter((a) => a.status === "SETTLED");
  const rest = (total: number, key: "spentAmountVnd" | "collectedAmountVnd") =>
    String(Math.max(0, total - settled.reduce((s, a) => s + Number(a[key]), 0)));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Tiền của hướng dẫn viên</CardTitle>
          {data.actions.cashier && guides.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setDialog({ type: "issue" })}>
              <Plus className="h-3.5 w-3.5" />
              Tạm ứng
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <Total label="Dự toán HDV phải chi" value={g.plannedVnd} />
          <Total label="HDV thu hộ (tip, phí đầu khách...)" value={g.collectedVnd} />
          <Total label="Nên tạm ứng" value={g.suggestedAdvanceVnd} />
          <Total label="Đã tạm ứng" value={g.advancedVnd} strong />
          <Total label="HDV đã chi" value={g.spentVnd} />
          <Total
            label={g.balanceVnd >= 0 ? "HDV hoàn lại công ty" : "Công ty trả thêm cho HDV"}
            value={Math.abs(g.balanceVnd)}
            strong
          />
          {data.advances.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-md border p-2">
              <span>
                {a.code} • {a.guide.fullName} • {vnd(a.issuedAmountVnd)}
              </span>
              {a.status === "SETTLED" ? (
                <Badge variant="success">Đã hoàn ứng</Badge>
              ) : data.actions.cashier && data.actions.removeMoney ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDialog({ type: "settle", advance: a })}
                >
                  Hoàn ứng
                </Button>
              ) : (
                <Badge variant="warning">Chưa hoàn ứng</Badge>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {data.guideLines && (
        <Card>
          <CardHeader>
            <CardTitle>Các khoản HDV trả</CardTitle>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {data.guideLines.map((l) => (
              <p key={l.key} className="flex justify-between py-2">
                <span>{l.name}</span>
                <span>{vnd(l.actualVnd ?? l.plannedVnd)}</span>
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {dialog?.type === "issue" && (
        <FormDialog
          title="Tạm ứng cho hướng dẫn viên"
          initial={{
            guideId: guides[0].guide.id,
            issuedAmountVnd: String(Math.max(0, g.suggestedAdvanceVnd - g.advancedVnd)),
          }}
          fields={[
            {
              name: "guideId",
              label: "Hướng dẫn viên",
              type: "select",
              options: guides.map((a) => ({ value: a.guide.id, label: a.guide.fullName })),
            },
            { name: "issuedAmountVnd", label: "Số tiền (VND)", type: "number", required: true },
            { name: "notes", label: "Ghi chú", wide: true },
          ]}
          submitLabel="Lưu tạm ứng"
          onSubmit={async (values) => {
            await sendJson("POST", "/api/finance/advances", {
              ...values,
              departureId: data.departure.id,
            });
            reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "settle" && (
        <FormDialog
          title={`Hoàn ứng ${dialog.advance.code}`}
          description="Số tiền lấy từ thực chi và khoản thu hộ đã nhập ở trang này."
          initial={{
            spentAmountVnd: rest(g.spentVnd, "spentAmountVnd"),
            collectedAmountVnd: rest(g.collectedVnd, "collectedAmountVnd"),
            incurredDate: todayVn(),
          }}
          fields={[
            { name: "spentAmountVnd", label: "HDV đã chi (VND)", type: "number", required: true },
            {
              name: "collectedAmountVnd",
              label: "HDV đã thu hộ (VND)",
              type: "number",
              required: true,
            },
            { name: "incurredDate", label: "Ngày hoàn ứng", type: "date", required: true },
            { name: "notes", label: "Ghi chú" },
          ]}
          submitLabel="Hoàn ứng"
          onSubmit={async (values) => {
            await sendJson("PATCH", `/api/finance/advances/${dialog.advance.id}`, {
              ...values,
              createExpense: false,
            });
            reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
