"use client";

import { useEffect, useRef, useState } from "react";

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme: "auto";
      size: "flexible";
      appearance: "interaction-only";
      "response-field": false;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ): string;
  reset(widgetId?: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Explicit rendering gives this form control over Turnstile's lifecycle.
 * Tokens are single-use, so the submit button is locked after submission and
 * only unlocks after Cloudflare issues a fresh token.
 */
export function TurnstileWidgetClient({ siteKey, action }: { siteKey: string; action: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const tokenRef = useRef("");
  const resetTimerRef = useRef<number | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const form = container?.closest("form");
    if (!container || !form) return;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!button) return;

    let disposed = false;
    let pollTimer: number | null = null;

    const setSubmitEnabled = (enabled: boolean) => {
      button.disabled = !enabled;
      button.setAttribute("aria-disabled", enabled ? "false" : "true");
    };
    const clearResetTimer = () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
    const resetWidget = () => {
      clearResetTimer();
      tokenRef.current = "";
      setToken("");
      setError(null);
      setSubmitEnabled(false);
      if (widgetIdRef.current) window.turnstile?.reset(widgetIdRef.current);
    };
    const renderWidget = () => {
      const api = window.turnstile;
      if (!api || disposed || widgetIdRef.current) return Boolean(api);
      try {
        widgetIdRef.current = api.render(container, {
          sitekey: siteKey,
          action,
          theme: "auto",
          size: "flexible",
          appearance: "interaction-only",
          "response-field": false,
          callback: (nextToken) => {
            tokenRef.current = nextToken;
            setToken(nextToken);
            setError(null);
            setSubmitEnabled(true);
          },
          "error-callback": () => {
            tokenRef.current = "";
            setToken("");
            setError("Turnstile verification failed. Please retry.");
            setSubmitEnabled(false);
          },
          "expired-callback": () => {
            tokenRef.current = "";
            setToken("");
            setError("Verification expired. Please complete it again.");
            setSubmitEnabled(false);
          },
          "timeout-callback": () => {
            tokenRef.current = "";
            setToken("");
            setError("Verification timed out. Please retry.");
            setSubmitEnabled(false);
          },
        });
        return true;
      } catch {
        setError("Verification could not start. Please refresh the page.");
        setSubmitEnabled(false);
        return false;
      }
    };
    const onSubmit = (event: Event) => {
      if (!tokenRef.current) {
        event.preventDefault();
        setError("Complete the verification before continuing.");
        setSubmitEnabled(false);
        return;
      }
      // Prevent double-clicks while the single-use token is being validated.
      setSubmitEnabled(false);
      clearResetTimer();
      resetTimerRef.current = window.setTimeout(resetWidget, 1_000);
    };

    setSubmitEnabled(false);
    form.addEventListener("submit", onSubmit);
    if (!renderWidget()) pollTimer = window.setInterval(() => {
      if (renderWidget() && pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 100);

    return () => {
      disposed = true;
      clearResetTimer();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      form.removeEventListener("submit", onSubmit);
      if (widgetIdRef.current) window.turnstile?.remove(widgetIdRef.current);
      widgetIdRef.current = null;
    };
  }, [action, siteKey]);

  return (
    <div>
      <input type="hidden" name="cf-turnstile-response" value={token} readOnly />
      <div ref={containerRef} />
      {error ? <p role="alert" className="text-xs text-warning">{error}</p> : null}
    </div>
  );
}
