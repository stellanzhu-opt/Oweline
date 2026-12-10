CREATE TABLE receivable_alert_scan_state (
  key text PRIMARY KEY,
  org_id uuid REFERENCES orgs(id) ON DELETE CASCADE,
  cursor uuid
);
