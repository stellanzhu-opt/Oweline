import { describe, expect, it } from "vitest";
import { databaseMode } from "@/db";

describe("databaseMode", () => {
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
