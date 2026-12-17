export const qk = {
  models: ["models"] as const,
  resume: ["resume"] as const,
  preferences: ["preferences"] as const,
  runs: ["runs"] as const,
  run: (id: string) => ["run", id] as const,
  leads: ["leads"] as const,
  lead: (id: string) => ["lead", id] as const,
  contacts: (filters: object) => ["contacts", filters] as const,
  campaigns: ["campaigns"] as const,
  campaign: (id: string) => ["campaign", id] as const,
  sent: ["sent"] as const,
  billing: ["billing"] as const,
  emailAccount: ["email-account"] as const,
  contactOutKey: ["contactout-key"] as const
};
