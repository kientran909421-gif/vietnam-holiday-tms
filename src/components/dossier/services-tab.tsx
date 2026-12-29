"use client";

import * as React from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { EXPENSE_CATEGORIES, MEAL_TYPES, SERVICE_ORDER_STATUS } from "@/lib/form-options";
import { ServiceOrderDialog } from "./service-order-dialog";
import { dmy, vnd, type DossierOrder, type TabProps } from "./types";

export function ServicesTab({ data, reload }: TabProps) {
  const [editing, setEditing] = React.useState<DossierOrder | "new" | null>(null);
  const orders = data.departure.serviceOrders;

  return (
    <div className="space-y-4">
      {data.actions.order && (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="h-3.5 w-3.5" />
            Đặt dịch vụ
          </Button>
        </div>
      )}
      {orders.length === 0 ? (
        <EmptyState
          title="Chưa đặt dịch vụ nào"
          description="Khách sạn, nhà hàng, vé và xe đặt ở đây sẽ vào bảng điều tour và quyết toán."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="p-2.5 font-medium">Ngày</th>
                <th className="p-2.5 font-medium">Dịch vụ</th>
                <th className="p-2.5 font-medium">Số lượng</th>
                <th className="p-2.5 font-medium">Người trả</th>
                <th className="p-2.5 text-right font-medium">Dự kiến</th>
                <th className="p-2.5 font-medium">Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="whitespace-nowrap p-2.5">
                    {dmy(o.serviceDateFrom)}
                    {o.nights > 1 && <p className="text-muted-foreground">{o.nights} đêm</p>}
                  </td>
                  <td className="p-2.5">
                    <p className="font-medium">
                      {o.supplier.name}
                      {o.serviceName ? `: ${o.serviceName}` : ""}
                    </p>
                    <p className="text-muted-foreground">
                      {o.mealType ? MEAL_TYPES[o.mealType] : EXPENSE_CATEGORIES[o.serviceCategory as keyof typeof EXPENSE_CATEGORIES] ?? o.serviceCategory}
                      {o.confirmationCode ? ` • Mã ${o.confirmationCode}` : ""}
                      {o.notes ? ` • ${o.notes}` : ""}
                    </p>
                  </td>
                  <td className="p-2.5">{Number(o.quantity)}</td>
                  <td className="p-2.5">
                    <Badge variant={o.payer === "GUIDE" ? "warning" : "secondary"}>
                      {o.payer === "GUIDE" ? "HDV" : "Công ty"}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap p-2.5 text-right">{vnd(o.plannedCostVnd)}</td>
                  <td className="p-2.5">{SERVICE_ORDER_STATUS[o.status]}</td>
                  <td className="p-2.5 text-right">
                    {data.actions.edit && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Sửa ${o.supplier.name}`}
                        onClick={() => setEditing(o)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && (
        <ServiceOrderDialog
          departure={data.departure}
          suppliers={data.suppliers}
          rates={data.exchangeRates}
          order={editing === "new" ? undefined : editing}
          onDone={reload}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
