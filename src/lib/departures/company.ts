import type { CompanyProfile } from "@prisma/client";

export type Company = Omit<CompanyProfile, "id" | "updatedAt">;

export const EMPTY_COMPANY: Company = {
  legalName: "",
  address: "",
  phone: "",
  taxCode: "",
  licenseNo: "",
  representative: "",
  representativeTitle: "",
  city: "",
  agentContact: "",
  guideNotes: "",
  agentTerms: "",
};
