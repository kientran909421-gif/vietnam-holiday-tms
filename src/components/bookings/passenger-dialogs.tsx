"use client";

import * as React from "react";
import { FormDialog, type FormValues } from "@/components/ui/form-dialog";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/select";
import { errorText, sendJson } from "@/lib/client-api";
import { parsePassengerTable } from "@/lib/departures/passenger-import";
import { groupRooms, overfullRooms, roomSummary } from "@/lib/departures/rooms";
import { PASSENGER_TYPES, toOptions, withEmpty } from "@/lib/form-options";

export interface BookingPassengerRow {
  id: string;
  passengerId: string;
  pickupPoint: string | null;
  roomPreference: string | null;
  roomLabel: string | null;
  passenger: {
    fullName: string;
    passportName: string | null;
    gender: string | null;
    dateOfBirth: string | null;
    passengerType: string;
    nationality: string | null;
    idCardOrPassport: string | null;
    passportExpiry: string | null;
    visaStatus: string | null;
    dietaryNotes: string | null;
    phone: string | null;
  };
}

const ROOM_TYPES = {
  DBL: "Phòng đôi (DBL)",
  TWN: "Phòng 2 giường (TWN)",
  SGL: "Phòng đơn (SGL)",
  TRP: "Phòng ba (TRP)",
  FAMILY: "Phòng gia đình",
};

interface Props {
  booking: { id: string; code: string; businessLine: "DOMESTIC" | "INBOUND"; totalPax: number };
  onDone: () => void;
  onClose: () => void;
}

/** Adds one passenger, or corrects the given one. */
export function PassengerDialog({
  booking,
  row,
  onDone,
  onClose,
}: Props & { row?: BookingPassengerRow }) {
  const inbound = booking.businessLine === "INBOUND";
  const p = row?.passenger;
  const initial: FormValues = row
    ? {
        fullName: p!.fullName,
        passportName: p!.passportName ?? "",
        passengerType: p!.passengerType,
        gender: p!.gender ?? "",
        dateOfBirth: p!.dateOfBirth?.slice(0, 10) ?? "",
        nationality: p!.nationality ?? "",
        idCardOrPassport: p!.idCardOrPassport ?? "",
        passportExpiry: p!.passportExpiry?.slice(0, 10) ?? "",
        visaStatus: p!.visaStatus ?? "",
        phone: p!.phone ?? "",
        dietaryNotes: p!.dietaryNotes ?? "",
        pickupPoint: row.pickupPoint ?? "",
        roomType: row.roomPreference ?? "",
        roomLabel: row.roomLabel ?? "",
      }
    : { passengerType: "ADULT", roomType: "DBL" };

  return (
    <FormDialog
      title={row ? `Sửa hành khách ${p!.fullName}` : `Thêm hành khách: ${booking.code}`}
      description="Thông tin này dùng cho danh sách khách, chia phòng và các giấy tờ của đoàn."
      initial={initial}
      fields={[
        { name: "fullName", label: "Họ và tên", required: true },
        {
          name: "passengerType",
          label: "Loại khách",
          type: "select",
          options: toOptions(PASSENGER_TYPES),
        },
        ...(inbound
          ? [{ name: "passportName", label: "Họ tên trên hộ chiếu", placeholder: "KIM MIN JUN" }]
          : []),
        {
          name: "gender",
          label: "Giới tính",
          type: "select",
          options: withEmpty("-- Chưa rõ --", toOptions({ M: "Nam", F: "Nữ" })),
        },
        { name: "dateOfBirth", label: "Ngày sinh", type: "date" },
        { name: "idCardOrPassport", label: inbound ? "Số hộ chiếu" : "Số CCCD" },
        ...(inbound
          ? [
              { name: "passportExpiry", label: "Hộ chiếu hết hạn", type: "date" as const },
              { name: "nationality", label: "Quốc tịch" },
              { name: "visaStatus", label: "Tình trạng visa" },
            ]
          : [{ name: "pickupPoint", label: "Điểm đón khách" }]),
        { name: "phone", label: "Điện thoại" },
        {
          name: "roomLabel",
          label: "Phòng số",
          placeholder: "TWN 1",
          hint: "Khách ghi cùng một phòng sẽ ở chung.",
        },
        {
          name: "roomType",
          label: "Loại phòng",
          type: "select",
          options: withEmpty("-- Chưa chọn --", toOptions(ROOM_TYPES)),
          hint: "Dùng khi chưa có phòng số.",
        },
        { name: "dietaryNotes", label: "Ghi chú, ăn uống, dị ứng", wide: true },
      ]}
      submitLabel="Lưu hành khách"
      onSubmit={async (values) => {
        const url = `/api/bookings/${booking.id}/passengers`;
        if (row) await sendJson("PATCH", url, { ...values, id: row.id });
        else await sendJson("POST", url, values);
        onDone();
      }}
      onClose={onClose}
    />
  );
}

/** Takes the guest list or rooming list copied from Excel. Nothing is saved before the preview. */
export function PassengerImportDialog({
  booking,
  current,
  onDone,
  onClose,
}: Props & { current: number }) {
  const [text, setText] = React.useState("");
  const [replace, setReplace] = React.useState(current > 0);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const { passengers, errors } = React.useMemo(
    () => (text.trim() ? parsePassengerTable(text) : { passengers: [], errors: [] }),
    [text]
  );
  const rooms = groupRooms(
    passengers.map((p, i) => ({
      passengerId: String(i),
      roomLabel: p.roomLabel,
      roomPreference: null,
    }))
  );
  const total = passengers.length + (replace ? 0 : current);
  const warnings = [
    ...overfullRooms(rooms).map((r) => `Phòng ${r.label} có ${r.passengerIds.length} người.`),
    ...(passengers.length > 0 && total !== booking.totalPax
      ? [`Booking có ${booking.totalPax} khách, danh sách sẽ là ${total}.`]
      : []),
  ];

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await sendJson("POST", `/api/bookings/${booking.id}/passengers`, { passengers, replace });
      onDone();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      title={`Dán danh sách khách từ Excel: ${booking.code}`}
      description="Trong Excel, bôi đen cả dòng tiêu đề và các dòng khách, bấm Ctrl+C rồi dán vào ô dưới."
      size="xl"
    >
      <div className="space-y-4 text-xs">
        <Textarea
          aria-label="Danh sách chép từ Excel"
          autoFocus
          className="min-h-[110px] whitespace-pre font-mono text-xs"
          placeholder="STT	Loại phòng	Tên tiếng Trung	Tên tiếng Anh	Ngày tháng năm sinh	Giới tính	Số hộ chiếu	Ghi chú"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {current > 0 && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Thay toàn bộ {current} khách đang có bằng danh sách này
          </label>
        )}
        {[...errors, ...(error ? [error] : [])].map((e) => (
          <p key={e} role="alert" className="rounded-md bg-destructive/10 p-2 text-destructive">
            {e}
          </p>
        ))}
        {warnings.map((w) => (
          <p key={w} className="rounded-md bg-warning/10 p-2">
            {w}
          </p>
        ))}
        {passengers.length > 0 && (
          <>
            <p className="font-medium">
              Đọc được {passengers.length} khách. Phòng: {roomSummary(rooms) || "chưa có"}.
            </p>
            <div className="max-h-64 overflow-auto rounded-md border">
              <table className="w-full">
                <thead className="bg-muted/40 text-left text-muted-foreground">
                  <tr>
                    {["Phòng", "Họ tên", "Tên hộ chiếu", "Ngày sinh", "GT", "Số hộ chiếu", "Loại", "Ghi chú"].map(
                      (h) => (
                        <th key={h} className="p-2 font-medium">
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {passengers.map((p, i) => (
                    <tr key={i}>
                      <td className="p-2">{p.roomLabel}</td>
                      <td className="p-2">{p.fullName}</td>
                      <td className="p-2">{p.passportName}</td>
                      <td className="p-2">{p.dateOfBirth.split("-").reverse().join("/")}</td>
                      <td className="p-2">{p.gender}</td>
                      <td className="p-2">{p.idCardOrPassport}</td>
                      <td className="p-2">
                        {PASSENGER_TYPES[p.passengerType as keyof typeof PASSENGER_TYPES]}
                      </td>
                      <td className="p-2">{p.dietaryNotes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            Hủy
          </Button>
          <Button
            disabled={saving || passengers.length === 0 || errors.length > 0}
            onClick={save}
          >
            {saving ? "Đang lưu..." : `Lưu ${passengers.length} khách`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
