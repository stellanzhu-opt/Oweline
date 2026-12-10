import { z } from "zod";
import { consumeRateLimit } from "@/lib/security/rate-limit";

const inputSchema = z.strictObject({
  tone: z.enum(["friendly", "formal", "concise"]),
  locale: z.enum(["en", "zh"]),
  action: z.enum(["pay_invoice", "view_invoice", "wait_retry", "authenticate", "update_payment_method", "manual_review"]),
});
const selectionSchema = z.strictObject({ variant: z.enum(["standard", "alternate"]) });
export type CopilotWordingInput = z.infer<typeof inputSchema>;
export type CopilotTone = CopilotWordingInput["tone"];
export type CopilotLocale = CopilotWordingInput["locale"];
export type CopilotVariant = z.infer<typeof selectionSchema>["variant"];

const catalogue = {
  en: {
    friendly: { standard: "Thank you for taking a moment to review this.", alternate: "Thank you for your help with this." },
    formal: { standard: "Thank you for your attention to this matter.", alternate: "We appreciate your review." },
    concise: { standard: "Thank you.", alternate: "Thank you for reviewing." },
  },
  zh: {
    friendly: { standard: "感谢您抽空查看。", alternate: "感谢您的协助。" },
    formal: { standard: "感谢您关注此事。", alternate: "感谢您查阅。" },
    concise: { standard: "谢谢。", alternate: "感谢查阅。" },
  },
} satisfies Record<CopilotLocale, Record<CopilotTone, Record<CopilotVariant, string>>>;

export function copilotPhrase(locale: CopilotLocale, tone: CopilotTone, variant: CopilotVariant) {
  return catalogue[locale][tone][variant];
}

export const COPILOT_PROMPT_VERSION = 1;
export const COPILOT_SCHEMA_VERSION = 1;

export interface RecoveryCopilotProvider {
  select(input: CopilotWordingInput): Promise<CopilotVariant>;
}

const responseSchema = z.object({
  status: z.literal("completed"),
  output: z.array(z.discriminatedUnion("type", [z.object({ type: z.literal("reasoning") }), z.object({
    type: z.literal("message"),
    role: z.literal("assistant").optional(),
    status: z.literal("completed").optional(),
    phase: z.literal("final_answer").nullish(),
    content: z.tuple([z.object({ type: z.literal("output_text"), text: z.string().max(128) })]),
  })])).min(1).max(16),
});

export function openAiCopilotProvider(key: string, model: string, request: typeof fetch = fetch): RecoveryCopilotProvider {
  return {
    async select(input) {
      const safeInput = inputSchema.parse(input);
      const response = await request("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(3500),
        cache: "no-store",
        body: JSON.stringify({
          model, store: false, max_output_tokens: 128,
          instructions: "Choose the catalogue variant for the requested wording. Return only the variant enum. Do not generate prose or facts.",
          input: JSON.stringify({ ...safeInput, variants: catalogue[safeInput.locale][safeInput.tone] }),
          text: { format: { type: "json_schema", name: "copilot_wording", strict: true, schema: {
            type: "object", properties: { variant: { type: "string", enum: ["standard", "alternate"] } },
            required: ["variant"], additionalProperties: false,
          } } },
        }),
      });
      if (!response.ok) throw new Error("copilot_http");
      const result = responseSchema.parse(await response.json());
      const messages = result.output.filter((item) => item.type === "message");
      if (messages.length !== 1) throw new Error("copilot_output_shape");
      return selectionSchema.parse(JSON.parse(messages[0].content[0].text)).variant;
    },
  };
}

export async function resolveCopilotWording(orgId: string, input: CopilotWordingInput, mode: "rules" | "optional" = "optional") {
  const parsed = inputSchema.safeParse(input);
  const { tone, locale } = parsed.success ? parsed.data : { tone: "formal", locale: "en" } as const;
  const render = (variant: CopilotVariant, source: "rule" | "model", model: string | null) => ({
    phrase: copilotPhrase(locale, tone, variant),
    variant, source, model, promptVersion: COPILOT_PROMPT_VERSION, schemaVersion: COPILOT_SCHEMA_VERSION,
  });
  const fallback = () => render("standard", "rule", null);
  const allowed = process.env.RECEIVABLES_COPILOT_MODEL_ORGS?.split(",").map((id) => id.trim());
  const key = process.env.RECEIVABLES_COPILOT_OPENAI_KEY?.trim();
  const model = process.env.RECEIVABLES_COPILOT_MODEL?.trim();
  if (!parsed.success || mode !== "optional" || process.env.RECEIVABLES_COPILOT_MODEL_ENABLED !== "1"
    || !allowed?.includes(orgId) || !key || !model || !/^[\w.-]{1,100}$/.test(model)) return fallback();
  try {
    const limit = await consumeRateLimit("receivables-copilot", orgId, { limit: 10, windowMs: 60_000 }, { failClosed: true });
    if (!limit.allowed) return fallback();
    const started = performance.now();
    try {
      const variant = await openAiCopilotProvider(key, model).select(parsed.data);
      console.info("[receivables-copilot]", { model, outcome: "ok", elapsedMs: Math.round(performance.now() - started) });
      return render(variant, "model", model);
    } catch {
      console.warn("[receivables-copilot]", { model, outcome: "provider_failure", elapsedMs: Math.round(performance.now() - started) });
      return fallback();
    }
  } catch {
    return fallback();
  }
}
