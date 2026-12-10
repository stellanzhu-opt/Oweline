export function caseWorkflowEnabled(orgId: string): boolean {
  const enabled = process.env.RECEIVABLES_CASE_WORKFLOW_ORGS?.split(",").map((id) => id.trim());
  return enabled?.includes("*") === true || enabled?.includes(orgId) === true;
}

export function caseWorkerEnabled(): boolean {
  return process.env.RECEIVABLES_CASE_WORKER_ENABLED === "1";
}
