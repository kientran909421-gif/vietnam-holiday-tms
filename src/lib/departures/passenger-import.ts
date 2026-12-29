import type { PassengerType } from "@prisma/client";

export interface ImportedPassenger {
  fullName: string;
  passportName: string;
  gender: "M" | "F" | "";
  dateOfBirth: string;
  idCardOrPassport: string;
  passengerType: PassengerType;
  roomLabel: string;
  dietaryNotes: string;
}

type Column = "room" | "name" | "latinName" | "idCard" | "dob" | "gender" | "passport" | "note";

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

/** Column titles of the company's guest list and rooming list, and common English ones. */
const HEADERS: Array<[RegExp, Column]> = [
  [/loai phong|^room/, "room"],
  [/tieng anh|passport name|english|latin/, "latinName"],
  [/tieng trung|ho (va )?ten|full ?name|^name$|^ten/, "name"],
  [/cmnd|cccd/, "idCard"],
  [/sinh|birth|^dob/, "dob"],
  [/gioi tinh|gender|^sex/, "gender"],
  [/ho chieu|passport/, "passport"],
  [/ghi chu|note|remark/, "note"],
];

/** Accepts 14/11/1961, 14-11-1961 and 1961-11-14. Returns null when it is not a real date. */
export function parseDate(text: string): string | null {
  const t = text.trim();
  const iso = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  const vn = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const parts = iso ? [iso[1], iso[2], iso[3]] : vn ? [vn[3], vn[2], vn[1]] : null;
  if (!parts) return null;
  const value = `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

/**
 * Reads cells copied from the guest list or rooming list in Excel (tab separated, with the
 * title row). A blank room cell means the same room as the row above, as in merged cells.
 */
export function parsePassengerTable(text: string): {
  passengers: ImportedPassenger[];
  errors: string[];
} {
  const rows = text.split(/\r?\n/).map((line) => line.split("\t").map((c) => c.trim()));
  let columns: Array<Column | null> | null = null;
  const passengers: ImportedPassenger[] = [];
  const errors: string[] = [];
  let room = "";

  rows.forEach((cells, index) => {
    if (cells.every((c) => !c)) return;
    if (!columns) {
      const found = cells.map((c) => HEADERS.find(([re]) => re.test(plain(c)))?.[1] ?? null);
      if (found.includes("name") || found.includes("latinName")) columns = found;
      return;
    }
    const get = (column: Column) => {
      const at = columns!.indexOf(column);
      return at >= 0 ? (cells[at] ?? "") : "";
    };
    if (cells.some((c) => /^(tong|total)\b/.test(plain(c)))) return;
    const name = get("name") || get("latinName");
    if (!name) return;
    const line = `Dòng ${index + 1} (${name})`;

    room = get("room") || room;
    const dob = get("dob");
    const dateOfBirth = dob ? parseDate(dob) : "";
    if (dateOfBirth === null) errors.push(`${line}: ngày sinh "${dob}" không đúng dạng ngày/tháng/năm.`);
    const g = plain(get("gender"));
    const note = get("note");
    const isLeader = /\bt\/?l\b|tour leader|truong doan|領隊/i.test(plain(note));
    passengers.push({
      fullName: name,
      passportName: get("latinName"),
      gender: /^(m|nam|male|男)/.test(g) ? "M" : /^(f|nu|female|女)/.test(g) ? "F" : "",
      dateOfBirth: dateOfBirth ?? "",
      idCardOrPassport: get("passport") || get("idCard"),
      passengerType: isLeader ? "TOUR_LEADER" : "ADULT",
      roomLabel: room,
      dietaryNotes: isLeader ? "" : note,
    });
  });

  if (!columns) errors.push("Không thấy dòng tiêu đề. Hãy chép cả dòng có chữ \"Tên tiếng Trung\", \"Số hộ chiếu\".");
  const seen = new Set<string>();
  for (const p of passengers) {
    const no = p.idCardOrPassport.toUpperCase();
    if (no && seen.has(no)) errors.push(`Số hộ chiếu ${no} bị lặp lại trong danh sách.`);
    seen.add(no);
  }
  return { passengers, errors };
}
