import { describe, it, expect } from "vitest";
import { canTransitionBookingStatus } from "@/lib/booking/state-machine";

describe("BUG-03: Booking State Machine", () => {
  it("allows valid forward lifecycle transitions", () => {
    expect(canTransitionBookingStatus("NEW", "CONFIRMED")).toBe(true);
    expect(canTransitionBookingStatus("CONFIRMED", "PARTIALLY_PAID")).toBe(true);
    expect(canTransitionBookingStatus("PARTIALLY_PAID", "FULLY_PAID")).toBe(true);
    expect(canTransitionBookingStatus("FULLY_PAID", "OPERATING")).toBe(true);
    expect(canTransitionBookingStatus("OPERATING", "COMPLETED")).toBe(true);
    expect(canTransitionBookingStatus("CONFIRMED", "CANCELLED")).toBe(true);
    expect(canTransitionBookingStatus("CANCELLED", "REFUNDED")).toBe(true);
  });

  it("rejects reopening CANCELLED bookings to CONFIRMED or OPERATING", () => {
    expect(canTransitionBookingStatus("CANCELLED", "CONFIRMED")).toBe(false);
    expect(canTransitionBookingStatus("CANCELLED", "OPERATING")).toBe(false);
    expect(canTransitionBookingStatus("CANCELLED", "FULLY_PAID")).toBe(false);
  });

  it("rejects any transition out of terminal REFUNDED or COMPLETED states", () => {
    expect(canTransitionBookingStatus("REFUNDED", "CONFIRMED")).toBe(false);
    expect(canTransitionBookingStatus("REFUNDED", "OPERATING")).toBe(false);
    expect(canTransitionBookingStatus("COMPLETED", "CANCELLED")).toBe(false);
    expect(canTransitionBookingStatus("COMPLETED", "OPERATING")).toBe(false);
  });

  it("allows idempotent same-status transition", () => {
    expect(canTransitionBookingStatus("CANCELLED", "CANCELLED")).toBe(true);
  });
});
