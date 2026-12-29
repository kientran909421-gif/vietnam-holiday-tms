"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PASSENGER_TYPES } from "@/lib/form-options";
import { groupRooms, roomSummary } from "@/lib/departures/rooms";
import { allPassengers, dmy, type TabProps } from "./types";

export function GuestsTab({ data }: TabProps) {
  const { bookings } = data.departure;
  if (bookings.length === 0) {
    return <EmptyState title="Chưa có Booking" description="Khách của đoàn lấy từ các Booking." />;
  }
  return (
    <div className="space-y-6">
      <p className="text-sm">
        Phòng cả đoàn:{" "}
        <strong>{roomSummary(groupRooms(allPassengers(data))) || "chưa xếp"}</strong>
      </p>
      {bookings.map((b) => (
        <Card key={b.id} className="overflow-x-auto">
          <CardHeader>
            <CardTitle>
              <Link href={`/bookings/${b.id}`} className="text-accent hover:underline">
                {b.code}
              </Link>{" "}
              • {b.travelAgent?.companyName ?? b.customer?.fullName ?? "Khách lẻ"} •{" "}
              {b.passengers.length}/{b.totalPax} khách
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Thêm, sửa hoặc dán danh sách từ Excel trong trang Booking.
            </p>
          </CardHeader>
          <CardContent>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-medium">STT</th>
                  <th className="font-medium">Phòng</th>
                  <th className="font-medium">Họ tên</th>
                  <th className="font-medium">Tên hộ chiếu</th>
                  <th className="font-medium">Ngày sinh</th>
                  <th className="font-medium">Giấy tờ</th>
                  <th className="font-medium">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {b.passengers.map((p, i) => (
                  <tr key={p.id}>
                    <td className="py-1.5">{i + 1}</td>
                    <td>{p.roomLabel ?? p.roomPreference ?? "—"}</td>
                    <td className="font-medium">
                      {p.passenger.fullName}{" "}
                      {p.passenger.passengerType !== "ADULT" && (
                        <Badge variant="accent">{PASSENGER_TYPES[p.passenger.passengerType]}</Badge>
                      )}
                    </td>
                    <td>{p.passenger.passportName}</td>
                    <td>{p.passenger.dateOfBirth ? dmy(p.passenger.dateOfBirth) : ""}</td>
                    <td>{p.passenger.idCardOrPassport}</td>
                    <td>{p.passenger.dietaryNotes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
