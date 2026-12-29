import { groupRooms, overfullRooms } from "@/lib/departures/rooms";
import { allPassengers, type DossierData } from "./types";

/** Company-paid services without an input invoice yet. */
export function ordersWithoutInvoice(data: DossierData) {
  const done = new Set(data.invoices.map((i) => i.serviceOrderId));
  return data.departure.serviceOrders.filter((o) => o.payer === "COMPANY" && !done.has(o.id));
}

/** What is still open in the group's file, most urgent first. */
export function openPoints(data: DossierData): string[] {
  const d = data.departure;
  const points: string[] = [];
  if (d.guideAssignments.length === 0) points.push("Chưa phân công hướng dẫn viên.");
  if (
    d.vehicleAssignments.length === 0 &&
    !d.serviceOrders.some((o) => o.serviceCategory === "TRANSPORT")
  ) {
    points.push("Chưa có xe.");
  }
  if (d.businessLine === "INBOUND") {
    for (const [direction, label] of [
      ["ARRIVAL", "đón"],
      ["DEPARTURE", "tiễn"],
    ]) {
      if (!d.flightDetails.some((f) => f.direction === direction)) {
        points.push(`Chưa nhập chuyến bay ${label}.`);
      }
    }
  }
  const waiting = d.serviceOrders.filter((o) => o.status === "DRAFT" || o.status === "REQUESTED");
  if (waiting.length > 0) {
    points.push(`${waiting.length} dịch vụ chưa được nhà cung cấp xác nhận.`);
  }
  const passengers = allPassengers(data);
  const expected = d.bookings.reduce((s, b) => s + b.totalPax, 0);
  if (passengers.length < expected) {
    points.push(`Danh sách khách mới có ${passengers.length}/${expected} người.`);
  }
  const noRoom = passengers.filter((p) => !p.roomLabel && !p.roomPreference).length;
  if (noRoom > 0) points.push(`${noRoom} khách chưa xếp phòng.`);
  const overfull = overfullRooms(groupRooms(passengers));
  if (overfull.length > 0) {
    points.push(`Phòng quá số người: ${overfull.map((r) => r.label || r.roomType).join(", ")}.`);
  }
  if (["COMPLETED", "SETTLED"].includes(d.status) && data.settlement) {
    if (data.settlement.missingActual > 0) {
      points.push(`${data.settlement.missingActual} khoản chưa nhập thực chi.`);
    }
    const missing = ordersWithoutInvoice(data).length;
    if (missing > 0) points.push(`${missing} dịch vụ công ty thanh toán chưa có hóa đơn.`);
  }
  return points;
}
