"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/select";
import type { AgentDetails } from "@/lib/quotations/agent-details";
import { formatCurrency } from "@/lib/utils";

const PRICES = [
  ["singleSupplement", "Phụ thu phòng đơn (單房差)"],
  ["childWithBed", "Trẻ em có giường (小孩佔床)"],
  ["childNoBed", "Trẻ em không giường (小孩不佔床)"],
] as const;

const TEXTS = [
  ["flights", "Chuyến bay (航班)"],
  ["hotels", "Khách sạn từng đêm (住宿飯店)"],
  ["inclusions", "Bao gồm (含)"],
  ["exclusions", "Không bao gồm (不含)"],
] as const;

/** Fields of the quotation sheet for an agent: extra prices, hotels and the program. */
export function AgentDetailsFields({
  value,
  currency,
  dayCount,
  onChange,
}: {
  value: AgentDetails;
  currency: string;
  dayCount: number;
  onChange: (value: AgentDetails) => void;
}) {
  const setDay = (index: number, patch: Partial<AgentDetails["days"][number]>) =>
    onChange({
      ...value,
      days: value.days.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    });

  return (
    <details className="rounded-md border p-3">
      <summary className="cursor-pointer text-xs font-semibold">
        Nội dung cho đại lý (團體報價單): phụ thu, khách sạn, lịch trình
      </summary>
      <div className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          {PRICES.map(([key, label]) => (
            <label key={key} className="text-xs font-medium">
              {label} ({currency})
              <Input
                type="number"
                min={0}
                step="any"
                className="mt-1"
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TEXTS.map(([key, label]) => (
            <label key={key} className="text-xs font-medium">
              {label}
              <Textarea
                className="mt-1"
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {value.days.map((day, i) => (
          <fieldset key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-3">
            <legend className="px-1 text-xs font-semibold">Ngày {i + 1}</legend>
            <Input
              aria-label={`Tuyến ngày ${i + 1}`}
              placeholder="Tuyến trong ngày"
              className="sm:col-span-3"
              value={day.title}
              onChange={(e) => setDay(i, { title: e.target.value })}
            />
            <Textarea
              aria-label={`Lịch trình ngày ${i + 1}`}
              placeholder="行程景點"
              className="sm:col-span-2"
              value={day.program}
              onChange={(e) => setDay(i, { program: e.target.value })}
            />
            <Textarea
              aria-label={`Bữa ăn ngày ${i + 1}`}
              placeholder={"B:\nL:\nD:"}
              value={day.meals}
              onChange={(e) => setDay(i, { meals: e.target.value })}
            />
          </fieldset>
        ))}
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              // Fills up to the length of the tour, then adds one day at a time.
              const missing = Math.max(1, dayCount - value.days.length);
              const added = Array.from({ length: missing }, () => ({
                title: "",
                program: "",
                meals: "",
              }));
              onChange({ ...value, days: [...value.days, ...added] });
            }}
          >
            Thêm ngày
          </Button>
          {value.days.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onChange({ ...value, days: value.days.slice(0, -1) })}
            >
              Bớt ngày cuối
            </Button>
          )}
        </div>
      </div>
    </details>
  );
}

export interface QuoteCompany {
  legalName: string;
  agentContact: string;
  agentTerms: string;
}

/** The sheet sent to the agent. It never shows costs or profit. */
export function AgentQuoteSheet({
  quote,
  details,
  company,
}: {
  quote: {
    code: string;
    title: string;
    agent: string;
    currency: string;
    period: string;
    validUntil: string | null;
    tierLabel: string;
    pricePerPax: number;
  };
  details: AgentDetails;
  company: QuoteCompany | null;
}) {
  const price = (value: number) => `${formatCurrency(value, quote.currency)} / PAX`;
  const rows: Array<[string, string]> = [
    ["航班", details.flights],
    ["住宿飯店", details.hotels],
    ["含", details.inclusions],
    ["不含", details.exclusions],
    ["備註", company?.agentTerms ?? ""],
    ["外站聯絡人", company?.agentContact ?? ""],
  ];
  return (
    <div className="document">
      <p className="text-center font-semibold">{company?.legalName}</p>
      <h2 className="my-3 text-center text-lg font-bold">越南 LOCAL 團體報價單</h2>
      <p className="mb-3 text-center">{quote.title}</p>
      <table className="mb-3">
        <tbody>
          <tr>
            <td>團號: {quote.code}</td>
            <td>訂團公司: {quote.agent}</td>
          </tr>
          <tr>
            <td>日期: {quote.period}</td>
            <td>報價有效期: {quote.validUntil}</td>
          </tr>
          <tr>
            <td>
              <strong>報價 ({quote.tierLabel}): {price(quote.pricePerPax)}</strong>
            </td>
            <td>
              {details.singleSupplement > 0 && <div>單房差: {price(details.singleSupplement)}</div>}
              {details.childWithBed > 0 && <div>小孩佔床: {price(details.childWithBed)}</div>}
              {details.childNoBed > 0 && <div>小孩不佔床: {price(details.childNoBed)}</div>}
            </td>
          </tr>
        </tbody>
      </table>
      {details.days.length > 0 && (
        <table className="mb-3">
          <thead>
            <tr>
              <th className="w-16">日期</th>
              <th>行程景點</th>
              <th className="w-1/3">用餐安排</th>
            </tr>
          </thead>
          <tbody>
            {details.days.map((day, i) => (
              <tr key={i}>
                <td>第{i + 1}天</td>
                <td>
                  <strong>{day.title}</strong>
                  <div className="whitespace-pre-line">{day.program}</div>
                </td>
                <td className="whitespace-pre-line">{day.meals}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table>
        <tbody>
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <tr key={label}>
                <td className="w-24">{label}</td>
                <td className="whitespace-pre-line">{value}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <table className="plain mt-6">
        <tbody>
          <tr>
            <td className="h-28 text-center font-semibold">訂團公司簽章</td>
            <td className="h-28 text-center font-semibold">外站確認章</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
