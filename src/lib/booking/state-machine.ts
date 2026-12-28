import type { BookingStatus, DepartureStatus } from "@prisma/client";

/**
 * Booking lifecycle. Terminal: REFUNDED, COMPLETED. CANCELLED can only become REFUNDED.
 */
export const ALLOWED_BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  NEW: ["PENDING", "QUOTATION_SENT", "CONFIRMED", "CANCELLED"],
  PENDING: ["QUOTATION_SENT", "CONFIRMED", "CANCELLED"],
  QUOTATION_SENT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PARTIALLY_PAID", "FULLY_PAID", "OPERATING", "CANCELLED"],
  PARTIALLY_PAID: ["FULLY_PAID", "OPERATING", "CANCELLED"],
  FULLY_PAID: ["OPERATING", "COMPLETED", "CANCELLED"],
  OPERATING: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: ["REFUNDED"],
  REFUNDED: [],
};

/**
 * Statuses a person may set. The others follow receipts and refunds (paid, refunded)
 * or the departure (operating, completed).
 */
export const MANUAL_BOOKING_STATUSES: BookingStatus[] = [
  "PENDING",
  "QUOTATION_SENT",
  "CONFIRMED",
  "CANCELLED",
];

export function canTransitionBookingStatus(from: BookingStatus, to: BookingStatus): boolean {
  if (from === to) return true;
  return ALLOWED_BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}

export function manualBookingTargets(from: BookingStatus): BookingStatus[] {
  return ALLOWED_BOOKING_TRANSITIONS[from].filter((s) => MANUAL_BOOKING_STATUSES.includes(s));
}

/** SETTLED is only reached by closing the books, never by a status change. */
export const ALLOWED_DEPARTURE_TRANSITIONS: Record<DepartureStatus, DepartureStatus[]> = {
  PLANNED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PLANNED", "OPERATING", "CANCELLED"],
  OPERATING: ["COMPLETED"],
  COMPLETED: [],
  SETTLED: [],
  CANCELLED: ["PLANNED"],
};
