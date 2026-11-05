# Cloudflare configuration for the Oweline review deployment

This file is the executable checklist for the edge configuration. The origin
is a single Alibaba Cloud ECS instance in `us-east-1` (Virginia) that runs
Nginx as a TLS terminator. Cloudflare sits in front of it.

## 1. API token (least privilege)

Create a token with exactly these permissions and scope it to the
`oweline.com` zone:

| Scope | Permission | Why |
|---|---|---|
| Zone | Zone:Read | read the zone id |
| Zone | DNS:Edit | A and CNAME records |
| Zone | SSL/TLS:Edit | create the Origin CA certificate |
| Account | Turnstile:Edit | create the bot-protection widget |

The token is used by the deployment tooling only and can be revoked at any
time. Never use a global API key.

## 2. DNS

| Type | Name | Value | Proxy |
|---|---|---|---|
| A | `oweline.com` | `43.111.236.118` | DNS only (apex serves the redirect) |
| CNAME | `www` | `oweline.com` | Proxied (orange cloud) |

The apex record stays DNS-only so that the 301 to `www` is answered by the
origin without a certificate mismatch on a proxied apex.

## 3. TLS

- SSL/TLS mode: **Full (strict)**. "Flexible" is never acceptable.
- Create a Cloudflare Origin certificate for `oweline.com` and `*.oweline.com`
  and place it on the origin as:
  - `/etc/nginx/ssl/oweline-origin.pem`
  - `/etc/nginx/ssl/oweline-origin.key` (mode 0600, root only)
- Turn on "Always Use HTTPS".
- Minimum TLS version 1.2.

The origin only listens on 443 and 80 for the edge. After the edge is stable
the Alibaba Cloud security group restricts 80/443 to the published Cloudflare
IP ranges, so the origin cannot be reached directly.

## 4. Caching

| Path | Rule |
|---|---|
| `/_next/static/*` | Cache eligible, edge TTL 1 year (the files are content hashed) |
| `/public/*` assets | Cache eligible, edge TTL 1 week |
| `/api/*` | Bypass cache |
| `/dashboard/*` | Bypass cache |
| `/audit/report/*` | Bypass cache |
| `/api/auth/*`, `/api/stripe/*` | Bypass cache |
| HTML documents | Bypass cache |

Never enable "Cache Everything" for the whole zone: authenticated pages and
API responses would be shared between visitors.

## 5. Firewall and challenges

- Bot Fight Mode: **off** for the whole zone.
- A managed challenge must never appear on `/api/webhooks/*`: the payment
  provider posts to that path and a challenge would drop the event. The
  webhook routes are protected by signature verification and by rate limits
  on the origin instead.
- Turnstile: one widget, managed mode, hostname `www.oweline.com` only.
  The site key and secret are written to `/etc/oweline/web.env` as
  `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`, and
  `TURNSTILE_EXPECTED_HOSTNAME=www.oweline.com`.

## 6. Order of operations

1. Create the token, the DNS records and the Origin certificate.
2. Put the certificate on the origin and make Nginx answer on 443.
3. Verify the origin directly by host header (`curl --resolve`).
4. Only then switch the DNS to proxied and verify from the public internet.
5. Submit the site to Creem for review once the public URL is stable.

## 7. Verification

```bash
curl -sI https://www.oweline.com/ | head -n 1           # 200
curl -sI https://oweline.com/ | head -n 1                # 301 to www
curl -s -o /dev/null -w '%{http_code}\n' https://www.oweline.com/api/cron/dunning   # 404 (cron is loopback only)
curl -s -o /dev/null -w '%{http_code}\n' https://www.oweline.com/api/dev/system-mail # 404
curl -s https://www.oweline.com/api/health               # {"status":"ok"}
```