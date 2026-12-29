"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormDialog } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { errorText, sendJson, todayVn } from "@/lib/client-api";
import {
  currencyFields,
  EXPENSE_CATEGORIES,
  fillRate,
  toOptions,
  withEmpty,
} from "@/lib/form-options";
import type { SettlementLine } from "@/lib/departures/settlement";
import { formatCurrency } from "@/lib/utils";
import { GuideMoneyTab, IncomeCard } from "./guide-money-tab";
import { Total } from "./total";
import { vnd, type TabProps } from "./types";

interface Draft {
  amount: string;
  paidByGuide: boolean;
}

const canConfirm = (line: SettlementLine) =>
  line.actualVnd === null && line.plannedExpenseId !== null && !line.isBudget;

export function SettlementTab({ data, reload }: TabProps) {
  const s = data.settlement!;
  const d = data.departure;
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({});
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [addingCost, setAddingCost] = React.useState(false);

  const lines = s.sections.flatMap((x) => x.lines);
  const open = lines.filter(canConfirm);
  /** Of the lines that have both amounts, so an unfinished sheet does not look like a saving. */
  const difference = lines.reduce(
    (sum, l) => (l.actualVnd !== null && l.plannedExpenseId ? sum + l.actualVnd - l.plannedVnd : sum),
    0
  );
  const draftOf = (line: SettlementLine): Draft =>
    drafts[line.key] ?? { amount: "", paidByGuide: line.paidByGuide };
  const entered = open.filter((l) => draftOf(l).amount.trim() !== "");

  const setDraft = (line: SettlementLine, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [line.key]: { ...draftOf(line), ...patch } }));

  const fillAll = () =>
    setDrafts((prev) => ({
      ...prev,
      ...Object.fromEntries(
        open
          .filter((l) => draftOf(l).amount.trim() === "")
          .map((l) => [l.key, { ...draftOf(l), amount: String(l.plannedOriginal) }])
      ),
    }));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await sendJson("POST", `/api/operations/departures/${d.id}/actuals`, {
        lines: entered.map((l) => ({
          plannedExpenseId: l.plannedExpenseId,
          originalAmount: draftOf(l).amount,
          paidByGuide: draftOf(l).paidByGuide,
        })),
      });
      setDrafts({});
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  async function removeActual(line: SettlementLine) {
    if (!confirm(`Xóa thực chi "${line.name}" để nhập lại?`)) return;
    try {
      for (const id of line.actualExpenseIds) await sendJson("DELETE", `/api/finance/expenses/${id}`);
    } catch (e) {
      alert(errorText(e));
    }
    reload();
  }

  return (
    <div className="space-y-6">
      {data.actions.money && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setAddingCost(true)}>
            <Plus className="h-3.5 w-3.5" />
            Thêm khoản chi khác
          </Button>
          {open.length > 0 && (
            <>
              <Button size="sm" variant="outline" onClick={fillAll}>
                Điền thực chi bằng dự toán
              </Button>
              <Button size="sm" disabled={saving || entered.length === 0} onClick={save}>
                {saving ? "Đang lưu..." : `Lưu thực chi (${entered.length})`}
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </p>
      )}

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-xs">
          <thead className="border-b bg-muted/40 text-left text-muted-foreground">
            <tr>
              <th className="p-2.5 font-medium">Nội dung</th>
              <th className="p-2.5 text-right font-medium">Số lượng</th>
              <th className="p-2.5 text-right font-medium">Đơn giá</th>
              <th className="p-2.5 text-right font-medium">Dự toán</th>
              <th className="p-2.5 font-medium">Người trả</th>
              <th className="p-2.5 text-right font-medium">Thực chi</th>
              <th className="p-2.5 text-right font-medium">Chênh lệch</th>
              <th />
            </tr>
          </thead>
          {s.sections.map((section) => (
            <tbody key={section.key} className="divide-y border-b">
              <tr className="bg-muted/30 font-semibold">
                <td className="p-2.5" colSpan={3}>
                  {section.label}
                </td>
                <td className="p-2.5 text-right">{vnd(section.plannedVnd)}</td>
                <td />
                <td className="p-2.5 text-right">{vnd(section.actualVnd)}</td>
                <td colSpan={2} />
              </tr>
              {section.lines.map((line) => {
                const editable = data.actions.money && canConfirm(line);
                const draft = draftOf(line);
                return (
                  <tr key={line.key}>
                    <td className="p-2.5">
                      {line.name}
                      {line.isBudget && (
                        <span className="text-muted-foreground"> (dự toán còn lại, chưa đặt)</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right">
                      {line.quantity}
                      {line.nights && line.nights > 1 ? ` x ${line.nights} đêm` : ""}
                    </td>
                    <td className="p-2.5 text-right">
                      {line.unitCostVnd === null ? "" : vnd(line.unitCostVnd)}
                    </td>
                    <td className="p-2.5 text-right">
                      {vnd(line.plannedVnd)}
                      {line.currencyCode !== "VND" && line.plannedExpenseId && (
                        <p className="text-muted-foreground">
                          {formatCurrency(line.plannedOriginal, line.currencyCode)}
                        </p>
                      )}
                    </td>
                    <td className="p-2.5">
                      {editable ? (
                        <Select
                          aria-label={`Người trả ${line.name}`}
                          className="h-8 w-28 text-xs"
                          value={draft.paidByGuide ? "GUIDE" : "COMPANY"}
                          onChange={(e) =>
                            setDraft(line, { paidByGuide: e.target.value === "GUIDE" })
                          }
                        >
                          <option value="COMPANY">Công ty</option>
                          <option value="GUIDE">HDV</option>
                        </Select>
                      ) : line.paidByGuide ? (
                        "HDV"
                      ) : (
                        "Công ty"
                      )}
                    </td>
                    <td className="p-2.5 text-right">
                      {editable ? (
                        <div className="flex items-center justify-end gap-1">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            aria-label={`Thực chi ${line.name} (${line.currencyCode})`}
                            className="h-8 w-32 text-right text-xs"
                            value={draft.amount}
                            onChange={(e) => setDraft(line, { amount: e.target.value })}
                          />
                          {line.currencyCode !== "VND" && line.currencyCode}
                        </div>
                      ) : (
                        vnd(line.actualVnd)
                      )}
                    </td>
                    <td className="p-2.5 text-right">
                      {line.actualVnd !== null && line.plannedExpenseId
                        ? vnd(line.actualVnd - line.plannedVnd)
                        : ""}
                    </td>
                    <td className="p-1">
                      {data.actions.removeMoney && line.actualExpenseIds.length > 0 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Xóa thực chi ${line.name}`}
                          onClick={() => removeActual(line)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
          <tfoot className="font-semibold">
            <tr>
              <td className="p-2.5" colSpan={3}>
                Tổng chi phí
              </td>
              <td className="p-2.5 text-right">{vnd(s.plannedCostVnd)}</td>
              <td />
              <td className="p-2.5 text-right">{vnd(s.actualCostVnd)}</td>
              <td className="p-2.5 text-right">{vnd(difference)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <IncomeCard data={data} reload={reload} />
          {s.revenueVnd !== null && (
            <Card className="space-y-2 p-5 text-xs">
              <Total label="Tiền tour" value={s.tourRevenueVnd} />
              <Total label="Thu khác" value={s.otherIncomeVnd} />
              <Total label="Tổng doanh thu" value={s.revenueVnd} strong />
              <Total label="Tổng chi phí thực tế" value={s.actualCostVnd} />
              <Total label="Lợi nhuận gộp" value={s.grossProfitVnd} strong />
              <Total
                label={`Chia đối tác (${s.partnerSharePercent}%)`}
                value={s.partnerShareVnd}
              />
              <Total label="Lợi nhuận ròng" value={s.netProfitVnd} strong />
              {s.missingActual > 0 && (
                <p className="text-warning">
                  Còn {s.missingActual} khoản chưa nhập thực chi, lợi nhuận trên chưa phải số cuối.
                </p>
              )}
            </Card>
          )}
        </div>
        <GuideMoneyTab data={data} reload={reload} />
      </div>

      {addingCost && (
        <FormDialog
          title="Thêm khoản chi khác"
          description="Nước uống, tip lái xe, ngủ nội bộ và các khoản không có đơn đặt dịch vụ."
          initial={{
            expenseStage: "PLANNED",
            category: "OPERATION",
            currencyCode: "VND",
            exchangeRate: "1",
            incurredDate: todayVn(),
            paidByGuide: "true",
          }}
          fields={(values) => [
            { name: "notes", label: "Nội dung", required: true, wide: true },
            {
              name: "expenseStage",
              label: "Loại chi phí",
              type: "select",
              options: toOptions({ PLANNED: "Dự toán", ACTUAL: "Thực chi" }),
            },
            {
              name: "category",
              label: "Hạng mục",
              type: "select",
              options: toOptions(EXPENSE_CATEGORIES),
            },
            {
              name: "originalAmount",
              label: `Số tiền (${values.currencyCode})`,
              type: "number",
              required: true,
            },
            { name: "incurredDate", label: "Ngày", type: "date", required: true },
            ...currencyFields(values),
            ...(values.paidByGuide === "true" || data.suppliers.length === 0
              ? []
              : [
                  {
                    name: "supplierId",
                    label: "Nhà cung cấp",
                    type: "select" as const,
                    options: withEmpty(
                      "-- Không có --",
                      data.suppliers.map((x) => ({ value: x.id, label: x.name }))
                    ),
                  },
                ]),
            { name: "paidByGuide", label: "HDV trả từ tiền tạm ứng", type: "checkbox" },
          ]}
          onFieldChange={(values, name) => fillRate(values, name, data.exchangeRates)}
          onSubmit={async (values) => {
            const paidByGuide = values.paidByGuide === "true";
            await sendJson("POST", "/api/finance/expenses", {
              ...values,
              departureId: d.id,
              paidByGuide,
              supplierId: (!paidByGuide && values.supplierId) || null,
            });
            reload();
          }}
          onClose={() => setAddingCost(false)}
        />
      )}
    </div>
  );
}
