import { describe, it, expect } from "vitest";
import { docs } from "@/content/docs";
import { FIGURE_KINDS } from "@/content/docs/types";

const CLOSING_PHRASES = ["您可以", "建议您", "本产品致力于", "致力于为", "随时随地"];

function allText(): string {
  const parts: string[] = [];
  for (const lang of ["en", "zh"] as const) {
    for (const group of docs[lang]) {
      parts.push(group.title, group.description);
      for (const item of group.items) {
        parts.push(item.title, item.summary, item.intro);
        for (const section of item.sections) {
          parts.push(section.heading, ...(section.paragraphs ?? []));
          for (const step of section.steps ?? []) parts.push(step.title, step.detail);
        }
        for (const faq of item.faq ?? []) parts.push(faq.q, faq.a);
      }
    }
  }
  return parts.join("\n");
}

describe("docs content", () => {
  it("has 6 groups with the same ids in en and zh", () => {
    expect(docs.en.map((g) => g.id)).toEqual(["getting-started", "billing-data", "dunning-rules", "approvals-sending", "channels", "account-security"]);
    expect(docs.zh.map((g) => g.id)).toEqual(docs.en.map((g) => g.id));
  });

  it("has 22 articles with matching slugs and counts in both languages", () => {
    for (const enGroup of docs.en) {
      const zhGroup = docs.zh.find((g) => g.id === enGroup.id);
      expect(zhGroup, enGroup.id).toBeDefined();
      expect(zhGroup!.items.map((i) => i.slug)).toEqual(enGroup.items.map((i) => i.slug));
      for (let i = 0; i < enGroup.items.length; i++) {
        const enItem = enGroup.items[i];
        const zhItem = zhGroup!.items[i];
        expect(enItem.sections.length, enItem.slug).toBe(zhItem.sections.length);
        expect(enItem.sections.map((s) => (s.steps ?? []).length)).toEqual(zhItem.sections.map((s) => (s.steps ?? []).length));
        expect(enItem.faq?.length ?? 0).toBe(zhItem.faq?.length ?? 0);
        expect((enItem.prerequisites ?? []).length).toBe((zhItem.prerequisites ?? []).length);
      }
    }
    expect(docs.en.reduce((n, g) => n + g.items.length, 0)).toBe(22);
  });

  it("uses only registered figure kinds", () => {
    for (const group of docs.en) {
      for (const item of group.items) {
        if (item.figure) expect(FIGURE_KINDS, item.slug).toContain(item.figure);
      }
    }
  });

  it("avoids closing boilerplate phrases", () => {
    const text = allText();
    for (const phrase of CLOSING_PHRASES) {
      expect(text.includes(phrase), phrase).toBe(false);
    }
  });

  it("keeps every article under 700 words", () => {
    for (const group of docs.en) {
      for (const item of group.items) {
        const words = item.intro.split(/\s+/).length
          + item.sections.flatMap((s) => [...(s.paragraphs ?? []), ...(s.steps ?? []).flatMap((st) => [st.title, st.detail])]).join(" ").split(/\s+/).length;
        expect(words, item.slug).toBeLessThan(700);
      }
    }
  });
});