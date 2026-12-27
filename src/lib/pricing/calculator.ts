import type { CostBasis, PricingMode } from "@prisma/client";

export interface CostLineInput {
  costBasis: CostBasis;
  quantity: number;
  unitCostOriginal: number;
  exchangeRate: number;
}

export interface PricingCalculationResult {
  totalPax: number;
  payingPax: number;
  focPax: number;
  totalCostVnd: number;
  totalSellVnd: number;
  totalSellOriginal: number;
  sellPricePerPaxOriginal: number;
  estimatedProfitVnd: number;
}

/**
 * Pure domain calculator for tour costing & pricing.
 * Handles FOC allocation (total cost covers totalPax, divided across payingPax)
 * and both MARKUP and MARGIN pricing modes.
 */
export function calculateQuotationPricing(params: {
  items: CostLineInput[];
  payingPax: number;
  focPax?: number;
  pricingMode: PricingMode;
  targetProfitPercent: number;
  quoteExchangeRate: number;
}): PricingCalculationResult {
  const payingPax = Math.max(1, params.payingPax);
  const focPax = Math.max(0, params.focPax ?? 0);
  const totalPax = payingPax + focPax;
  const quoteRate = params.quoteExchangeRate > 0 ? params.quoteExchangeRate : 1;

  let totalCostVnd = 0;
  for (const item of params.items) {
    const unitVnd = item.unitCostOriginal * (item.exchangeRate > 0 ? item.exchangeRate : 1);
    if (item.costBasis === "PER_PAX") {
      totalCostVnd += unitVnd * item.quantity * totalPax;
    } else if (item.costBasis === "PER_ROOM") {
      const rooms = Math.ceil(totalPax / 2);
      totalCostVnd += unitVnd * item.quantity * rooms;
    } else {
      totalCostVnd += unitVnd * item.quantity;
    }
  }

  let totalSellVnd = totalCostVnd;
  if (params.pricingMode === "MARGIN") {
    const marginRatio = Math.min(0.95, Math.max(0, params.targetProfitPercent / 100));
    totalSellVnd = totalCostVnd / (1 - marginRatio);
  } else {
    totalSellVnd = totalCostVnd * (1 + Math.max(0, params.targetProfitPercent) / 100);
  }

  const totalSellOriginal = Number((totalSellVnd / quoteRate).toFixed(2));
  const sellPricePerPaxOriginal = Number((totalSellOriginal / payingPax).toFixed(2));
  const estimatedProfitVnd = Number((totalSellVnd - totalCostVnd).toFixed(2));

  return {
    totalPax,
    payingPax,
    focPax,
    totalCostVnd: Number(totalCostVnd.toFixed(2)),
    totalSellVnd: Number(totalSellVnd.toFixed(2)),
    totalSellOriginal,
    sellPricePerPaxOriginal,
    estimatedProfitVnd,
  };
}
