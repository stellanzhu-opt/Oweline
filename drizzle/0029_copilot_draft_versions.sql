CREATE TABLE copilot_draft_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES dunning_events(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  locale text NOT NULL,
  tone text NOT NULL,
  variant text NOT NULL,
  source text NOT NULL,
  model text,
  prompt_version integer NOT NULL,
  schema_version integer NOT NULL,
  template_version integer NOT NULL,
  facts_fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX copilot_drafts_event_created_idx ON copilot_draft_versions(event_id, created_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX copilot_drafts_facts_uq ON copilot_draft_versions(event_id, facts_fingerprint, locale, tone, variant, source, coalesce(model, ''), prompt_version, schema_version);
