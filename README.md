# ChargeRecover — Phase 1 (Local Review Build)

Stripe-powered B2B dunning / receivables-recovery SaaS. This phase ships a fully working local app (P0 scope, hybrid mock/live data layer) for review and testing.

## Quickstart

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

- Login is prefilled: `demo@charget.app` (one-click demo sign-in).
- First boot auto-creates the schema (PGlite, `.pgdata/`) and seeds demo data (1 org, 10 customers, 40 invoices, 10 payment failures, default dunning rules).
- Reset data: delete `.pgdata/` and restart.

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Dev server (Turbopack) on :3000 |
| `pnpm build` | Production build |
| `pnpm test` | Vitest unit tests |
| `pnpm db:generate` | Regenerate Drizzle SQL after schema edits |
| `pnpm lint` | ESLint |

## P0 feature map

1. **Connect** — Settings (mock: one-click simulated OAuth; live: real Connect OAuth)
2. **Data sync** — `/api/webhooks/stripe/connect` + `/api/cron/reconcile` + "Sync now"
3. **Failure classification** — decline code → soft/expired/hard/invoice_unpaid (`lib/stripe/classify.ts`, tested)
4. **Rules** — `/dashboard/rules` (tone/recipients/approval per offset)
5. **Dunning engine** — `/api/cron/dunning`, pause conditions, approval queue `/dashboard/approvals`
6. **Dashboard** — Overview aging chart, recovery attribution, invoices table + CSV export
7. **Free health check** — public `/audit` → tokenized report page
8. **Billing** — `/dashboard/billing`, 3 plans (mock subscribe / live Stripe Checkout)

Emails: mock mode captures everything in `/dashboard/outbox`.

See `docs/env.md` for mock/live switching and `docs/references.md` for open-source patterns referenced.
