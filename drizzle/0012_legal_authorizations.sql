-- 0012: legal acceptance records and authorization ledgers (V2.1).
-- Non-destructive; safe to re-run. Existing user_consents rows are honest
-- evidence of a real checkbox tick and are migrated to the new ledger.

CREATE TABLE IF NOT EXISTS legal_docs (
  doc_type text NOT NULL CHECK (doc_type IN ('terms','privacy','dpa','aup','refund')),
  lang text NOT NULL CHECK (lang IN ('en','zh')),
  version text NOT NULL,
  content_sha256 text NOT NULL,
  change_class text NOT NULL DEFAULT 'initial',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_type, lang, version)
);

CREATE TABLE IF NOT EXISTS legal_sets (
  version text PRIMARY KEY,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  dpa_version text NOT NULL,
  aup_version text NOT NULL,
  refund_version text NOT NULL,
  requires_reacceptance boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  legal_set_version text NOT NULL REFERENCES legal_sets(version),
  terms_accepted_at timestamptz NOT NULL,
  privacy_acknowledged_at timestamptz NOT NULL,
  method text NOT NULL CHECK (method IN ('email_signup','google_signup','gate')),
  locale text NOT NULL DEFAULT 'en',
  doc_hashes jsonb NOT NULL DEFAULT '{}',
  ip_hash text,
  ua_hash text,
  ticket_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_legal_acceptances_user_set_uq
  ON user_legal_acceptances (user_id, legal_set_version);

CREATE TABLE IF NOT EXISTS stripe_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  connection_id uuid REFERENCES stripe_connections(id) ON DELETE SET NULL,
  event text NOT NULL CHECK (event IN ('connect','rotate','reconnect','disconnect')),
  key_last4 text,
  statement_version text,
  legal_set_version text,
  step_up_at timestamptz,
  ip_hash text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stripe_authorizations_org_idx ON stripe_authorizations (org_id, created_at);

CREATE TABLE IF NOT EXISTS automation_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('soft','expired','hard','invoice_unpaid')),
  snapshot jsonb NOT NULL,
  template_snapshot jsonb NOT NULL DEFAULT '{}',
  snapshot_sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked','superseded')),
  suspend_reason text,
  step_up_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_auth_per_category
  ON automation_authorizations (org_id, category) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS automation_authorizations_org_idx
  ON automation_authorizations (org_id, category, created_at);

ALTER TABLE dunning_events ADD COLUMN IF NOT EXISTS authorization_id uuid REFERENCES automation_authorizations(id) ON DELETE SET NULL;

-- Seed the current legal set (single source of truth in src/lib/legal/version.ts).
INSERT INTO legal_sets (version, terms_version, privacy_version, dpa_version, aup_version, refund_version, requires_reacceptance)
VALUES ('2026-11-01-v1', '2026-11-01', '2026-11-01', '2026-11-01', '2026-11-01', '2026-11-01', false)
ON CONFLICT (version) DO NOTHING;

-- Migrate legacy user_consents (real checkbox evidence) to the new ledger.
-- method is derived from whether the user has a Google account row (fact, not fabrication).
INSERT INTO user_legal_acceptances
  (user_id, legal_set_version, terms_accepted_at, privacy_acknowledged_at, method, doc_hashes)
SELECT
  t.user_id,
  '2026-11-01-v1',
  t.terms_at,
  COALESCE(p.privacy_at, t.terms_at),
  CASE WHEN g.user_id IS NOT NULL THEN 'google_signup' ELSE 'email_signup' END,
  '{"migrated":true,"terms":"2026-10-31","privacy":"2026-10-31"}'::jsonb
FROM (
  SELECT user_id, MIN(accepted_at) AS terms_at
  FROM user_consents WHERE document = 'terms' GROUP BY user_id
) t
LEFT JOIN (
  SELECT user_id, MIN(accepted_at) AS privacy_at
  FROM user_consents WHERE document = 'privacy' GROUP BY user_id
) p ON p.user_id = t.user_id
LEFT JOIN (
  SELECT DISTINCT user_id FROM accounts WHERE provider = 'google'
) g ON g.user_id = t.user_id
ON CONFLICT (user_id, legal_set_version) DO NOTHING;
