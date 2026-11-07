import { describe, expect, it } from "vitest";
import { LEGAL_DOCS, LEGAL_KINDS } from "@/content/legal";

const allTexts: string[] = [];

for (const kind of LEGAL_KINDS) {
  for (const lang of ["en", "zh"] as const) {
    const doc = LEGAL_DOCS[kind][lang];
    allTexts.push(doc.title, doc.updated, doc.intro);
    for (const section of doc.sections) {
      allTexts.push(section.title, ...section.clauses);
    }
  }
}

const joined = allTexts.join("\n");

describe("legal documents", () => {
  it("registers all five documents", () => {
    expect(LEGAL_KINDS).toEqual(["terms", "privacy", "dpa", "aup", "refund"]);
  });

  for (const kind of LEGAL_KINDS) {
    const doc = LEGAL_DOCS[kind];

    it(`${kind}: en and zh have identical structure`, () => {
      expect(doc.zh.sections.length).toBe(doc.en.sections.length);
      expect(doc.zh.sections.length).toBeGreaterThan(0);
      doc.en.sections.forEach((section, i) => {
        const zh = doc.zh.sections[i];
        expect(zh.clauses.length).toBe(section.clauses.length);
        expect(zh.title.length).toBeGreaterThan(0);
        section.clauses.forEach((clause, j) => {
          expect(clause.trim().length).toBeGreaterThan(0);
          expect(zh.clauses[j].trim().length).toBeGreaterThan(0);
        });
      });
    });

    it(`${kind}: has title, updated date and intro in both languages`, () => {
      for (const d of [doc.en, doc.zh]) {
        expect(d.title.length).toBeGreaterThan(0);
        expect(d.updated).toContain("2026-11-07");
        expect(d.intro.length).toBeGreaterThan(20);
        expect(d.intro).toContain("support@oweline.com");
      }
    });

    it(`${kind}: states the operator identity in both languages`, () => {
      expect(doc.en.intro).toMatch(/YUANCHEN ZHU/);
      expect(doc.en.intro).toMatch(/Harbin, Heilongjiang, China/);
      expect(doc.zh.intro).toMatch(/朱元辰/);
      expect(doc.zh.intro).toMatch(/中国黑龙江省哈尔滨市/);
    });
  }

  it("contains no forbidden phrasing anywhere", () => {
    expect(joined).not.toMatch(/ChargeRecover/i);
    expect(joined).not.toMatch(/TBD|pending legal review/i);
    expect(joined).not.toMatch(/24\/7/);
    expect(joined).not.toMatch(/not yet designated/i);
    expect(joined).not.toMatch(/尚未设立/);
    expect(joined).not.toMatch(/signed SCC|已签署 SCC/i);
    expect(joined).not.toMatch(/solely responsible/i);
    expect(joined).not.toMatch(/责任自负/);
    expect(joined).not.toMatch(/read-only[^.]*(cannot|may not)[^.]*(export|download)/i);
    expect(joined).not.toMatch(/只读[^。]*(不得|无法)[^。]*(导出|下载)/);
  });

  it("terms define the document family and order of precedence", () => {
    const en = LEGAL_DOCS.terms.en.sections.map((s) => s.clauses.join(" ")).join(" ");
    const zh = LEGAL_DOCS.terms.zh.sections.map((s) => s.clauses.join(" ")).join(" ");
    for (const name of ["Acceptable Use Policy", "Privacy Policy", "Data Processing Agreement", "Refund and Cancellation Policy"]) {
      expect(en).toContain(name);
    }
    expect(en).toContain("order of precedence");
    expect(en).toContain("mandatory law");
    expect(en).toContain("Acceptance records are versioned");
    expect(zh).toContain("优先级");
    expect(zh).toContain("强制性法律");
    expect(zh).toContain("接受记录");
    expect(zh).toContain("按版本");
  });

  it("terms separate cancellation, termination and deletion", () => {
    const en = LEGAL_DOCS.terms.en.sections.map((s) => s.title + " " + s.clauses.join(" ")).join(" ");
    expect(en).toContain("Cancellation, termination and data deletion");
    expect(en).toContain("These outcomes are separate");
    expect(en).toContain("read-only");
    expect(en).toContain("irrevocable");
  });

  it("privacy policy separates controller and processor scopes", () => {
    const en = LEGAL_DOCS.privacy.en.sections.map((s) => s.clauses.join(" ")).join(" ");
    expect(en).toContain("you are the controller");
    expect(en).toContain("we act as the processor");
    // The published text states what actually happens instead of promising that the transfer instruments will be executed before the launch.
      expect(en).toContain("Standard Contractual Clauses");
      expect(en).not.toContain("will be confirmed and executed before public launch");
  });

  it("dpa keeps the dual-track breach notification and annexes", () => {
    const en = LEGAL_DOCS.dpa.en.sections.map((s) => s.title + " " + s.clauses.join(" ")).join(" ");
    expect(en).toContain("Annex A");
    expect(en).toContain("Annex B");
    expect(en).toContain("Annex C");
    expect(en).toContain("Annex D");
    expect(en).toContain("72 hours");
    expect(en).toContain("you are responsible for notifying supervisory authorities");
    expect(en).toContain("third-party beneficiaries");
  });

  it("refund keeps the one-time 30-day first-term rule and it matches terms", () => {
    const refundEn = LEGAL_DOCS.refund.en.sections.map((s) => s.clauses.join(" ")).join(" ");
    const termsEn = LEGAL_DOCS.terms.en.sections.map((s) => s.clauses.join(" ")).join(" ");
    expect(refundEn).toContain("first qualifying long-cycle transaction");
    expect(refundEn).toContain("first quarterly or annual payment");
    expect(refundEn).toContain("once per account");
    expect(refundEn).toContain("30 calendar days");
    expect(refundEn).toContain("3 business days");
    expect(refundEn).toContain("are not eligible for the 30-day first-term refund window");
    expect(termsEn).toContain("first quarterly or annual payment");
    expect(termsEn).toContain("not eligible for that refund window");

    const refundZh = LEGAL_DOCS.refund.zh.sections.map((s) => s.clauses.join(" ")).join(" ");
    expect(refundZh).toContain("首次符合资格的长周期交易");
    expect(refundZh).toContain("30 个日历日");
    expect(refundZh).toContain("3 个工作日");
  });

  it("aup forbids unlicensed regulated use and closes the enforcement loop", () => {
    const en = LEGAL_DOCS.aup.en.sections.map((s) => s.clauses.join(" ")).join(" ");
    expect(en).toContain("accounts payable");
    expect(en).toContain("does not constitute approval by us");
    expect(en).toContain("pause sending");
    expect(en).toContain("5 business days");
    expect(en).toContain("appeal");
  });
});
