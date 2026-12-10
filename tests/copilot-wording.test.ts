import { afterEach, expect, it, vi } from "vitest";
import { openAiCopilotProvider, resolveCopilotWording, type CopilotWordingInput } from "@/lib/copilot/wording";

const consumeRateLimit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/security/rate-limit", () => ({ consumeRateLimit }));

const input = { action: "authenticate", tone: "formal", locale: "en" } as const;
const response = (output: object) => Response.json({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("sends only enumerated context and returns a catalogue ID", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(response({ variant: "alternate" }));
  const provider = openAiCopilotProvider("test-key", "test-model", request);
  await expect(provider.select(input)).resolves.toBe("alternate");
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
  expect(body.store).toBe(false);
  expect(body).not.toHaveProperty("tools");
  expect(Object.keys(JSON.parse(body.input)).sort()).toEqual(["action", "locale", "tone", "variants"]);
  expect(request.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  await expect(provider.select({ ...input, email: "customer@example.com" } as CopilotWordingInput)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});

it("rejects non-catalogue data and extra output fields", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response({ variant: "invented", subject: "Pay a penalty" }))
    .mockResolvedValueOnce(response({ variant: "standard", extra: "invented deadline" }));
  const provider = openAiCopilotProvider("test-key", "test-model", request);
  await expect(provider.select(input)).rejects.toThrow();
  await expect(provider.select(input)).rejects.toThrow();
});

it("extracts the final selection from reasoning-model output and rejects tool items", async () => {
  const message = { type: "message", role: "assistant", status: "completed", phase: "final_answer",
    content: [{ type: "output_text", text: '{"variant":"alternate"}' }] };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ status: "completed", output: [{ type: "reasoning", summary: [] }, message] }))
    .mockResolvedValueOnce(Response.json({ status: "completed", output: [{ type: "function_call" }, message] }))
    .mockResolvedValueOnce(Response.json({ status: "completed", output: [message, message] }));
  const provider = openAiCopilotProvider("test-key", "test-model", request);
  await expect(provider.select(input)).resolves.toBe("alternate");
  await expect(provider.select(input)).rejects.toThrow();
  await expect(provider.select(input)).rejects.toThrow();
});

it("honors the organization rollout, limiter, rule mode and provider timeout", async () => {
  vi.stubEnv("RECEIVABLES_COPILOT_MODEL_ENABLED", "1");
  vi.stubEnv("RECEIVABLES_COPILOT_MODEL_ORGS", "org-allowed");
  vi.stubEnv("RECEIVABLES_COPILOT_OPENAI_KEY", "test-key");
  vi.stubEnv("RECEIVABLES_COPILOT_MODEL", "test-model");
  const request = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("test timeout", "TimeoutError"));
  vi.stubGlobal("fetch", request);
  await expect(resolveCopilotWording("org-other", input)).resolves.toMatchObject({ source: "rule" });
  await expect(resolveCopilotWording("org-allowed", input, "rules")).resolves.toMatchObject({ source: "rule" });
  consumeRateLimit.mockResolvedValueOnce({ allowed: false });
  await expect(resolveCopilotWording("org-allowed", input)).resolves.toMatchObject({ source: "rule" });
  expect(request).not.toHaveBeenCalled();
  consumeRateLimit.mockResolvedValue({ allowed: true });
  await expect(resolveCopilotWording("org-allowed", input)).resolves.toMatchObject({ source: "rule" });
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(response({ variant: "alternate" }));
  await expect(resolveCopilotWording("org-allowed", input)).resolves.toMatchObject({
    source: "model", phrase: "We appreciate your review.", variant: "alternate", model: "test-model",
  });
});
