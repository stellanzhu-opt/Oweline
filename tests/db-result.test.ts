import { describe, expect, it } from "vitest";
import { rowsOf } from "@/lib/db-result";

describe("rowsOf", () => {
  it("returns postgres-js array results unchanged", () => {
    const rows = [{ id: 1 }, { id: 2 }];
    expect(rowsOf(rows)).toBe(rows);
  });

  it("unwraps the PGlite { rows } shape", () => {
    expect(rowsOf({ rows: [{ id: 1 }] })).toEqual([{ id: 1 }]);
  });

  it("returns an empty array for unexpected shapes", () => {
    expect(rowsOf(undefined)).toEqual([]);
    expect(rowsOf(null)).toEqual([]);
    expect(rowsOf({})).toEqual([]);
    expect(rowsOf({ rows: null })).toEqual([]);
  });
});