"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Building2, FileSpreadsheet, Plus, UserPlus, Users } from "lucide-react";
import { useBusinessLine } from "@/components/providers/app-providers";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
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
  defaultCommissionRate: string;
  creditLimitVnd: string;
  currentBalanceVnd: string;
  contacts: Array<{ fullName: string; email: string | null; phone: string | null }>;
  _count: { bookings: number; quotations: number };
}

const MARKET_LABELS: Record<string, string> = {
  CHINA: "Trung Quốc",
  SOUTH_KOREA: "Hàn Quốc",
  JAPAN: "Nhật Bản",
  EUROPE: "Châu Âu",
  NORTH_AMERICA: "Bắc Mỹ",
  SOUTHEAST_ASIA: "Đông Nam Á",
  OTHER: "Thị trường khác",
};

export function CrmWorkspace() {
  const { businessLine } = useBusinessLine();
  const [activeTab, setActiveTab] = React.useState<"customers" | "agents">("customers");
  const [customers, setCustomers] = React.useState<CustomerRow[]>([]);
  const [agents, setAgents] = React.useState<AgentRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [customerModalOpen, setCustomerModalOpen] = React.useState(false);
  const [agentModalOpen, setAgentModalOpen] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [cusForm, setCusForm] = React.useState({
    customerType: "DOMESTIC",
    fullName: "",
    passportName: "",
    phone: "",
    email: "",
    nationality: "Việt Nam",
    language: "Tiếng Việt",
    source: "WEBSITE",
    dietaryRequirements: "",
    notes: "",
  });

  const [agentForm, setAgentForm] = React.useState({
    companyName: "",
    country: "",
    market: "SOUTH_KOREA",
    preferredLanguage: "English",
    paymentTerms: "Thanh toán trước khởi hành 14 ngày",
    defaultCommissionRate: "10",
    creditLimitVnd: "200000000",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    notes: "",
  });

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cusType =
        businessLine === "DOMESTIC"
          ? "DOMESTIC"
          : businessLine === "INBOUND"
          ? "INBOUND"
          : "ALL";

      const [cusRes, agtRes] = await Promise.all([
        fetch(`/api/customers?type=${cusType}`, { cache: "no-store" }),
        fetch("/api/agents", { cache: "no-store" }),
      ]);

      const cusJson = await cusRes.json();
      const agtJson = await agtRes.json();
      if (!cusRes.ok) throw new Error(cusJson.error || "Không thể tải danh sách khách hàng");
      if (!agtRes.ok) throw new Error(agtJson.error || "Không thể tải danh sách đại lý");

      setCustomers(cusJson.customers ?? []);
      setAgents(agtJson.agents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải dữ liệu CRM");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cusForm),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Không thể tạo khách hàng");
        return;
      }
      setCustomerModalOpen(false);
      setCusForm({
        customerType: "DOMESTIC",
        fullName: "",
        passportName: "",
        phone: "",
        email: "",
        nationality: "Việt Nam",
        language: "Tiếng Việt",
        source: "WEBSITE",
        dietaryRequirements: "",
        notes: "",
      });
      fetchData();
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(agentForm),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Không thể tạo đại lý");
        return;
      }
      setAgentModalOpen(false);
      setAgentForm({
        companyName: "",
        country: "",
        market: "SOUTH_KOREA",
        preferredLanguage: "English",
        paymentTerms: "Thanh toán trước khởi hành 14 ngày",
        defaultCommissionRate: "10",
        creditLimitVnd: "200000000",
        contactName: "",
        contactEmail: "",
        contactPhone: "",
        notes: "",
      });
      fetchData();
    } finally {
      setSaving(false);
    }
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
      header: "Hạn mức công nợ",
      cell: ({ row }) => formatCompactVnd(Number(row.original.creditLimitVnd || 0)),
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
        <Link href={`/quotations?travelAgentId=${row.original.id}&businessLine=INBOUND`}>
          <Button variant="ghost" size="sm">
            <FileSpreadsheet className="h-3.5 w-3.5 text-accent" />
            Lập Báo giá
          </Button>
        </Link>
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
          <Button
            variant="outline"
            onClick={() => {
              setFormError(null);
              setAgentModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Thêm Đại lý B2B
          </Button>
          <Button
            onClick={() => {
              setFormError(null);
              setCustomerModalOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Thêm Khách hàng
          </Button>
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

      {error ? (
        <ErrorState message={error} onRetry={fetchData} />
      ) : activeTab === "customers" ? (
        <DataTable
          columns={customerColumns}
          data={customers}
          isLoading={loading}
          searchPlaceholder="Tìm tên, SĐT, email, quốc tịch..."
          emptyTitle="Chưa có dữ liệu khách hàng"
          emptyDescription="Nhấn 'Thêm Khách hàng' để tạo hồ sơ khách nội địa, Inbound hoặc doanh nghiệp."
        />
      ) : (
        <DataTable
          columns={agentColumns}
          data={agents}
          isLoading={loading}
          searchPlaceholder="Tìm tên đại lý, quốc gia, thị trường..."
          emptyTitle="Chưa có đại lý đối tác"
          emptyDescription="Nhấn 'Thêm Đại lý B2B' để quản lý đối tác Inbound/Domestic, hoa hồng và hạn mức công nợ."
        />
      )}

      {/* Create Customer Modal */}
      <Modal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        title="Thêm Khách hàng mới"
        description="Hệ thống tự động kiểm tra trùng lặp theo số điện thoại và email."
      >
        <form onSubmit={handleCreateCustomer} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Phân loại khách *</label>
              <Select
                value={cusForm.customerType}
                onChange={(e) => setCusForm({ ...cusForm, customerType: e.target.value })}
              >
                <option value="DOMESTIC">Khách Nội địa</option>
                <option value="INBOUND">Khách Quốc tế (Inbound)</option>
                <option value="CORPORATE">Khách Doanh nghiệp / Đoàn</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Nguồn khách</label>
              <Select
                value={cusForm.source}
                onChange={(e) => setCusForm({ ...cusForm, source: e.target.value })}
              >
                <option value="WEBSITE">Website</option>
                <option value="FACEBOOK">Facebook</option>
                <option value="TIKTOK">TikTok</option>
                <option value="ZALO">Zalo</option>
                <option value="GOOGLE">Google</option>
                <option value="AGENT">Đại lý</option>
                <option value="PARTNER">Đối tác</option>
                <option value="REFERRAL">Khách cũ giới thiệu</option>
                <option value="OTHER">Khác</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Họ tên *</label>
              <Input
                required
                value={cusForm.fullName}
                onChange={(e) => setCusForm({ ...cusForm, fullName: e.target.value })}
                placeholder="Nguyễn Văn A / Kim Min-jun"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Họ tên theo hộ chiếu (Inbound)</label>
              <Input
                value={cusForm.passportName}
                onChange={(e) => setCusForm({ ...cusForm, passportName: e.target.value })}
                placeholder="KIM MIN JUN"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Số điện thoại</label>
              <Input
                value={cusForm.phone}
                onChange={(e) => setCusForm({ ...cusForm, phone: e.target.value })}
                placeholder="+84 90..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email</label>
              <Input
                type="email"
                value={cusForm.email}
                onChange={(e) => setCusForm({ ...cusForm, email: e.target.value })}
                placeholder="email@example.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Quốc tịch</label>
              <Input
                value={cusForm.nationality}
                onChange={(e) => setCusForm({ ...cusForm, nationality: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Yêu cầu ăn uống</label>
              <Input
                value={cusForm.dietaryRequirements}
                onChange={(e) => setCusForm({ ...cusForm, dietaryRequirements: e.target.value })}
                placeholder="Halal, Ăn chay, Dị ứng hải sản..."
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Ghi chú nội bộ</label>
            <Textarea
              value={cusForm.notes}
              onChange={(e) => setCusForm({ ...cusForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCustomerModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Lưu khách hàng"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Travel Agent Modal */}
      <Modal
        open={agentModalOpen}
        onClose={() => setAgentModalOpen(false)}
        title="Thêm Đại lý / Đối tác B2B"
        description="Quản lý đối tác gửi khách Inbound và Domestic, hoa hồng và hạn mức công nợ."
      >
        <form onSubmit={handleCreateAgent} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Tên công ty đại lý *</label>
              <Input
                required
                value={agentForm.companyName}
                onChange={(e) => setAgentForm({ ...agentForm, companyName: e.target.value })}
                placeholder="HanaTour Korea / EuroAsia Travel"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Quốc gia *</label>
              <Input
                required
                value={agentForm.country}
                onChange={(e) => setAgentForm({ ...agentForm, country: e.target.value })}
                placeholder="South Korea"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Thị trường</label>
              <Select
                value={agentForm.market}
                onChange={(e) => setAgentForm({ ...agentForm, market: e.target.value })}
              >
                <option value="CHINA">Trung Quốc</option>
                <option value="SOUTH_KOREA">Hàn Quốc</option>
                <option value="JAPAN">Nhật Bản</option>
                <option value="EUROPE">Châu Âu</option>
                <option value="NORTH_AMERICA">Bắc Mỹ</option>
                <option value="SOUTHEAST_ASIA">Đông Nam Á</option>
                <option value="OTHER">Khác</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Ngôn ngữ giao dịch</label>
              <Input
                value={agentForm.preferredLanguage}
                onChange={(e) => setAgentForm({ ...agentForm, preferredLanguage: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Mức hoa hồng mặc định (%)</label>
              <Input
                type="number"
                step="0.5"
                value={agentForm.defaultCommissionRate}
                onChange={(e) =>
                  setAgentForm({ ...agentForm, defaultCommissionRate: e.target.value })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Hạn mức công nợ (VND)</label>
              <Input
                type="number"
                value={agentForm.creditLimitVnd}
                onChange={(e) => setAgentForm({ ...agentForm, creditLimitVnd: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Người liên hệ chính</label>
              <Input
                value={agentForm.contactName}
                onChange={(e) => setAgentForm({ ...agentForm, contactName: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email liên hệ</label>
              <Input
                type="email"
                value={agentForm.contactEmail}
                onChange={(e) => setAgentForm({ ...agentForm, contactEmail: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Điều khoản thanh toán</label>
            <Input
              value={agentForm.paymentTerms}
              onChange={(e) => setAgentForm({ ...agentForm, paymentTerms: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAgentModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Đang lưu..." : "Lưu đại lý"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
