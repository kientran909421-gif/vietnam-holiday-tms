"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { DEPARTURE_STATUS_LABELS } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { DocumentsTab } from "./documents-tab";
import { GuestsTab } from "./guests-tab";
import { GuideMoneyTab } from "./guide-money-tab";
import { InvoicesTab } from "./invoices-tab";
import { OverviewTab } from "./overview-tab";
import { ServicesTab } from "./services-tab";
import { SettlementTab } from "./settlement-tab";
import { dmy, paxText, type DossierData } from "./types";

type TabId = "overview" | "services" | "guests" | "settlement" | "invoices" | "documents";

export function DossierView({ departureId }: { departureId: string }) {
  const { data, loading, error, reload } = useApiData<DossierData>(
    `/api/operations/departures/${departureId}`
  );
  const [tab, setTab] = React.useState<TabId>("overview");

  if (loading) return <Skeleton className="h-72 w-full" />;
  if (error || !data)
    return <ErrorState message={error || "Không tìm thấy chuyến"} onRetry={reload} />;

  const d = data.departure;
  const showsMoney = Boolean(data.settlement || data.guideLines);
  const tabs: Array<{ id: TabId; label: string; show: boolean }> = [
    { id: "overview", label: "Tổng quan", show: true },
    { id: "services", label: `Dịch vụ (${d.serviceOrders.length})`, show: true },
    { id: "guests", label: "Khách & phòng", show: true },
    { id: "settlement", label: data.settlement ? "Quyết toán" : "Tiền HDV", show: showsMoney },
    {
      id: "invoices",
      label: `Hóa đơn đầu vào (${data.invoices.length})`,
      show: Boolean(data.settlement),
    },
    { id: "documents", label: "In giấy tờ", show: true },
  ];
  const props = { data, reload };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <Link
          href="/operations"
          aria-label="Về trang Điều hành"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-card hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">Hồ sơ đoàn {d.code}</h1>
            <Badge variant="outline">{DEPARTURE_STATUS_LABELS[d.status]}</Badge>
            {d.isLocked && <Badge variant="secondary">Đã khóa sổ</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            {d.tour.name} • {dmy(d.departureDate)} đến {dmy(d.returnDate)} ({data.dayCount} ngày) •{" "}
            {paxText(data)} khách • Phụ trách: {d.opsStaff?.fullName ?? "chưa giao"}
          </p>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium ${
                tab === t.id
                  ? "border-accent text-accent"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {tab === "overview" && <OverviewTab {...props} />}
      {tab === "services" && <ServicesTab {...props} />}
      {tab === "guests" && <GuestsTab {...props} />}
      {tab === "settlement" &&
        (data.settlement ? <SettlementTab {...props} /> : <GuideMoneyTab {...props} />)}
      {tab === "invoices" && <InvoicesTab {...props} />}
      {tab === "documents" && <DocumentsTab {...props} />}
    </div>
  );
}
