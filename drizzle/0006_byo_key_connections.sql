-- BYO-Key connections: per-connection webhook signing secret for customer-owned
-- Stripe accounts. The restricted key itself reuses access_token_encrypted.
alter table "stripe_connections" add column "webhook_secret_encrypted" text;
