"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Building2, FileSpreadsheet, Pencil, Plus, UserPlus, Users } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { ErrorState } from "@/components/ui/states";
import { sendJson } from "@/lib/client-api";
import { toOptions } from "@/lib/form-options";
import { useApiData } from "@/lib/use-api-data";
import { formatCompactVnd } from "@/lib/utils";

interface CustomerRow {
  id: string;
  code: string;
  customerType: "DOMESTIC" | "INBOUND" | "CORPORATE";
  fullName: string;
  passportName: string | null;
  phone: string | null;
  email: string | null;
  nationality: string | null;
  dietaryRequirements: string | null;
  notes: string | null;
  source: string;
  totalSpentVnd: string;
  assignedSales?: { fullName: string } | null;
  _count: { bookings: number; interactions: number };
}

interface AgentRow {
  id: string;
  code: string;
  companyName: string;
  country: string;
  market: string;
  preferredLanguage: string | null;
  paymentTerms: string | null;
  isActive: boolean;
  defaultCommissionRate: string;
  creditLimitVnd: string;
  currentBalanceVnd: string;
  contacts: Array<{ fullName: string; email: string | null; phone: string | null }>;
  _count: { bookings: number; quotations: number };
}

const MARKET_LABELS: Record<string, string> = {
  CHINA: "Trung Quốc",
  TAIWAN: "Đài Loan",
  SOUTH_KOREA: "Hàn Quốc",
  JAPAN: "Nhật Bản",
  EUROPE: "Châu Âu",
  NORTH_AMERICA: "Bắc Mỹ",
  SOUTHEAST_ASIA: "Đông Nam Á",
  OTHER: "Thị trường khác",
};

const CUSTOMER_TYPES = {
  DOMESTIC: "Khách Nội địa",
  INBOUND: "Khách Quốc tế (Inbound)",
  CORPORATE: "Khách Doanh nghiệp / Đoàn",
};

const SOURCES = {
  WEBSITE: "Website",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
  ZALO: "Zalo",
  GOOGLE: "Google",
  AGENT: "Đại lý",
  PARTNER: "Đối tác",
  REFERRAL: "Khách cũ giới thiệu",
  OTHER: "Khác",
};

type Permissions = Record<string, string>;

export function CrmWorkspace() {
  const { businessLine } = useBusinessLine();
  const [activeTab, setActiveTab] = React.useState<"customers" | "agents">("customers");
  const customerData = useApiData<{ customers: CustomerRow[]; permissions: Permissions }>(
    `/api/customers?type=${businessLine}`
  );
  const agentData = useApiData<{ agents: AgentRow[] }>("/api/agents");
  const [editCustomer, setEditCustomer] = React.useState<CustomerRow | "new" | null>(null);
  const [editAgent, setEditAgent] = React.useState<AgentRow | "new" | null>(null);

  const customers = customerData.data?.customers ?? [];
  const agents = agentData.data?.agents ?? [];
  const permissions = customerData.data?.permissions ?? {};
  const customer = editCustomer === "new" ? null : editCustomer;
  const agent = editAgent === "new" ? null : editAgent;
  const current = activeTab === "customers" ? customerData : agentData;

  async function saveCustomer(values: FormValues) {
    if (customer) await sendJson("PATCH", `/api/customers/${customer.id}`, values);
    else await sendJson("POST", "/api/customers", values);
    customerData.reload();
  }

  async function saveAgent(values: FormValues) {
    if (agent) {
      await sendJson("PATCH", `/api/agents/${agent.id}`, {
        ...values,
        isActive: values.isActive === "true",
      });
    } else {
      await sendJson("POST", "/api/agents", values);
    }
    agentData.reload();
  }

  const customerColumns: ColumnDef<CustomerRow>[] = [
    { accessorKey: "code", header: "Mã KH" },
    {
      accessorKey: "fullName",
      header: "Họ tên",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-foreground">{row.original.fullName}</p>
          {row.original.passportName && (
            <p className="text-xs text-muted-foreground">Passport: {row.original.passportName}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "customerType",
      header: "Phân loại",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.customerType === "INBOUND"
              ? "accent"
              : row.original.customerType === "CORPORATE"
              ? "warning"
              : "secondary"
          }
        >
          {row.original.customerType}
        </Badge>
      ),
    },
    {
      accessorKey: "phone",
      header: "Liên hệ",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.phone || "—"}</p>
          <p className="text-muted-foreground">{row.original.email || "—"}</p>
        </div>
      ),
    },
    { accessorKey: "nationality", header: "Quốc tịch" },
    { accessorKey: "source", header: "Nguồn" },
    {
      accessorKey: "totalSpentVnd",
      header: "Tổng chi tiêu",
      cell: ({ row }) => formatCompactVnd(Number(row.original.totalSpentVnd || 0)),
    },
    {
      id: "bookings",
      header: "Booking",
      cell: ({ row }) => <Badge variant="outline">{row.original._count.bookings}</Badge>,
    },
    {
      id: "quote",
      header: "",
      cell: ({ row }) => (
        <div className="flex">
          {permissions["crm:edit"] && (
            <Button variant="ghost" size="sm" onClick={() => setEditCustomer(row.original)}>
              <Pencil className="h-3.5 w-3.5" />
              Sửa
            </Button>
          )}
          {permissions["quotations:create"] && (
            <Link
              href={`/quotations?customerId=${row.original.id}&businessLine=${
                row.original.customerType === "INBOUND" ? "INBOUND" : "DOMESTIC"
              }`}
            >
              <Button variant="ghost" size="sm">
                <FileSpreadsheet className="h-3.5 w-3.5 text-accent" />
                Lập Báo giá
              </Button>
            </Link>
          )}
        </div>
      ),
    },
  ];

  const agentColumns: ColumnDef<AgentRow>[] = [
    { accessorKey: "code", header: "Mã ĐL" },
    {
      accessorKey: "companyName",
      header: "Tên công ty / Đối tác",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-foreground">{row.original.companyName}</p>
          <p className="text-xs text-muted-foreground">{row.original.country}</p>
        </div>
      ),
    },
    {
      accessorKey: "market",
      header: "Thị trường",
      cell: ({ row }) => (
        <Badge variant="accent">{MARKET_LABELS[row.original.market] || row.original.market}</Badge>
      ),
    },
    {
      id: "contact",
      header: "Người liên hệ",
      cell: ({ row }) => {
        const c = row.original.contacts[0];
        return c ? (
          <div className="text-xs">
            <p className="font-medium">{c.fullName}</p>
            <p className="text-muted-foreground">{c.email || c.phone || "—"}</p>
          </div>
        ) : (
          "—"
        );
      },
    },
    {
      accessorKey: "defaultCommissionRate",
      header: "Hoa hồng",
      cell: ({ row }) => `${row.original.defaultCommissionRate}%`,
    },
    {
      accessorKey: "creditLimitVnd",
      header: "Đang nợ / Hạn mức",
      cell: ({ row }) => {
        const [debt, limit] = [
          Number(row.original.currentBalanceVnd),
          Number(row.original.creditLimitVnd),
        ];
        return (
          <span className={limit > 0 && debt > limit ? "text-destructive" : ""}>
            {formatCompactVnd(debt)} / {limit > 0 ? formatCompactVnd(limit) : "Không giới hạn"}
          </span>
        );
      },
    },
    {
      id: "stats",
      header: "Báo giá / Booking",
      cell: ({ row }) => (
        <span className="text-xs">
          {row.original._count.quotations} BG / {row.original._count.bookings} BK
        </span>
      ),
    },
    {
      id: "quote",
      header: "",
      cell: ({ row }) => (
        <div className="flex">
          {permissions["agents:edit"] && (
            <Button variant="ghost" size="sm" onClick={() => setEditAgent(row.original)}>
              <Pencil className="h-3.5 w-3.5" />
              Sửa
            </Button>
          )}
          {permissions["quotations:create"] && (
            <Link href={`/quotations?travelAgentId=${row.original.id}&businessLine=INBOUND`}>
              <Button variant="ghost" size="sm">
                <FileSpreadsheet className="h-3.5 w-3.5 text-accent" />
                Lập Báo giá
              </Button>
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Khách hàng, CRM & Đại lý đối tác
          </h1>
          <p className="text-xs text-muted-foreground">
            Quản lý khách nội địa, khách quốc tế Inbound, khách doanh nghiệp và hệ thống đại lý B2B
          </p>
        </div>
        <div className="flex items-center gap-2">
          {permissions["agents:create"] && (
            <Button variant="outline" onClick={() => setEditAgent("new")}>
              <Plus className="h-4 w-4" />
              Thêm Đại lý B2B
            </Button>
          )}
          {permissions["crm:create"] && (
            <Button onClick={() => setEditCustomer("new")}>
              <UserPlus className="h-4 w-4" />
              Thêm Khách hàng
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b">
        <button
          type="button"
          onClick={() => setActiveTab("customers")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "customers"
              ? "border-accent text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users className="h-4 w-4" />
          Khách hàng ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("agents")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "agents"
              ? "border-accent text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Building2 className="h-4 w-4" />
          Đại lý & Đối tác B2B ({agents.length})
        </button>
      </div>

      {current.error ? (
        <ErrorState message={current.error} onRetry={current.reload} />
      ) : activeTab === "customers" ? (
        <DataTable
          columns={customerColumns}
          data={customers}
          isLoading={current.loading}
          searchPlaceholder="Tìm tên, SĐT, email, quốc tịch..."
          emptyTitle="Chưa có dữ liệu khách hàng"
          emptyDescription="Nhấn 'Thêm Khách hàng' để tạo hồ sơ khách nội địa, Inbound hoặc doanh nghiệp."
        />
      ) : (
        <DataTable
          columns={agentColumns}
          data={agents}
          isLoading={current.loading}
          searchPlaceholder="Tìm tên đại lý, quốc gia, thị trường..."
          emptyTitle="Chưa có đại lý đối tác"
          emptyDescription="Nhấn 'Thêm Đại lý B2B' để quản lý đối tác Inbound/Domestic, hoa hồng và hạn mức công nợ."
        />
      )}

      {editCustomer && (
        <FormDialog
          title={customer ? `Sửa hồ sơ ${customer.fullName}` : "Thêm Khách hàng mới"}
          description="Hệ thống tự động kiểm tra trùng lặp theo số điện thoại và email."
          initial={{
            customerType: customer?.customerType ?? "DOMESTIC",
            source: customer?.source ?? "WEBSITE",
            fullName: customer?.fullName ?? "",
            passportName: customer?.passportName ?? "",
            phone: customer?.phone ?? "",
            email: customer?.email ?? "",
            nationality: customer ? (customer.nationality ?? "") : "Việt Nam",
            dietaryRequirements: customer?.dietaryRequirements ?? "",
            notes: customer?.notes ?? "",
          }}
          fields={[
            {
              name: "customerType",
              label: "Phân loại khách",
              type: "select",
              options: toOptions(CUSTOMER_TYPES),
            },
            { name: "source", label: "Nguồn khách", type: "select", options: toOptions(SOURCES) },
            { name: "fullName", label: "Họ tên", required: true },
            { name: "passportName", label: "Họ tên theo hộ chiếu (Inbound)" },
            { name: "phone", label: "Số điện thoại" },
            { name: "email", label: "Email", type: "email" },
            { name: "nationality", label: "Quốc tịch" },
            {
              name: "dietaryRequirements",
              label: "Yêu cầu ăn uống",
              placeholder: "Halal, ăn chay, dị ứng hải sản...",
            },
            { name: "notes", label: "Ghi chú nội bộ", type: "textarea" },
          ]}
          onSubmit={saveCustomer}
          onClose={() => setEditCustomer(null)}
        />
      )}

      {editAgent && (
        <FormDialog
          title={agent ? `Sửa đại lý ${agent.companyName}` : "Thêm Đại lý / Đối tác B2B"}
          initial={{
            companyName: agent?.companyName ?? "",
            country: agent?.country ?? "",
            market: agent?.market ?? "SOUTH_KOREA",
            preferredLanguage: agent ? (agent.preferredLanguage ?? "") : "English",
            defaultCommissionRate: String(Number(agent?.defaultCommissionRate ?? 10)),
            creditLimitVnd: String(Number(agent?.creditLimitVnd ?? 200000000)),
            contactName: agent?.contacts[0]?.fullName ?? "",
            contactEmail: agent?.contacts[0]?.email ?? "",
            contactPhone: agent?.contacts[0]?.phone ?? "",
            paymentTerms: agent
              ? (agent.paymentTerms ?? "")
              : "Thanh toán trước khởi hành 14 ngày",
            ...(agent ? { isActive: agent.isActive ? "true" : "" } : {}),
          }}
          fields={[
            { name: "companyName", label: "Tên công ty đại lý", required: true },
            { name: "country", label: "Quốc gia", required: true },
            { name: "market", label: "Thị trường", type: "select", options: toOptions(MARKET_LABELS) },
            { name: "preferredLanguage", label: "Ngôn ngữ giao dịch" },
            { name: "defaultCommissionRate", label: "Hoa hồng mặc định (%)", type: "number" },
            {
              name: "creditLimitVnd",
              label: "Hạn mức công nợ (VND)",
              type: "number",
              hint: "Nhập 0 nếu không giới hạn.",
            },
            { name: "contactName", label: "Người liên hệ chính" },
            { name: "contactEmail", label: "Email liên hệ", type: "email" },
            { name: "contactPhone", label: "Điện thoại liên hệ" },
            { name: "paymentTerms", label: "Điều khoản thanh toán" },
            ...(agent
              ? [{ name: "isActive", label: "Đang hợp tác", type: "checkbox" as const }]
              : []),
          ]}
          onSubmit={saveAgent}
          onClose={() => setEditAgent(null)}
        />
      )}
    </div>
  );
}
