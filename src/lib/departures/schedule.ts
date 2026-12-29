import { z } from "zod";

export const scheduleDaySchema = z.object({
  title: z.string().trim().max(300).default(""),
  program: z.string().trim().max(5000).default(""),
  /** Printed on the documents for the guests and the agent. */
  titleZh: z.string().trim().max(300).default(""),
  programZh: z.string().trim().max(5000).default(""),
});

export type ScheduleDay = z.output<typeof scheduleDaySchema>;

const EMPTY_DAY: ScheduleDay = { title: "", program: "", titleZh: "", programZh: "" };

/** One entry per day of the tour: what was saved, else the itinerary of the tour product. */
export function buildSchedule(
  dayCount: number,
  saved: unknown,
  itinerary: Array<{ dayNumber: number; title: string; description: string | null }>
): ScheduleDay[] {
  const parsed = z.array(scheduleDaySchema).safeParse(saved);
  const days = parsed.success ? parsed.data : null;
  return Array.from({ length: dayCount }, (_, i) => {
    if (days) return days[i] ?? EMPTY_DAY;
    const day = itinerary.find((d) => d.dayNumber === i + 1);
    return day ? { ...EMPTY_DAY, title: day.title, program: day.description ?? "" } : EMPTY_DAY;
  });
}
