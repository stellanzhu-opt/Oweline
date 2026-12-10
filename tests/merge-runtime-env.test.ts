import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = path.resolve("deploy/scripts/merge-runtime-env.mjs");
const temporaryDirectories: string[] = [];

function fixture(initial = "") {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "oweline-runtime-env-"));
  temporaryDirectories.push(directory);
  const envFile = path.join(directory, "web.env");
  const overlayFile = path.join(directory, "overlay.json");
  fs.writeFileSync(envFile, initial, { mode: 0o600 });
  return { directory, envFile, overlayFile };
}

function merge(overlayFile: string, envFile: string) {
  return execFileSync(process.execPath, [script, overlayFile, envFile], { encoding: "utf8" });
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("merge-runtime-env", () => {
  it("replaces duplicate keys, appends missing secrets, and preserves unrelated settings", () => {
    const { envFile, overlayFile } = fixture(
      "NODE_ENV=production\nAUTH_GOOGLE_ID=old\nAUTH_GOOGLE_ID=stale\nDATABASE_URL=postgres://example\n",
    );
    fs.writeFileSync(overlayFile, JSON.stringify({
      AUTH_GOOGLE_ID: "new-client.apps.googleusercontent.com",
      AUTH_GOOGLE_SECRET: "new-secret",
      CREEM_WEBHOOK_SECRET: "creem-secret",
      RESEND_WEBHOOK_SECRET: "resend-secret",
    }));

    const output = merge(overlayFile, envFile);
    const merged = fs.readFileSync(envFile, "utf8");
    expect(output).toContain("AUTH_GOOGLE_ID");
    expect(merged).toContain("NODE_ENV=production\n");
    expect(merged).toContain("DATABASE_URL=postgres://example\n");
    expect(merged.match(/^AUTH_GOOGLE_ID=/gm)).toHaveLength(1);
    expect(merged).toContain("AUTH_GOOGLE_ID=new-client.apps.googleusercontent.com\n");
    expect(merged).toContain("AUTH_GOOGLE_SECRET=new-secret\n");
    expect(merged).toContain("CREEM_WEBHOOK_SECRET=creem-secret\n");
    expect(merged).toContain("RESEND_WEBHOOK_SECRET=resend-secret\n");
    if (process.platform !== "win32") {
      expect(fs.statSync(envFile).mode & 0o777).toBe(0o600);
    }
  });

  it("rejects keys outside the production runtime allowlist", () => {
    const { envFile, overlayFile } = fixture("NODE_ENV=production\n");
    fs.writeFileSync(overlayFile, JSON.stringify({ DATABASE_URL: "postgres://replacement" }));

    expect(() => merge(overlayFile, envFile)).toThrow();
    expect(fs.readFileSync(envFile, "utf8")).toBe("NODE_ENV=production\n");
  });

  it("rejects multiline values before touching the environment file", () => {
    const { envFile, overlayFile } = fixture("NODE_ENV=production\n");
    fs.writeFileSync(overlayFile, JSON.stringify({ AUTH_GOOGLE_SECRET: "one\ntwo" }));

    expect(() => merge(overlayFile, envFile)).toThrow();
    expect(fs.readFileSync(envFile, "utf8")).toBe("NODE_ENV=production\n");
  });
});
