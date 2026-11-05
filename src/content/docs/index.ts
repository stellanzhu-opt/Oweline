import type { Lang } from "@/i18n";
import type { DocGroup } from "./types";
import { gettingStarted } from "./getting-started";
import { billingData } from "./billing-data";
import { dunningRules } from "./dunning-rules";
import { approvalsSending } from "./approvals-sending";
import { channels } from "./channels";
import { accountSecurity } from "./account-security";

export const docs: Record<Lang, DocGroup[]> = {
  en: [gettingStarted.en, billingData.en, dunningRules.en, approvalsSending.en, channels.en, accountSecurity.en],
  zh: [gettingStarted.zh, billingData.zh, dunningRules.zh, approvalsSending.zh, channels.zh, accountSecurity.zh],
};