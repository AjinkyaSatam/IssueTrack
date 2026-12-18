# IssueTrack deployment checklist

The application code and local PostgreSQL migrations are ready. Start with [EMAIL_SETUP.md](EMAIL_SETUP.md) for sign-in notifications and email OTP login. Real email, a public webhook and cloud deployment require the account configuration below. Google login is deferred and removed from the interface. Do not paste private keys, passwords, recovery codes or database URLs into chat or commit them to Git.

## What you need to provide

| Feature | What you need | Where to configure it |
| --- | --- | --- |
| Real email without a domain | Sender Gmail address and generated app password; hosting plan must allow SMTP | API `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; Blueprint includes the SMTP host/port |
| HTTPS email alternative | Resend API key and verified sender domain | API `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_FROM` |
| Public app | Connected Render and Vercel accounts with repository access; hosting plans selected by you | Provider dashboards or connected provider tools |
| Frontend/API addresses | Final Vercel frontend URL and Render API URL | API `APP_URL`, `WEB_ORIGIN`; frontend `VITE_API_URL` |
| GitHub webhooks (optional) | Repository admin access, target IssueTrack project UUID, shared webhook secret | GitHub webhook settings and API `GITHUB_*` variables |
| Authenticator MFA | An authenticator app and saved recovery codes | User's Account security screen; no external API credential |
| PostgreSQL | Render database provisioned by the Blueprint, or another PostgreSQL connection URL | API `DATABASE_URL` |

The Render Blueprint automatically generates JWT_SECRET, MAIL_ENCRYPTION_KEY and MFA_ENCRYPTION_KEY. Keep them stable across deploys and back them up securely. Preserve MFA_ENCRYPTION_KEY for the lifetime of encrypted authenticator secrets. Do not replace it casually during a redeploy.

## 1. Configure real email

Follow [EMAIL_SETUP.md](EMAIL_SETUP.md) for Gmail SMTP, which uses your sender address and an app password without buying a domain. On a deployed API choose a host/plan permitting port 587. Render free web services block SMTP ports.

If you later have a domain, create a Resend account, [verify a domain you control](https://resend.com/docs/dashboard/domains/introduction) using its DNS records, and create a sending API key. Set in Render:

```dotenv
EMAIL_PROVIDER=resend
RESEND_API_KEY=YOUR_SECRET_KEY
MAIL_FROM=IssueTrack <noreply@YOUR-VERIFIED-DOMAIN>
APP_URL=https://YOUR-FRONTEND.vercel.app
```

Use Render's environment secret settings for the actual key. For SMTP instead, set EMAIL_PROVIDER=smtp plus SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER and SMTP_PASS. Use a TLS-capable provider reachable from the host. Do not use your normal Gmail password. Local Mailpit at http://localhost:8025 already supports development without a real email account.

Test a real sign-in notification, email code and invitation after deployment. Confirm that invitation links open the production frontend. Provider acceptance does not guarantee inbox delivery.

## 2. Deploy the API/database and frontend

1. Connect the [GitHub repository](https://github.com/AjinkyaSatam/IssueTrack) to Render and import root `render.yaml` as a Blueprint. Review the selected service/database plans and any charges before provisioning.
2. Supply `WEB_ORIGIN` and `APP_URL` with your intended frontend HTTPS origin, plus `MAIL_FROM`, `SMTP_USER` and `SMTP_PASS`. The Blueprint supplies the internal database connection, Gmail SMTP host/port and three random application secrets. For Resend instead, override `EMAIL_PROVIDER=resend` and add `RESEND_API_KEY` with a verified sender. Existing Blueprints do not prompt for new `sync: false` values during updates; add those manually too.
3. API build: `npm ci && npm run build -w @issuetrack/api`. Pre-deploy migration: `npm run db:deploy`. Start: `npm run start -w @issuetrack/api`. If your plan has no pre-deploy hook, use `npm run db:deploy && npm run start -w @issuetrack/api` as Start.
4. Import the same GitHub repository into Vercel, choose `apps/web` as Root Directory and allow access outside the root directory. Install: `cd ../.. && npm ci`. Build: `cd ../.. && npm run build -w @issuetrack/web`. Output: `dist`.
5. In Vercel set `VITE_API_URL=https://YOUR-API.onrender.com/api` and deploy. If the assigned frontend address differs from the intended address, update Render `APP_URL` and `WEB_ORIGIN` to the actual production address.
6. Check `/api/health`, create an account/workspace/project, export a report, test email recovery/invitation, and enroll/use/recover MFA. Redeploy the frontend whenever `VITE_API_URL` changes.

Use a fixed production hostname for email links. Approve preview origins explicitly only when needed. The API uses in-process rate limits; use shared rate-limit storage before running multiple API instances. Ordinary email/password registration is open and does not verify mailbox ownership; workspace access still requires membership or matching-account invitation acceptance. Email verification, audit history, pagination and refresh-token sessions are separate future enhancements.

Reference: [Render Blueprint environment variables](https://render.com/docs/blueprint-spec#environment-variables).

## 3. Enable optional GitHub events

1. Create/select the local IssueTrack workspace/project. Run `npm run db:studio` locally to view its Project `id`, or read the `id` returned by the authenticated projects API. Use the project UUID, not its short key.
2. Generate a random webhook secret with Node (keep its output private):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

3. Set API `GITHUB_REPOSITORY=AjinkyaSatam/IssueTrack`, `GITHUB_PROJECT_ID=YOUR-PROJECT-UUID`, and `GITHUB_WEBHOOK_SECRET=YOUR-SECRET`.
4. In that repository, Settings → Webhooks → Add webhook: payload URL `https://YOUR-API.onrender.com/api/integrations/github`, content type `application/json`, secret equal to the API value, SSL verification enabled. Select Issues, Pull requests and Push events.
5. Create an issue in GitHub; confirm its local counterpart after refreshing. Test a PR reference and a default-branch `Fixes KEY-12` commit using the **local** IssueTrack ID.

No GitHub token is needed for incoming webhooks. This is one-way event handling, not a full two-way GitHub integration or historical import.

## View PostgreSQL locally

Run `npm run db:studio` and open the URL it prints. This uses `apps/api/.env` and shows User, Workspace, Project, Issue and the security/email tables. You can also connect pgAdmin or DBeaver to `localhost:15432`, database/user `issuetrack`, password `local_dev_only` for the supplied local Docker configuration. For production, use the database connection information from your hosting dashboard and keep it private. Do not publish Prisma Studio on the internet.
