import { cookies } from "next/headers";
import { dict, type DictKey } from "./dict";
import { LANG_COOKIE, normalizeLang } from "./config";
import type { Lang } from "./types";

export type { Lang } from "./types";
export const LANGS: readonly Lang[] = ["en", "zh"];

/** Server-side: read the language preference cookie (defaults to English). */
export async function getLang(): Promise<Lang> {
  const store = await cookies();
  return normalizeLang(store.get(LANG_COOKIE)?.value);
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
