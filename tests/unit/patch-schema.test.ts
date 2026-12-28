import { describe, expect, it } from "vitest";
import {
  createAgentSchema,
  createGuideSchema,
  createTourSchema,
  patchSchemaOf,
} from "@/lib/record-schemas";

describe("patchSchemaOf", () => {
  it("does not fill in defaults for fields that were left out", () => {
    expect(patchSchemaOf(createAgentSchema).parse({ notes: "x" })).toEqual({ notes: "x" });
    expect(patchSchemaOf(createGuideSchema).parse({ phone: "0901234567" })).toEqual({
      phone: "0901234567",
    });
    expect(patchSchemaOf(createTourSchema).parse({ name: "Hạ Long" })).toEqual({ name: "Hạ Long" });
  });

  it("still validates the fields that were sent", () => {
    expect(patchSchemaOf(createAgentSchema).safeParse({ defaultCommissionRate: 90 }).success).toBe(false);
  });
});
