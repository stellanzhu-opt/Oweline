import { describe, it, expect } from "vitest";
import { toCsv } from "@/lib/csv";

describe("toCsv", () => {
  it("joins headers and rows", () => {
    expect(toCsv(["a", "b"], [[1, 2], [3, 4]])).toBe("a,b\n1,2\n3,4");
  });

  it("escapes values containing commas", () => {
    expect(toCsv(["name"], [["Acme, Inc."]])).toBe('name\n"Acme, Inc."');
  });

  it("escapes embedded quotes by doubling", () => {
    expect(toCsv(["v"], [['say "hi"']])).toBe('v\n"say ""hi"""');
  });

  it("escapes embedded newlines", () => {
    expect(toCsv(["v"], [["line1\nline2"]])).toBe('v\n"line1\nline2"');
  });

  it("renders null/undefined as empty", () => {
    expect(toCsv(["a", "b"], [[null, undefined]])).toBe("a,b\n,");
  });
});
