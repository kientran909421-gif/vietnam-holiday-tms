import { z } from "zod";

const text = z.string().trim().max(5000).default("");
const price = z.coerce.number().min(0).default(0);

/** Part of a quotation that only goes on the sheet for the agent, not into the calculation. */
export const agentDetailsSchema = z.object({
  /** Per person in the currency of the quotation; 0 is not printed. */
  singleSupplement: price,
  childWithBed: price,
  childNoBed: price,
  flights: text,
  hotels: text,
  inclusions: text,
  exclusions: text,
  days: z
    .array(z.object({ title: text, program: text, meals: text }))
    .max(60)
    .default([]),
});

export type AgentDetails = z.output<typeof agentDetailsSchema>;

export const EMPTY_AGENT_DETAILS: AgentDetails = agentDetailsSchema.parse({});

/** Reads what was saved with a quotation version; older versions have none. */
export function readAgentDetails(saved: unknown): AgentDetails | null {
  const parsed = agentDetailsSchema.safeParse(saved);
  return saved && parsed.success ? parsed.data : null;
}
