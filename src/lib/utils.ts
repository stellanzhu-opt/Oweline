import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

const stripeZeroDecimalCurrencies = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
const stripeThreeDecimalCurrencies = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

// Stripe payment amounts have their own unit conventions for currencies such as ISK and HUF.
export function stripeAmountDecimals(currency: string): number {
  const code = currency.toUpperCase();
  if (stripeZeroDecimalCurrencies.has(code)) return 0;
  if (stripeThreeDecimalCurrencies.has(code)) return 3;
  return 2;
}

export function stripeAmountDecimal(minorUnits: number, currency: string): string {
  const digits = stripeAmountDecimals(currency);
  return (minorUnits / 10 ** digits).toFixed(digits);
}

export function formatMoney(minorUnits: number, currency = "usd"): string {
  const digits = stripeAmountDecimals(currency);
  const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: digits });
  return formatter.format(minorUnits / 10 ** digits);
}

export function daysBetween(a: Date, b: Date): number {
  return Math.floor((a.getTime() - b.getTime()) / 86_400_000);
}
