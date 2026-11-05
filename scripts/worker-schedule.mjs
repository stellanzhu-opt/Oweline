export const WORKER_TASKS = Object.freeze([
  { name: "dunning", path: "/api/cron/dunning", hour: null, minute: 0 },
  { name: "reconcile", path: "/api/cron/reconcile", hour: 3, minute: 0 },
  { name: "audit-cleanup", path: "/api/cron/audit-cleanup", hour: 3, minute: 30 },
  { name: "retention-cleanup", path: "/api/cron/retention-cleanup", hour: 4, minute: 0 },
]);

/** Next UTC occurrence strictly after `now`. */
export function nextTaskRun(now, task) {
  const candidate = new Date(now.getTime());
  candidate.setUTCSeconds(0, 0);
  candidate.setUTCMinutes(task.minute);
  if (task.hour !== null) candidate.setUTCHours(task.hour);
  if (candidate.getTime() <= now.getTime()) {
    if (task.hour === null) {
      candidate.setUTCHours(candidate.getUTCHours() + 1);
    } else {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
  }
  return candidate;
}

export function earliestTaskRun(now, tasks = WORKER_TASKS) {
  return tasks
    .map((task) => ({ task, at: nextTaskRun(now, task) }))
    .sort((left, right) => left.at.getTime() - right.at.getTime())[0];
}
