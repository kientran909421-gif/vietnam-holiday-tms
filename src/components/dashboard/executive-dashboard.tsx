"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Compass,
  CreditCard,
  DollarSign,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useBusinessLine } from "@/components/providers/app-providers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { formatCompactVnd, formatNumber } from "@/lib/utils";

interface DashboardResponse {
  kpis: {
    totalRevenue: number;
    domesticRevenue: number;
    inboundRevenue: number;
    totalCost: number | null;
    estimatedProfit: number | null;
    actualProfit: number | null;
    totalBookings: number;
    totalPax: number;
    operatingTours: number;
    upcomingTours: number;
    customerReceivables: number;
    supplierPayables: number;
  };
  revenueByBusinessLine: Array<{ name: string; revenue: number }>;
  alerts: Array<{
    id: string;
    label: string;
    count: number;
    severity: "CRITICAL" | "WARNING" | "OK";
    href: string;
  }>;
  generatedAt: string;
}

export function ExecutiveDashboard() {
  const { businessLine } = useBusinessLine();
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [data, setData] = React.useState<DashboardResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadDashboard = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ businessLine });
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);

      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Không thể tải dữ liệu bảng điều khiển.");
        return;
      }
      setData(json);
    } catch {
      setError("Lỗi kết nối tới máy chủ API.");
    } finally {
      setLoading(false);
    }
  }, [businessLine, fromDate, toDate]);

  React.useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const kpiCards = React.useMemo(() => {
    if (!data) return [];
    const k = data.kpis;
    return [
      { label: "Tổng doanh thu", value: formatCompactVnd(k.totalRevenue), icon: DollarSign, tone: "text-primary" },
      { label: "Doanh thu Nội địa", value: formatCompactVnd(k.domesticRevenue), icon: TrendingUp, tone: "text-accent" },
      { label: "Doanh thu Inbound", value: formatCompactVnd(k.inboundRevenue), icon: TrendingUp, tone: "text-accent" },
      {
        label: "Tổng chi phí",
        value: k.totalCost !== null ? formatCompactVnd(k.totalCost) : "Ẩn theo quyền",
        icon: Wallet,
        tone: "text-muted-foreground",
      },
      {
        label: "Lợi nhuận dự kiến",
        value: k.estimatedProfit !== null ? formatCompactVnd(k.estimatedProfit) : "Ẩn theo quyền",
        icon: TrendingUp,
        tone: "text-success",
      },
      {
        label: "Lợi nhuận thực tế",
        value: k.actualProfit !== null ? formatCompactVnd(k.actualProfit) : "Ẩn theo quyền",
        icon: CheckCircle2,
        tone: "text-success",
      },
      { label: "Tổng Booking", value: formatNumber(k.totalBookings), icon: CreditCard, tone: "text-primary" },
      { label: "Tổng lượng khách", value: formatNumber(k.totalPax), icon: Users, tone: "text-primary" },
      { label: "Tour đang vận hành", value: formatNumber(k.operatingTours), icon: Compass, tone: "text-accent" },
      { label: "Tour sắp khởi hành (14 ngày)", value: formatNumber(k.upcomingTours), icon: CalendarClock, tone: "text-warning" },
      { label: "Công nợ khách hàng (AR)", value: formatCompactVnd(k.customerReceivables), icon: Wallet, tone: "text-warning" },
      { label: "Công nợ nhà cung cấp (AP)", value: formatCompactVnd(k.supplierPayables), icon: Wallet, tone: "text-destructive" },
    ];
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Executive Dashboard
          </h1>
          <p className="text-xs text-muted-foreground">
            Tổng quan kinh doanh, vận hành và cảnh báo thực tế từ cơ sở dữ liệu PostgreSQL
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Từ:</span>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 w-36 text-xs"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Đến:</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 w-36 text-xs"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={loadDashboard} />
      ) : data ? (
        <>
          {/* 12 KPI Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpiCards.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label}>
                  <CardContent className="flex items-start justify-between p-4">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
                      <p className="text-lg font-semibold tracking-tight text-foreground">
                        {item.value}
                      </p>
                    </div>
                    <div className={`rounded-md bg-muted p-2 ${item.tone}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Analytics & Operational Alerts */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle>Doanh thu theo mảng kinh doanh</CardTitle>
                <CardDescription>
                  So sánh tổng doanh thu quy đổi VND giữa Domestic và Inbound
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.kpis.totalRevenue === 0 ? (
                  <EmptyState
                    title="Chưa có dữ liệu doanh thu"
                    description="Khi có Booking được tạo trong Phase 3, biểu đồ doanh thu sẽ tự động cập nhật từ dữ liệu thật."
                    className="py-10"
                  />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.revenueByBusinessLine}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val) => formatCompactVnd(Number(val ?? 0))}
                        />
                        <Bar dataKey="revenue" fill="#0D9488" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card id="operational-alerts" className="lg:col-span-5">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Operational Alerts</CardTitle>
                    <CardDescription>Cảnh báo vận hành và tài chính cần xử lý</CardDescription>
                  </div>
                  <AlertTriangle className="h-4 w-4 text-warning" />
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {data.alerts.map((alert) => (
                  <Link
                    key={alert.id}
                    href={alert.href}
                    className="flex items-center justify-between gap-3 rounded-md border p-3 text-xs transition-colors hover:bg-muted/60"
                  >
                    <span className="font-medium text-foreground">{alert.label}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant={
                          alert.severity === "CRITICAL"
                            ? "destructive"
                            : alert.severity === "WARNING"
                            ? "warning"
                            : "success"
                        }
                      >
                        {alert.count}
                      </Badge>
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
