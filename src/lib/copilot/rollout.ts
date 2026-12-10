export function copilotDraftsEnabled(orgId: string) {
  const allowed = process.env.RECEIVABLES_COPILOT_ORGS?.split(",").map((id) => id.trim()) ?? [];
  return allowed.includes("*") || allowed.includes(orgId);
}
