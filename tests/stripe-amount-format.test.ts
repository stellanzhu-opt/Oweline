import { expect, it } from "vitest";
import { formatMoney, stripeAmountDecimal } from "@/lib/utils";

it.each([
  [1099, "usd", "10.99"],
  [500, "jpy", "500"],
  [1450, "kwd", "1.450"],
  [500, "isk", "5.00"],
  [500, "ugx", "5.00"],
  [1045, "huf", "10.45"],
] as const)("exports %i %s API units as %s", (amount, currency, expected) => {
  expect(stripeAmountDecimal(amount, currency)).toBe(expected);
});

it("shows a Stripe amount using the payment unit rather than the display unit", () => {
  expect(formatMoney(500, "isk")).toMatch(/\b5(?:\s|$)|\s5\b/);
});
