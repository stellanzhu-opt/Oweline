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

  it("keeps carriage returns inside a quoted cell", () => {
    expect(toCsv(["name"], [["line1\r=1+1"]])).toBe('name\n"line1\r=1+1"');
  });

  it("neutralizes formulas after leading whitespace and control characters", () => {
    expect(toCsv(["name"], [["\t=1+1"]])).toBe("name\n'\t=1+1");
    expect(toCsv(["name"], [["  +1"]])).toBe("name\n'  +1");
  });

  it("renders null/undefined as empty", () => {
    expect(toCsv(["a", "b"], [[null, undefined]])).toBe("a,b\n,");
  });

  it("neutralizes spreadsheet formula injection in text cells", () => {
    expect(toCsv(["name"], [["=1+1"]])).toBe("name\n'=1+1");
    expect(toCsv(["name"], [["+SUM(A1:A2)"]])).toBe("name\n'+SUM(A1:A2)");
    expect(toCsv(["name"], [["-2+3"]])).toBe("name\n'-2+3");
    expect(toCsv(["name"], [["@cmd"]])).toBe("name\n'@cmd");
  });

  it("leaves numbers and safe strings untouched", () => {
    expect(toCsv(["a", "b"], [[-5, "Acme"]])).toBe("a,b\n-5,Acme");
  });
});
