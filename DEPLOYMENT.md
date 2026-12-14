# Deploying ApplyEmail on AWS EC2 (free tier)

This is the production runbook for the current architecture:

```
Browser ──HTTPS──▶ nginx (EC2 :443)
                    ├─ /            → /var/www/applyemail/current/client/dist (static SPA)
                    └─ /api/        → Express on 127.0.0.1:4000
                                        ├─ BullMQ / sessions / rate limits → Redis 127.0.0.1:6379
                                        ├─ Prisma → Neon Postgres (free tier, remote)
                                        └─ Gmail / AI / search providers (outbound HTTPS)
```

Everything on the EC2 instance is free-tier eligible. The only variable costs
are the AI/search provider keys you choose to use.

- **EC2**: one `t3.micro` (or `t2.micro`) Ubuntu 24.04 instance, 20 GB gp3.
- **Redis**: installed on the instance, bound to loopback.
- **TLS**: Let's Encrypt via certbot (free, auto-renewing).
- **CI/CD**: GitHub Actions (free minutes; the deploy builds on the instance).
- **Database**: Neon free tier (already used in development).
- **Sending**: each user connects their own Gmail; transactional mail uses a
  free SMTP tier (Gmail app password, Resend, Brevo, …).

> The instance has 1 GB RAM. The bootstrap script adds a 2 GB swap file so
> `npm ci` and the TypeScript build complete reliably. Do not skip it.

---

## 1. Launch the instance

In the AWS console (any region close to you and to Neon `us-east-2`):

1. **AMI**: Ubuntu Server 24.04 LTS (64-bit x86). Do **not** use Amazon Linux:
   the deployment scripts and the Prisma engine target Ubuntu/glibc.
2. **Instance type**: `t3.micro` (or `t2.micro` where that is the free-tier
   option). 1 vCPU, 1 GB RAM.
3. **Storage**: 20 GB gp3 (free tier allows up to 30 GB).
4. **Key pair**: create/download an SSH key. You will paste its contents into
   the `EC2_SSH_KEY` GitHub secret.
5. **Security group** inbound rules:
   - SSH `22` — **your IP only**.
   - HTTP `80` — anywhere.
   - HTTPS `443` — anywhere.
   - Never open `4000`, `6379`, or `5432`.
6. Allocate an **Elastic IP** and associate it, so the address survives stops
   and starts.

### DNS for $0

- **Own a domain?** Create an `A` record, e.g. `applyemail.example.com` →
  Elastic IP. This is the recommended setup.
- **No domain?** Use a free wildcard-DNS name that encodes the IP, e.g.
  `203.0.113.10.nip.io` or `203-0-113-10.sslip.io`. Let's Encrypt can issue a
  certificate for it. Use the same host everywhere below.

Do not put Cloudflare's orange-cloud proxy in front of the instance until
deploy works directly; it can complicate the first certificate issuance.

---

## 2. Bootstrap the server

SSH in and run the setup script from a temporary clone:

```bash
ssh -i ~/applyemail.pem ubuntu@YOUR_HOST

sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/YOUR_ORG/YOUR_REPO.git /tmp/applyemail
cd /tmp/applyemail

sudo DOMAIN=applyemail.example.com \
     LETSENCRYPT_EMAIL=you@example.com \
     bash deploy/setup-ec2.sh
```

The script:

- installs Node.js 22, nginx, Redis, PM2, certbot, UFW, unattended-upgrades;
- creates a 2 GB swap file and lowers `vm.swappiness`;
- binds Redis to `127.0.0.1` with `appendonly yes` and a 192 MB cap;
- creates `/var/www/applyemail/{releases,shared/{uploads,logs,backups}}`;
- opens only SSH/80/443 in UFW;
- issues the Let's Encrypt certificate and installs
  `deploy/nginx/applyemail.conf`;
- registers PM2 to start on boot.

It does not need the application secrets; those arrive in the first deploy.

### Harden instance metadata (recommended, one command from your laptop)

The app now refuses to fetch private/internal addresses, but IMDSv2 is an extra
layer on EC2:

```bash
aws ec2 modify-instance-metadata-options \
  --instance-id i-XXXXXXXXXXXXXXXXX \
  --http-tokens required \
  --http-endpoint enabled \
  --http-put-response-hop-limit 1 \
  --region YOUR_REGION
```

Also create an **AWS Budgets** alert at `$1` so a misconfiguration cannot
silently accrue charges.

---

## 3. Configure GitHub Actions secrets

Create a GitHub **Environment** named `production` (Settings → Environments)
and add these secrets to it. Using an environment lets you require manual
approval before a deploy.

| Secret | Value |
| --- | --- |
| `EC2_HOST` | Elastic IP or DNS name (no `https://`) |
| `EC2_USER` | `ubuntu` |
| `EC2_SSH_KEY` | Full contents of the downloaded `.pem` file |
| `EC2_APP_DIR` | `/var/www/applyemail` (optional, this is the default) |
| `EC2_KNOWN_HOSTS` | Output of `ssh-keyscan -H YOUR_HOST` (recommended) |
| `PRODUCTION_ENV` | Full contents of `server/.env.production.example`, filled in |
| `PUBLIC_URL` | `https://applyemail.example.com` (optional, for the post-deploy check) |

Using the GitHub CLI:

```bash
gh secret set EC2_HOST --env production --body "applyemail.example.com"
gh secret set EC2_USER --env production --body "ubuntu"
gh secret set EC2_SSH_KEY --env production < ~/applyemail.pem
gh secret set EC2_KNOWN_HOSTS --env production < <(ssh-keyscan -H applyemail.example.com)
gh secret set PRODUCTION_ENV --env production < server/.env.production
gh secret set PUBLIC_URL --env production --body "https://applyemail.example.com"
```

`server/.env.production` must contain at minimum:

```dotenv
NODE_ENV=production
PORT=4000
HOST=127.0.0.1
CLIENT_URL=https://applyemail.example.com
API_URL=https://applyemail.example.com
DATABASE_URL=postgresql://...neon.tech/applyemail?sslmode=require
REDIS_URL=redis://127.0.0.1:6379/0
SESSION_SECRET=<openssl rand -base64 48>
OPENAI_API_KEY=...          # and/or GEMINI_API_KEY
TAVILY_API_KEY=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GMAIL_REDIRECT_URI=https://applyemail.example.com/api/v1/auth/google/callback
SMTP_HOST=...
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=ApplyEmail <no-reply@example.com>
ADMIN_EMAILS=you@example.com
```

The server **refuses to boot** in production if `SESSION_SECRET` is short or
the public URLs are not `https://` / still point at localhost.

---

## 4. First deploy

Push to `main`, or run **Actions → Deploy production → Run workflow**.

What the workflow does:

1. installs, generates Prisma, typechecks, and builds the client in CI;
2. writes `shared/.env` from `PRODUCTION_ENV` with mode `0600`;
3. rsyncs the release to `/var/www/applyemail/releases/<sha>/`;
4. on the instance, runs `deploy/remote-deploy.sh`:
   - symlinks `server/.env` and `server/uploads` to the shared directory,
   - `npm ci --include=dev`,
   - `prisma generate` + `prisma migrate deploy`,
   - builds the server,
   - switches the `current` symlink atomically,
   - reloads PM2 (`applyemail-api`),
   - waits for `http://127.0.0.1:4000/api/v1/health`,
   - **rolls back** to the previous release if the health check fails,
   - keeps the five newest releases;
5. optionally checks `PUBLIC_URL/api/v1/health` from the runner.

Verify manually:

```bash
curl -fsS https://applyemail.example.com/api/v1/health
# {"status":"ok"}
```

Open the site, sign in, upload a resume, and run one research query.

### Update OAuth redirect URIs

In the Google Cloud console, add the exact production URIs:

```
https://applyemail.example.com/api/v1/auth/google/callback
```

If LinkedIn sign-in is enabled, add:

```
https://applyemail.example.com/api/v1/auth/linkedin/callback
```

Gmail sending, Google sign-in, and the Gmail connector can share the same
`/api/v1/auth/google/callback` URI.

---

## 5. Operations

```bash
pm2 status
pm2 logs applyemail-api --lines 100
pm2 restart applyemail-api
sudo tail -f /var/log/nginx/error.log
sudo nginx -t && sudo systemctl reload nginx
```

### Manual rollback

```bash
ssh ubuntu@YOUR_HOST
ls -1dt /var/www/applyemail/releases/*
ln -sfn /var/www/applyemail/releases/<previous-sha> /var/www/applyemail/current
pm2 startOrReload /var/www/applyemail/shared/ecosystem.config.cjs --update-env
```

The database is not rolled back by a code rollback. Migrations are additive in
this repo; if a breaking migration is ever added, take a Neon branch/snapshot
first (Neon's restore window is part of the free tier).

### Manual deploy (without GitHub Actions)

```bash
APP_DIR=/var/www/applyemail
SHA=$(git rev-parse --short HEAD)
rsync -az --delete --exclude node_modules --exclude .git --exclude server/uploads \
  --exclude server/.env ./ "ubuntu@YOUR_HOST:$APP_DIR/releases/$SHA/"
ssh ubuntu@YOUR_HOST "APP_DIR=$APP_DIR RELEASE_SHA=$SHA bash $APP_DIR/releases/$SHA/deploy/remote-deploy.sh"
```

### Backups

- **Database**: Neon keeps automated backups/restore history on the free plan.
  For a portable dump: `pg_dump "$DATABASE_URL" > applyemail-$(date +%F).sql`.
- **Uploads**: `tar czf /var/backups/uploads-$(date +%F).tgz -C /var/www/applyemail/shared uploads`.
  Add a weekly cron entry if resumes matter to you.

### Log rotation

The bootstrap installs `pm2-logrotate` (10 MB per file, 7 files). Nginx uses
Ubuntu's default logrotate.

---

## 6. Security and privacy checklist

What this deployment already enforces:

- Nginx is the only public listener; Express binds `127.0.0.1:4000`; Redis and
  Postgres are not internet-reachable.
- TLS 1.2/1.3, HSTS, CSP, `X-Frame-Options: DENY`, nosniff, restrictive
  Permissions-Policy, no `Server` version token.
- Session cookies are `HttpOnly`, `Secure`, `SameSite=Lax`; sessions stored in
  Redis with a Postgres fallback.
- CORS is allow-listed to `CLIENT_URL`; state-changing requests with a browser
  `Origin` must match it (defense-in-depth CSRF).
- Global and per-feature rate limits (Redis-backed, fail-open if Redis dies),
  with stricter limits on auth, email codes, research, and outreach.
- Paywall enforcement on the server (`requirePremium`), not just the UI.
- OAuth uses PKCE, state, nonce, verified email, and short-lived sessions.
- The assistant endpoint now requires authentication (it spends AI credits).
- Resume uploads are capped at 8 MB and checked by Content-Type **and magic
  bytes** (`%PDF-` / ZIP).
- Company-website verification resolves DNS and **only fetches public IPs**,
  re-validating every redirect. This blocks SSRF to `169.254.169.254`, Redis,
  Postgres, and private VPC hosts.
- Request logs redact OAuth codes, state, tokens, and API-key query params.
- `json escape` is enabled; error responses are generic; no stack traces reach
  the browser.
- Production boot rejects an example/short `SESSION_SECRET` and non-HTTPS or
  localhost public URLs.
- CI typechecks, builds, blocks **critical** production dependency
  vulnerabilities, reports others, and scans for committed secrets.
- Client bundle contains no API keys; Vite only exposes `VITE_*` variables and
  none are used for secrets. `client/public/reveal-init.js` replaces the old
  inline script so CSP can stay `script-src 'self'`.

Known follow-ups (worth scheduling, not deploy blockers):

- **Application-level encryption for Gmail refresh/access tokens and
  ContactOut keys** stored in Postgres. Neon encrypts storage at rest, but a
  database dump would expose usable tokens. Add a KMS/`ENCRYPTION_KEY`-backed
  AES-GCM layer before storing provider secrets.
- **Mask saved provider keys** in `GET /integrations/contactout/key` (return
  last four characters only) so an XSS cannot exfiltrate a full key.
- **Per-user rate limits** in addition to per-IP limits, especially for AI
  endpoints, to bound cost from one account behind a shared IP.
- **Email sending domain**: users send from their own Gmail today. If you add
  system-sent outreach later, configure SPF/DKIM/DMARC.
- **Cloudflare (free)** in front of the instance for WAF/bot filtering once the
  origin certificate setup is stable.

Privacy behavior:

- Resumes and parsed resume text are scoped to the owning `userId` on every
  endpoint; files live under `shared/uploads` and are **not** served by nginx.
- A successful send deletes the person's direct draft; campaign drafts are
  separate.
- API keys, OAuth tokens, and user emails are never logged by the request
  logger (query secrets are redacted; bodies are not logged).
- Deleting an account cascades through Prisma relations, including resumes,
  leads, contacts, campaigns, and subscriptions. Remember to delete the resume
  file on disk if you need byte-level erasure.

---

## 7. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `502 Bad Gateway` | API not running: `pm2 status`, `pm2 logs applyemail-api`. Check `shared/.env` exists and mode 600. |
| Login appears to succeed, then bounces to `/login` | Cookies are `Secure`; you must use `https://`. Check `CLIENT_URL`/`API_URL` match the browser origin exactly. |
| `CORS`/403 on POST | `CLIENT_URL` origin differs from the address in the browser (www vs apex, http vs https). |
| Deploy fails at `prisma migrate deploy` | `DATABASE_URL` missing/wrong, or Neon unreachable. Run `cd current/server && npx prisma migrate status`. |
| Deploy OOMs / hangs during build | Swap missing. `swapon --show` should list `/swapfile`. |
| `P1001` / pool timeout | Neon pooler limit. Keep `connection_limit=10` (already set in `config/database.ts`) and use the `-pooler` host. |
| Gmail sign-in says redirect mismatch | Add the exact production callback URI in Google Cloud. |
| AI call dies at 60s | You are not behind the provided nginx config; it sets `proxy_read_timeout 300s`. |
| Certificate renewal fails | Port 80 must stay open and `/.well-known/acme-challenge/` must resolve to `/var/www/certbot`. `sudo certbot renew --dry-run`. |

### Frontend changes needed for deployment

None for this same-origin setup: the client calls relative `/api/v1` paths, Vite
proxies them in development, and nginx proxies them in production. The only
frontend hardening change made for deployment is moving the pre-paint reveal
script from inline HTML to `client/public/reveal-init.js`, which lets the
production CSP forbid inline scripts.

If you ever host the SPA on a different origin (S3/CloudFront), you must:

1. add a configurable API base in `client/src/lib/api.ts`,
2. set `CLIENT_URL` to the SPA origin and `API_URL` to the API origin,
3. change the session cookie to `SameSite=None; Secure`,
4. enable CORS credentials for that exact origin.

That is deliberately **not** the default; same-origin avoids those trade-offs.
