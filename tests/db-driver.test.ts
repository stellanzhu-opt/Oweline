import { describe, expect, it } from "vitest";
import { databaseMode, embeddedDataDirectory } from "@/db";

describe("databaseMode", () => {
  it("isolates an explicitly configured local test database", () => {
    expect(embeddedDataDirectory({ NODE_ENV: "test", PGLITE_DATA_DIR: "test-store" })).toMatch(/test-store$/);
    expect(() => embeddedDataDirectory({ NODE_ENV: "production", PGLITE_DATA_DIR: "test-store" })).toThrow();
  });
  it("defaults to the embedded pglite store without DATABASE_URL", () => {
    expect(databaseMode({})).toBe("pglite");
  });

  it("selects the postgres driver when DATABASE_URL is configured", () => {
    expect(databaseMode({ DATABASE_URL: "postgres://u:p@localhost:5432/db" })).toBe("postgres");
  });

  it("treats empty DATABASE_URL as unset", () => {
    expect(databaseMode({ DATABASE_URL: "  " })).toBe("pglite");
  });
});
