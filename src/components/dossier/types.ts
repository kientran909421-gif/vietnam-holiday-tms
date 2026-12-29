import type { Dossier } from "@/lib/departures/dossier";
import { formatCurrency } from "@/lib/utils";

/** The shape of a value after it was sent as JSON: dates and decimals become strings. */
type Json<T> = T extends { toJSON(): unknown }
  ? string
  : T extends Array<infer U>
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

export type DossierData = Json<Dossier>;
export type DossierOrder = DossierData["departure"]["serviceOrders"][number];

export interface TabProps {
  data: DossierData;
  reload: () => void;
}

export const vnd = (value: number | string | null | undefined) =>
  value === null || value === undefined ? "—" : formatCurrency(Number(value));

/** 2026-11-05T... becomes 05/11/2026. */
export const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Date of one day of the tour, YYYY-MM-DD. */
export function dayDate(departureDate: string, index: number): string {
  const date = new Date(`${departureDate.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + index);
  return date.toISOString().slice(0, 10);
}

/** Paying guests plus tour leaders and free guests, the way the company writes it: 18 + 1. */
export function paxText(data: DossierData, leader = "T/L"): string {
  let paying = 0;
  let free = 0;
  for (const b of data.departure.bookings) {
    free += b.focCount;
    paying += b.totalPax - b.focCount;
  }
  return free > 0 ? `${paying} + ${free} ${leader}` : String(paying);
}

export const allPassengers = (data: DossierData) =>
  data.departure.bookings.flatMap((b) => b.passengers);
