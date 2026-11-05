/**
 * Slack incoming-webhook guard.
 *
 * We only accept Slack's own webhook host. That removes the SSRF surface
 * entirely: no user-supplied host is ever fetched.
 */
export function isAllowedSlackWebhook(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:"
      && parsed.hostname === "hooks.slack.com"
      && parsed.pathname.startsWith("/services/")
      && parsed.username === ""
      && parsed.password === "";
  } catch {
    return false;
  }
}
