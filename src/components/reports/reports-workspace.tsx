"use client";

import * as React from "react";
import { Download, Printer } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { formatCompactVnd } from "@/lib/utils";

interface AnalyticsData {
  metrics: {
    totalBookings: number;
    activeBookings: number;
    quotationConversionRate: number;
    cancellationRate: number;
  };
  revenueByMonth: Array<{ month: string; revenue: number }>;
  bookingsBySource: Array<{ source: string; count: number }>;
  topTours: Array<{ name: string; bookings: number; revenue: number }>;
  costStructure: Array<{ category: string; amount: number }>;
  inboundMarkets: Array<{ market: string; revenue: number }>;
}

export function ReportsWorkspace() {
  const { businessLine } = useBusinessLine();
  const [data, setData] = React.useState<AnalyticsData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/analytics?businessLine=${businessLine}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi tải báo cáo");
    } finally {
      setLoading(false);
    }
  }, [businessLine]);

  React.useEffect(() => {
    load();
  }, [load]);

  function handleExportCsv() {
    window.location.href = `/api/reports/analytics?businessLine=${businessLine}&format=csv`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Báo cáo & Phân tích Kinh doanh</h1>
          <p className="text-xs text-muted-foreground">
            Phân tích hiệu quả bán hàng, cơ cấu chi phí, thị trường Inbound và xuất Excel/PDF
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            Xuất Excel (CSV)
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            In / Lưu PDF
          </Button>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Tổng Booking</p>
                <p className="mt-1 text-lg font-semibold">{data.metrics.totalBookings}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Booking hiệu lực</p>
                <p className="mt-1 text-lg font-semibold text-success">
                  {data.metrics.activeBookings}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Tỷ lệ chuyển đổi Báo giá</p>
                <p className="mt-1 text-lg font-semibold text-accent">
                  {data.metrics.quotationConversionRate}%
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Tỷ lệ hủy Booking</p>
                <p className="mt-1 text-lg font-semibold text-destructive">
                  {data.metrics.cancellationRate}%
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Doanh thu theo tháng</CardTitle>
                <CardDescription>Tổng doanh thu quy đổi VND từ Booking hiệu lực</CardDescription>
              </CardHeader>
              <CardContent>
                {data.revenueByMonth.length === 0 ? (
                  <EmptyState title="Chưa có dữ liệu theo tháng" description="Biểu đồ sẽ cập nhật tự động khi có Booking." />
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.revenueByMonth}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis width={80} tick={{ fontSize: 11 }} tickFormatter={(v) => formatCompactVnd(Number(v))} />
                        <Tooltip formatter={(v) => formatCompactVnd(Number(v ?? 0))} />
                        <Bar dataKey="revenue" fill="#16325C" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Top Tour bán chạy</CardTitle>
                <CardDescription>Xếp hạng theo doanh thu quy đổi VND</CardDescription>
              </CardHeader>
              <CardContent>
                {data.topTours.length === 0 ? (
                  <EmptyState title="Chưa có dữ liệu Tour" description="Dữ liệu sẽ hiển thị khi có Booking." />
                ) : (
                  <div className="divide-y text-xs">
                    {data.topTours.map((t, i) => (
                      <div key={i} className="flex items-center justify-between py-2.5">
                        <span className="font-medium">
                          {i + 1}. {t.name} ({t.bookings} BK)
                        </span>
                        <span className="font-semibold text-accent">
                          {formatCompactVnd(t.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
