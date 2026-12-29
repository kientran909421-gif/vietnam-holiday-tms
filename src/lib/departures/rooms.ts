import type { RoomType } from "@prisma/client";

export const ROOM_CAPACITY: Record<RoomType, number> = { SGL: 1, DBL: 2, TWN: 2, TRP: 3, FAMILY: 4 };

export interface RoomGuest {
  passengerId: string;
  roomPreference: string | null;
  roomLabel: string | null;
}

export interface Room {
  label: string;
  roomType: RoomType;
  passengerIds: string[];
}

const isRoomType = (value: string): value is RoomType => value in ROOM_CAPACITY;

/** Reads the type out of a rooming list label: "TWN 1" is a twin room. */
export function roomTypeOf(label: string | null | undefined): RoomType | null {
  const word = label?.trim().toUpperCase().match(/^[A-Z]+/)?.[0] ?? "";
  if (word === "FAM") return "FAMILY";
  return isRoomType(word) ? word : null;
}

/**
 * Guests with the same label share a room. Guests with only a room type are put together
 * in list order up to the size of the room, so two DBL guests make one room and not two.
 */
export function groupRooms(guests: RoomGuest[]): Room[] {
  const rooms: Room[] = [];
  const byLabel = new Map<string, Room>();
  const open = new Map<RoomType, Room>();
  for (const g of guests) {
    const label = g.roomLabel?.trim().toUpperCase().replace(/\s+/g, " ");
    const preferred = g.roomPreference && isRoomType(g.roomPreference) ? g.roomPreference : null;
    if (label) {
      let room = byLabel.get(label);
      if (!room) {
        room = { label, roomType: roomTypeOf(label) ?? preferred ?? "DBL", passengerIds: [] };
        byLabel.set(label, room);
        rooms.push(room);
      }
      room.passengerIds.push(g.passengerId);
    } else if (preferred) {
      let room = open.get(preferred);
      if (!room || room.passengerIds.length >= ROOM_CAPACITY[preferred]) {
        room = { label: "", roomType: preferred, passengerIds: [] };
        open.set(preferred, room);
        rooms.push(room);
      }
      room.passengerIds.push(g.passengerId);
    }
  }
  return rooms;
}

/** "4 TWN - 6 DBL" */
export function roomSummary(rooms: Room[]): string {
  const counts = new Map<RoomType, number>();
  for (const r of rooms) counts.set(r.roomType, (counts.get(r.roomType) ?? 0) + 1);
  return (["SGL", "TWN", "DBL", "TRP", "FAMILY"] as RoomType[])
    .filter((t) => counts.has(t))
    .map((t) => `${counts.get(t)} ${t}`)
    .join(" - ");
}

/** Rooms with more guests than beds. */
export function overfullRooms(rooms: Room[]): Room[] {
  return rooms.filter((r) => r.passengerIds.length > ROOM_CAPACITY[r.roomType]);
}
