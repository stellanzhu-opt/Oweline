import { cookies } from "next/headers";
import { dict, type DictKey } from "./dict";

export type Lang = "en" | "zh";
export const LANGS: readonly Lang[] = ["en", "zh"];
export const LANG_COOKIE = "lang";

/** Server-side: read the language preference cookie (defaults to English). */
export async function getLang(): Promise<Lang> {
  const store = await cookies();
  return store.get(LANG_COOKIE)?.value === "zh" ? "zh" : "en";
}

/** Create a translator bound to a language, with {param} interpolation. */
export function createT(lang: Lang) {
  return function t(key: DictKey, params?: Record<string, string | number>): string {
    let s: string = dict[lang][key] ?? dict.en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        s = s.replaceAll(`{${k}}`, String(v));
      }
    }
    return s;
  };
}

export type { DictKey };
