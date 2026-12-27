import type { BookingStatus } from "@prisma/client";

/**
 * Strict Booking State Machine (Resolves BUG-03).
 * Terminal states: CANCELLED (can only move to REFUNDED), REFUNDED (terminal), COMPLETED (terminal).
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

export function canTransitionBookingStatus(
  from: BookingStatus,
  to: BookingStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}
