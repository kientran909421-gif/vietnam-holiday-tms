"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormDialog } from "@/components/ui/form-dialog";
import { EmptyState } from "@/components/ui/states";
import { errorText, sendJson } from "@/lib/client-api";
import { EXPENSE_CATEGORIES, toOptions, withEmpty } from "@/lib/form-options";
import { ordersWithoutInvoice } from "./checks";
import { dmy, vnd, type DossierOrder, type TabProps } from "./types";

const nameOf = (o: DossierOrder) =>
  o.serviceName ? `${o.supplier.name}: ${o.serviceName}` : o.supplier.name;

export function InvoicesTab({ data, reload }: TabProps) {
  const [adding, setAdding] = React.useState<DossierOrder | "blank" | null>(null);
  const url = `/api/operations/departures/${data.departure.id}/invoices`;
  const missing = ordersWithoutInvoice(data);
  const orders = data.departure.serviceOrders;
  const lines = data.settlement?.sections.flatMap((s) => s.lines) ?? [];
  /** What was really paid for an order, or what was planned. */
  const costOf = (id: string) => {
    const line = lines.find((l) => l.key === `order:${id}`);
    return line?.actualVnd ?? line?.plannedVnd ?? 0;
  };
  const total = (key: "netAmountVnd" | "vatAmountVnd" | "totalVnd") =>
    data.invoices.reduce((s, i) => s + Number(i[key]), 0);

  async function remove(id: string, no: string) {
    if (!confirm(`Xóa hóa đơn số ${no}?`)) return;
    try {
      await sendJson("DELETE", `${url}?invoiceId=${id}`);
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  const start = adding && adding !== "blank" ? adding : null;
  const startCost = start ? costOf(start.id) : 0;
  const startNet = Math.round(startCost / 1.08);

  return (
    <div className="space-y-6">
      {missing.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Dịch vụ công ty thanh toán chưa có hóa đơn ({missing.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {missing.map((o) => (
              <div key={o.id} className="flex items-center justify-between py-2">
                <span>
                  {nameOf(o)} • {vnd(costOf(o.id))}
                </span>
                {data.actions.money && (
                  <Button size="sm" variant="outline" onClick={() => setAdding(o)}>
                    Nhập hóa đơn
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {data.actions.money && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setAdding("blank")}>
            <Plus className="h-3.5 w-3.5" />
            Thêm hóa đơn
          </Button>
        </div>
      )}
      {data.invoices.length === 0 ? (
        <EmptyState
          title="Chưa có hóa đơn đầu vào"
          description="Tổng tiền luôn bằng tiền trước thuế cộng thuế VAT, tự cộng cho cả đoàn."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-xs">
            <thead className="border-b bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="p-2.5 font-medium">Nội dung</th>
                <th className="p-2.5 font-medium">Đơn vị bán</th>
                <th className="p-2.5 font-medium">Ngày</th>
                <th className="p-2.5 font-medium">Số HĐ</th>
                <th className="p-2.5 text-right font-medium">Trước thuế</th>
                <th className="p-2.5 text-right font-medium">VAT</th>
                <th className="p-2.5 text-right font-medium">Thành tiền</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.invoices.map((i) => {
                const gap = i.serviceOrderId
                  ? Number(i.totalVnd) - costOf(i.serviceOrderId)
                  : 0;
                return (
                  <tr key={i.id}>
                    <td className="p-2.5">{i.description}</td>
                    <td className="p-2.5">
                      {i.sellerName}
                      {i.sellerTaxCode && (
                        <p className="text-muted-foreground">MST {i.sellerTaxCode}</p>
                      )}
                    </td>
                    <td className="p-2.5">{dmy(i.invoiceDate)}</td>
                    <td className="p-2.5">{i.invoiceNo}</td>
                    <td className="p-2.5 text-right">{vnd(i.netAmountVnd)}</td>
                    <td className="p-2.5 text-right">{vnd(i.vatAmountVnd)}</td>
                    <td className="p-2.5 text-right">
                      {vnd(i.totalVnd)}
                      {Math.abs(gap) >= 1000 && (
                        <p className="text-warning">Lệch chi phí {vnd(gap)}</p>
                      )}
                    </td>
                    <td className="p-1">
                      {data.actions.removeMoney && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Xóa hóa đơn ${i.invoiceNo}`}
                          onClick={() => remove(i.id, i.invoiceNo)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t font-semibold">
              <tr>
                <td className="p-2.5" colSpan={4}>
                  Tổng cộng
                </td>
                <td className="p-2.5 text-right">{vnd(total("netAmountVnd"))}</td>
                <td className="p-2.5 text-right">{vnd(total("vatAmountVnd"))}</td>
                <td className="p-2.5 text-right">{vnd(total("totalVnd"))}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </Card>
      )}

      {adding && (
        <FormDialog
          title="Nhập hóa đơn đầu vào"
          description="Tiền thuế điền sẵn theo mức 8%, sửa lại theo đúng hóa đơn."
          initial={{
            serviceOrderId: start?.id ?? "",
            category: start?.serviceCategory ?? "RESTAURANT",
            description: start ? nameOf(start) : "",
            sellerName: "",
            invoiceDate: (start?.serviceDateTo ?? data.departure.returnDate).slice(0, 10),
            netAmountVnd: start ? String(startNet) : "",
            vatAmountVnd: start ? String(startCost - startNet) : "",
          }}
          fields={[
            {
              name: "serviceOrderId",
              label: "Cho dịch vụ",
              type: "select",
              wide: true,
              options: withEmpty(
                "-- Không gắn với dịch vụ --",
                orders.map((o) => ({ value: o.id, label: nameOf(o) }))
              ),
            },
            { name: "description", label: "Nội dung", required: true },
            {
              name: "category",
              label: "Hạng mục",
              type: "select",
              options: toOptions(EXPENSE_CATEGORIES),
            },
            {
              name: "sellerName",
              label: "Tên đơn vị trên hóa đơn",
              required: true,
              wide: true,
            },
            { name: "sellerTaxCode", label: "Mã số thuế" },
            { name: "invoiceNo", label: "Số hóa đơn", required: true },
            { name: "invoiceDate", label: "Ngày hóa đơn", type: "date", required: true },
            { name: "netAmountVnd", label: "Trước thuế (VND)", type: "number", required: true },
            { name: "vatAmountVnd", label: "Thuế VAT (VND)", type: "number", required: true },
            { name: "notes", label: "Ghi chú" },
          ]}
          onFieldChange={(values, name) => {
            const order =
              name === "serviceOrderId" && orders.find((o) => o.id === values.serviceOrderId);
            return order
              ? { ...values, category: order.serviceCategory, description: nameOf(order) }
              : values;
          }}
          onSubmit={async (values) => {
            await sendJson("POST", url, {
              ...values,
              serviceOrderId: values.serviceOrderId || null,
            });
            reload();
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}
