import { describe, expect, it } from "vitest";
import { COUNTRY_NAMES_ZH, countryNameZh } from "@/i18n/countries";

describe("Chinese country names", () => {
  it("maps common ISO codes to full Chinese names", () => {
    expect(countryNameZh("CN")).toBe("中国");
    expect(countryNameZh("US")).toBe("美国");
    expect(countryNameZh("GB")).toBe("英国");
    expect(countryNameZh("DE")).toBe("德国");
    expect(countryNameZh("JP")).toBe("日本");
  });

  it("falls back to the original code when unmapped", () => {
    expect(countryNameZh("ZZ")).toBe("ZZ");
  });

  it("handles null and preserves the mapping table", () => {
    expect(countryNameZh(null)).toBeNull();
    expect(countryNameZh(undefined)).toBeNull();
    expect(Object.keys(COUNTRY_NAMES_ZH).length).toBeGreaterThan(200);
  });
});
