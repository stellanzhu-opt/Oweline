export function workbenchEnabled(orgId: string): boolean {
  const rollout = process.env.RECEIVABLES_WORKBENCH_ORGS?.split(",").map((value) => value.trim());
  return rollout?.includes("*") === true || rollout?.includes(orgId) === true;
}
