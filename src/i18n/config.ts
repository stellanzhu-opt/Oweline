import type { Lang } from "./types";

/**
 * Project-scoped cookie name. A generic `lang` cookie is shared by every app
 * on localhost (ports are not part of cookie scope), which made language
 * choices leak between local projects and review ports.
 */
export const LANG_COOKIE = "cr_lang";

export function normalizeLang(value: string | undefined): Lang {
  return value === "zh" ? "zh" : "en";
}
