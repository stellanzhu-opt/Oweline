export function externalPaymentEnabled(orgId: string) {
  const organizations = process.env.RECEIVABLES_EXTERNAL_PAYMENT_ORGS?.split(",").map((id) => id.trim()) ?? [];
  return organizations.includes("*") || organizations.includes(orgId);
}
