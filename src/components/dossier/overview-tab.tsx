"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormDialog } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/select";
import { errorText, sendJson } from "@/lib/client-api";
import { toOptions } from "@/lib/form-options";
import { openPoints } from "./checks";
import { dayDate, dmy, type TabProps } from "./types";

const DIRECTIONS = { ARRIVAL: "Chuyến đến", DEPARTURE: "Chuyến về", DOMESTIC: "Bay nội địa" };

export function OverviewTab({ data, reload }: TabProps) {
  const d = data.departure;
  const url = `/api/operations/departures/${d.id}`;
  const [addingFlight, setAddingFlight] = React.useState(false);
  const points = openPoints(data);

  async function removeFlight(id: string, name: string) {
    if (!confirm(`Xóa chuyến bay ${name}?`)) return;
    try {
      await sendJson("DELETE", `${url}/flights?flightId=${id}`);
      reload();
    } catch (e) {
      alert(errorText(e));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Việc còn thiếu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {points.length === 0 ? (
              <p className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                Hồ sơ đã đủ.
              </p>
            ) : (
              points.map((p) => (
                <p key={p} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  {p}
                </p>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Chuyến bay</CardTitle>
            {data.actions.edit && (
              <Button size="sm" variant="outline" onClick={() => setAddingFlight(true)}>
                <Plus className="h-3.5 w-3.5" />
                Thêm
              </Button>
            )}
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {d.flightDetails.length === 0 && (
              <p className="text-muted-foreground">Chưa có chuyến bay.</p>
            )}
            {d.flightDetails.map((f) => (
              <div key={f.id} className="flex items-center justify-between py-2">
                <div>
                  <p className="font-medium">
                    {f.flightNumber} {f.airportCode}/{f.arrivalAirport}
                  </p>
                  <p className="text-muted-foreground">
                    {DIRECTIONS[f.direction]} • {dmy(f.flightDatetime)} •{" "}
                    {f.flightDatetime.slice(11, 16)} đến {f.arrivalTime}
                  </p>
                </div>
                {data.actions.edit && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Xóa chuyến bay ${f.flightNumber}`}
                    onClick={() => removeFlight(f.id, f.flightNumber)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hướng dẫn viên và xe</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            {d.guideAssignments.map((a) => (
              <p key={a.id}>
                {a.guide.fullName}
                {a.guide.foreignName ? ` (${a.guide.foreignName})` : ""} • {a.guide.phone}
              </p>
            ))}
            {d.vehicleAssignments.map((a) => (
              <p key={a.id}>
                {a.vehicle.plateNumber} • {a.vehicle.seatCapacity} chỗ
                {a.driver ? ` • ${a.driver.fullName}` : ""}
              </p>
            ))}
            {d.guideAssignments.length + d.vehicleAssignments.length === 0 && (
              <p className="text-muted-foreground">Phân công ở trang Điều hành.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="lg:col-span-2">
        <ProgramEditor data={data} reload={reload} />
      </div>

      {addingFlight && (
        <FormDialog
          title="Thêm chuyến bay"
          description="Giờ bay và giờ đến là giờ địa phương ghi trên vé."
          initial={{
            direction: d.flightDetails.some((f) => f.direction === "ARRIVAL")
              ? "DEPARTURE"
              : "ARRIVAL",
            flightDate: (d.flightDetails.some((f) => f.direction === "ARRIVAL")
              ? d.returnDate
              : d.departureDate
            ).slice(0, 10),
          }}
          fields={[
            {
              name: "direction",
              label: "Chiều bay",
              type: "select",
              options: toOptions(DIRECTIONS),
            },
            { name: "flightDate", label: "Ngày bay", type: "date", required: true },
            { name: "flightNumber", label: "Số hiệu", required: true, placeholder: "VN123" },
            { name: "airline", label: "Hãng bay" },
            { name: "airportCode", label: "Sân bay đi", required: true, placeholder: "TPE" },
            { name: "arrivalAirport", label: "Sân bay đến", required: true, placeholder: "HAN" },
            { name: "departureTime", label: "Giờ bay", required: true, placeholder: "09:15" },
            { name: "arrivalTime", label: "Giờ đến", required: true, placeholder: "11:35" },
          ]}
          onSubmit={async (values) => {
            await sendJson("POST", `${url}/flights`, values);
            reload();
          }}
          onClose={() => setAddingFlight(false)}
        />
      )}
    </div>
  );
}

function ProgramEditor({ data, reload }: TabProps) {
  const d = data.departure;
  const [days, setDays] = React.useState(data.schedule);
  const [notes, setNotes] = React.useState(data.generalNotes);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const editable = data.actions.edit;
  const dirty = days !== data.schedule || notes !== data.generalNotes;

  // Another change reloads the file: take its text over, unless the user is typing.
  const loaded = React.useRef(data);
  React.useEffect(() => {
    const before = loaded.current;
    loaded.current = data;
    setDays((v) => (v === before.schedule ? data.schedule : v));
    setNotes((v) => (v === before.generalNotes ? data.generalNotes : v));
  }, [data]);

  const change = (index: number, patch: Partial<(typeof days)[number]>) =>
    setDays((prev) => prev.map((day, i) => (i === index ? { ...day, ...patch } : day)));

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      await sendJson("PATCH", `/api/operations/departures/${d.id}/sheet`, {
        days,
        generalNotes: notes,
      });
      // The saved text comes back with the reload and becomes the new starting point.
      loaded.current = { ...loaded.current, schedule: days, generalNotes: notes };
      setMessage("Đã lưu.");
      reload();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Chương trình từng ngày</CardTitle>
        {editable && (
          <div className="flex items-center gap-3">
            {message && <span className="text-xs text-muted-foreground">{message}</span>}
            <Button size="sm" disabled={saving || !dirty} onClick={save}>
              {saving ? "Đang lưu..." : "Lưu chương trình"}
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {days.map((day, i) => (
          <fieldset key={i} disabled={!editable} className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-xs font-semibold">
              Ngày {i + 1} ({dmy(dayDate(d.departureDate, i))})
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label={`Tuyến ngày ${i + 1}`}
                placeholder="Tuyến: Hà Nội - Sa Pa"
                value={day.title}
                onChange={(e) => change(i, { title: e.target.value })}
              />
              <Input
                aria-label={`Tuyến ngày ${i + 1} bằng tiếng Trung`}
                placeholder="行程 (tiếng Trung)"
                value={day.titleZh}
                onChange={(e) => change(i, { titleZh: e.target.value })}
              />
              <Textarea
                aria-label={`Chương trình ngày ${i + 1}`}
                placeholder="Các điểm tham quan, giờ giấc, người liên hệ"
                value={day.program}
                onChange={(e) => change(i, { program: e.target.value })}
              />
              <Textarea
                aria-label={`Chương trình ngày ${i + 1} bằng tiếng Trung`}
                placeholder="行程景點 (tiếng Trung, in cho khách và đại lý)"
                value={day.programZh}
                onChange={(e) => change(i, { programZh: e.target.value })}
              />
            </div>
          </fieldset>
        ))}
        <div>
          <p className="mb-1 text-xs font-medium">Lưu ý cho hướng dẫn viên</p>
          <Textarea
            aria-label="Lưu ý cho hướng dẫn viên"
            disabled={!editable}
            className="min-h-[120px]"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </CardContent>
    </Card>
  );
}
