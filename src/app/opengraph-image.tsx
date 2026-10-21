import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "ChargeRecover — Recover failed payments without chasing customers";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "linear-gradient(135deg,#fdf9f3,#f5ecdf 48%,#f9e2d6)", padding: 72, color: "#1f2937", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ width: 64, height: 64, borderRadius: 20, background: "linear-gradient(135deg,#ea580c,#c2410c)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, fontWeight: 700 }}>C</div>
          <div style={{ fontSize: 36, fontWeight: 700 }}>ChargeRecover</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 72, fontWeight: 700, lineHeight: 1.05, letterSpacing: "-3px", color: "#111827" }}>Recover failed payments without chasing customers.</div>
          <div style={{ fontSize: 30, color: "#57534e", maxWidth: 900 }}>Classify declines · Approval-first cadence · Attribution you can defend</div>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          {["Read-only Stripe", "Email + Telegram", "Human approval"].map((label) => (
            <div key={label} style={{ padding: "12px 24px", border: "1px solid rgba(120,113,108,.25)", borderRadius: 999, background: "white", fontSize: 20, color: "#44403c" }}>{label}</div>
          ))}
        </div>
      </div>
    ),
    size
  );
}
