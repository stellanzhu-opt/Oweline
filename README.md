<div align="center">

<img src="public/logo.png" width="72" alt="Oweline logo" />

# Oweline · 欧维灵

**Recover failed payments before they become bad debt.**

[![CI](https://github.com/stellanzhu137-sys/Oweline/actions/workflows/ci.yml/badge.svg)](https://github.com/stellanzhu137-sys/Oweline/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-15-000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![License](https://img.shields.io/badge/license-Proprietary-lightgrey)

</div>

---

> **中文摘要**
>
> Oweline（欧维灵）是一个面向 SaaS 与 B2B 财务团队的应收账款跟进工具。它以**只读**方式连接 Stripe，把每一笔失败付款讲清楚——为什么失败、该在什么时候追、该说什么——并在**人工审批之后**才发出提醒。目标是让追款这件事既省心，又不失分寸。

## What Oweline does

A failed payment is rarely a single event. It is a soft decline, an expired card, a hard
decline, or an invoice that simply nobody followed up on — and each one needs a different
response, at a different time, in a different tone.

Most teams handle this in a spreadsheet. The follow-up is late, the tone is wrong, and nobody
can say afterwards which dollars came back because of Stripe's own retry engine and which
came back because a human sent the right email.

Oweline closes that gap:

- connects to the customer's own Stripe account with **read-only** access;
- classifies every failure and keeps the invoice, customer and amount in one place;
- drafts the follow-up that matches the failure category and the aging bucket;
- **requires human approval** before anything sensitive is sent;
- attributes recovered money to either Stripe's retries or the team's follow-up.

<img src="docs/assets/home.png" alt="Oweline marketing site" width="100%" />

## How it works

```mermaid
flowchart LR
  A["Connect Stripe<br/>read-only"] --> B["Classify the failure<br/>soft · expired · hard · unpaid"]
  B --> C["Draft the right follow-up"]
  C --> D{"Human approval"}
  D -- approved --> E["Send and track"]
  D -- rejected --> C
  E --> F["Attribute the recovery<br/>Stripe retry vs. your follow-up"]
```

Nothing leaves the workspace without a person approving it. The approval gate is enforced in
the server actions, not just hidden in the UI.

## Features

**Recovery workspace**

- Invoice and failed-payment sync from the customer's Stripe account.
- Decline classification: soft decline, expired card, hard decline, unpaid invoice.
- Aging view with 0–30 / 31–60 / 61+ buckets.
- Per-category reminder rules with tone, recipients and offsets.
- Approval queue, email outbox and delivery history.
- CSV export and a shareable recovery report.

**Billing and plans**

- Starter and Growth, each billed monthly, quarterly or annually.
- Every price, cycle and entitlement resolves from a single catalog module.
- **Creem is the merchant of record** for Oweline's own subscriptions.

**Security and compliance**

- Stripe access is read-only: no charges, refunds, invoice edits or payment retries.
- Field-level encryption for stored provider credentials.
- Webhook signature verification for every inbound provider event.
- Documented retention windows and a per-version legal acceptance record.
- Cloudflare Turnstile on authentication surfaces.

**Public tools**

- A free receivables health check that runs on demo data without an account.
- Product docs, playbooks and a changelog.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 (App Router) with React 19 |
| Language | TypeScript 5.9 |
| Styling | Tailwind CSS 4 |
| Data | Drizzle ORM + PostgreSQL 16, PGlite for local development |
| Auth | NextAuth v5 (credentials, email codes, Google) |
| Email | Resend (authentication and product mail) |
| Payments | Creem as merchant of record; Stripe read-only for customer data |
| Edge | Cloudflare DNS, CDN, WAF and Turnstile |
| Hosting | Alibaba Cloud ECS with systemd-managed web and worker, OSS for encrypted backups |

## Getting started

**Prerequisites**

- Node.js 22
- pnpm 11.25 (`corepack enable` is enough)

**Run it locally**

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000. In development the app uses an embedded PGlite database at
`.pgdata/`, creates the schema on first boot, and seeds a demo workspace so the dashboard is
not empty.

The login page exposes a one-click demo sign-in **in development only**. Demo credentials and
seed data never exist in a production database.

To start over with a fresh local dataset, stop the dev server and remove `.pgdata/`. That
deletes the local demo data only — never do this against a production database.

**Production builds**

```bash
pnpm build
pnpm start
```

Production requires a real PostgreSQL connection. The app refuses to fall back to the embedded
database when `NODE_ENV=production`.

## Environment variables

Local development works with an almost empty `.env`. Production fails fast at boot when a
required value is missing — see `src/lib/env.ts` and `docs/env.md`.

Core variables:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `AUTH_SECRET` | Session signing secret |
| `ENCRYPTION_KEY` | Field-level encryption key (32+ bytes) |
| `CRON_SECRET` | Bearer token for the scheduled worker |
| `NEXT_PUBLIC_APP_URL` | Public origin, e.g. `https://www.oweline.com` |
| `CREEM_API_KEY` / `CREEM_WEBHOOK_SECRET` | Creem merchant-of-record integration |
| `CREEM_PRODUCT_*` | Six product ids for Starter/Growth × monthly/quarterly/annual |
| `RESEND_API_KEY` / `AUTH_RESEND_API_KEY` | Authentication and product mail |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET` | Bot protection |

Never commit real values. `.env*` is gitignored; only `deploy/env/*.example` templates are
tracked.

## Database and migrations

Schema changes are generated as SQL migrations and applied with Drizzle:

```bash
pnpm db:generate   # after editing src/db/schema.ts
```

Local PGlite databases bootstrap themselves. Production uses PostgreSQL 16 and applies the
committed migrations; the deployment script takes an encrypted backup before every migration.

## Testing

```bash
pnpm exec tsc --noEmit   # types
pnpm lint                # eslint
pnpm test                # vitest unit suite
pnpm test:e2e            # playwright end-to-end suite
```

CI runs the same commands on every pull request, plus a production build and a standalone
artifact assertion.

## Project structure

```text
src/
  app/          App Router routes, server actions and API handlers
  components/   Marketing, dashboard, billing and UI primitives
  content/      Marketing copy and the legal document set
  db/           Drizzle schema, local bootstrap and demo fixtures
  i18n/         English and 简体中文 dictionaries
  lib/          Billing, email, security, stripe, plans and ops switches
drizzle/        SQL migrations and journal
deploy/         systemd units, Nginx config, PostgreSQL tuning, release scripts
docs/           Environment, runbook, go-live checklist and legal notes
e2e/ tests/     Playwright and Vitest suites
```

## Deployment

Oweline runs as two systemd services behind Nginx on a single ECS instance, with PostgreSQL 16
on the same host and encrypted `pg_dump` backups uploaded to private object storage.

Highlights:

- Web and worker are separate units; the worker only calls authenticated cron routes.
- The build happens in CI, never on the production host.
- Nginx terminates TLS with a Cloudflare Origin certificate and refuses public cron paths.
- Releases are switched by symlink and can be rolled back without touching the database.

Full procedure: [`deploy/README.md`](deploy/README.md).

## Security and data handling

- **Read-only Stripe access.** The application calls `invoices.list`, `invoices.retrieve`,
  `customers.retrieve`, `accounts.retrieve` and `subscriptions.retrieve`. It never creates
  charges, refunds, payments or subscription changes.
- **Approval before sending.** Every customer-facing message passes through an approval gate
  enforced on the server.
- **Signed webhooks.** Creem, Resend and Stripe events are verified before they are processed,
  and duplicate deliveries are de-duplicated against `provider_events`.
- **Encryption at rest.** Provider credentials are encrypted with a key held outside the
  database.
- **Retention.** Security events, mail bodies, delivery metadata, audit reports and billing
  records each have a documented retention window enforced by a scheduled cleanup.

The legal document set is published at [`/legal`](https://www.oweline.com/legal). Oweline is
operated by YUANCHEN ZHU, an individual based in Harbin, Heilongjiang, China.

## Current status

The product is in pre-launch review:

- `PUBLIC_CHECKOUT_ENABLED=false` — self-serve checkout is closed to ordinary visitors.
- `BUSINESS_SEND_ENABLED=false` — automated dunning, digests and outbound webhooks are paused.
- Subscription **cancellation stays available** regardless of those switches.

<img src="docs/assets/dashboard.png" alt="Oweline recovery overview" width="100%" />

<img src="docs/assets/audit.png" alt="Public receivables health check" width="100%" />

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/env.md`](docs/env.md) | Every environment variable and run mode |
| [`docs/runbook.md`](docs/runbook.md) | Day-two operations |
| [`docs/live-checklist.md`](docs/live-checklist.md) | Go-live acceptance checklist |
| [`docs/creem-contract-checklist.md`](docs/creem-contract-checklist.md) | Creem contract verification |
| [`deploy/README.md`](deploy/README.md) | ECS, PostgreSQL, Cloudflare and release procedure |

## Contributing

This repository is private and not open to external contributions. Internal changes follow:

1. create a branch;
2. open a pull request;
3. let CI pass (`tsc`, lint, unit tests, end-to-end tests, production build);
4. merge to `main`.

Production hosts receive build artifacts only; source is never edited on the server.

## License

Copyright © 2026 YUANCHEN ZHU. **All rights reserved.**

Oweline is proprietary software. No part of this repository may be copied, modified,
distributed or used to operate a competing service without prior written permission.

## Contact

support@oweline.com
