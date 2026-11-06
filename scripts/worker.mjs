import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { earliestTaskRun, WORKER_TASKS } from "./worker-schedule.mjs";

const baseUrl = (process.env.WORKER_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const cronSecret = process.env.CRON_SECRET?.trim() || "";
const heartbeatFile = process.env.WORKER_HEARTBEAT_FILE || "/var/lib/oweline/worker-heartbeat";
let stopping = false;
// The scheduled wait is aborted on shutdown. Leaving the timer alive would
// keep the event loop busy and delay systemd until the timer fires, which is
// what previously ended in a SIGKILL after the stop timeout.
const stopController = new AbortController();
function requestStop() {
  if (stopping) return;
  stopping = true;
  stopController.abort();
}

function log(record) {
  process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`);
}

function recordHeartbeat() {
  try {
    mkdirSync(dirname(heartbeatFile), { recursive: true });
    writeFileSync(heartbeatFile, new Date().toISOString(), { encoding: "utf8", mode: 0o600 });
  } catch (error) {
    log({ level: "error", event: "heartbeat_write_failed", message: String(error) });
  }
}

async function callTask(task) {
  const started = Date.now();
  try {
    const response = await fetch(`${baseUrl}${task.path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${cronSecret}` },
      signal: AbortSignal.timeout(15 * 60_000),
    });
    const body = (await response.text()).slice(0, 2_000);
    log({
      level: response.ok ? "info" : "error",
      event: "task_completed",
      task: task.name,
      status: response.status,
      durationMs: Date.now() - started,
      body,
    });
    if (!response.ok) throw new Error(`cron task returned HTTP ${response.status}`);
  } catch (error) {
    log({
      level: "error",
      event: "task_failed",
      task: task.name,
      durationMs: Date.now() - started,
      message: String(error),
    });
  } finally {
    recordHeartbeat();
  }
}

async function runOnce() {
  for (const task of WORKER_TASKS) await callTask(task);
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("Usage: node scripts/worker.mjs [--once]");
    console.log("Required: CRON_SECRET. Optional: WORKER_BASE_URL, WORKER_HEARTBEAT_FILE.");
    return;
  }
  if (!cronSecret) {
    console.error("[worker] CRON_SECRET is required");
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--once")) {
    await runOnce();
    return;
  }

  process.on("SIGTERM", requestStop);
  process.on("SIGINT", requestStop);
  recordHeartbeat();

  while (!stopping) {
    const next = earliestTaskRun(new Date());
    log({ level: "info", event: "next_task", task: next.task.name, at: next.at.toISOString() });
    while (!stopping && Date.now() < next.at.getTime()) {
      const remaining = next.at.getTime() - Date.now();
      try {
        await sleep(Math.min(60_000, Math.max(250, remaining)), undefined, {
          signal: stopController.signal,
        });
      } catch (error) {
        // An abort is the expected shutdown path; anything else is a real
        // failure and must surface in the journal.
        if (!stopping) throw error;
      }
      // The health timer allows five minutes of staleness, but scheduled tasks
      // are hourly. Refresh the heartbeat on every wait slice so an idle worker
      // is not reported as stale between runs.
      recordHeartbeat();
    }
    if (stopping) break;
    await callTask(next.task);
  }
  log({ level: "info", event: "worker_stopped" });
}

main().catch((error) => {
  console.error("[worker] fatal", error);
  process.exitCode = 1;
});
