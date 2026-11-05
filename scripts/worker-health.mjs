import { readFileSync } from "node:fs";

const file = process.env.WORKER_HEARTBEAT_FILE || "/var/lib/oweline/worker-heartbeat";
const maxAgeMs = Number(process.env.WORKER_HEARTBEAT_MAX_AGE_MS || 5 * 60_000);

try {
  const value = new Date(readFileSync(file, "utf8").trim());
  const ageMs = Date.now() - value.getTime();
  if (!Number.isFinite(value.getTime()) || ageMs > maxAgeMs) {
    console.error(JSON.stringify({ status: "stale", file, ageMs, maxAgeMs }));
    process.exit(1);
  }
  console.log(JSON.stringify({ status: "ok", file, heartbeatAt: value.toISOString(), ageMs }));
} catch (error) {
  console.error(JSON.stringify({ status: "missing", file, message: String(error) }));
  process.exit(1);
}
