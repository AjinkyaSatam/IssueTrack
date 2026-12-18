# IssueTrack

A team issue tracker built from scratch: React + TypeScript + Vite, NestJS, Prisma, and PostgreSQL. No source repository was cloned or copied.

## Run locally

Requires Node.js 22.12+ (22.x recommended), npm, and running Docker Desktop.

~~~powershell
npm install
node scripts/setup-env.mjs
docker compose up -d --wait db mail
npm run db:generate
npm run db:deploy
npm run dev
~~~

Open http://localhost:5173. Create an account, a workspace, a project (key APP, for example), and your first issue. There are no default application credentials.

The setup script creates an ignored environment file with a random signing secret and preserves existing files. PostgreSQL binds to localhost:15432; the API uses 3001, Vite uses 5173. Stop the app with Ctrl+C. Stop PostgreSQL with docker compose stop.

## Included

- Registration/sign-in with salted scrypt hashes and expiring JWT sessions.
- Separate workspaces with owner/admin/member/viewer permissions enforced in the API.
- Projects with keys and transactionally allocated issue numbers.
- Issues: title, description, priority, status and workspace-member assignment.
- Drag-and-drop Kanban; accessible status selection in the issue editor.
- Board/list views, title/ID search, priority and assignment filters.
- Comments, issue editing/deletion, team member management.
- Dashboard counts and completion metrics from real data.
- Responsive layouts, keyboard-accessible dialogs, input validation and error feedback.
- Deployable database migration, health endpoint, CI, Render and Vercel configuration.

PDF/CSV exports, email invitations, email OTP sign-in, sign-in notification emails, optional authenticator MFA and inbound GitHub webhooks are included. Google login is deferred and removed from the interface. Start with [EMAIL_SETUP.md](EMAIL_SETUP.md) for the simple email flow, then [DEPLOYMENT.md](DEPLOYMENT.md) for hosting. Email verification for ordinary password sign-ups, refresh tokens, audit history and pagination remain future enhancements. Registration is open.

## Permissions

| Capability | Owner | Admin | Member | Viewer |
| --- | --- | --- | --- | --- |
| View projects/issues/comments | Yes | Yes | Yes | Yes |
| Create/update issues and post comments | Yes | Yes | Yes | No |
| Create projects and delete issues | Yes | Yes | No | No |
| Add/remove members and viewers | Yes | Yes | No | No |
| Appoint/change/remove admins | Yes | No | No | No |
| Change/remove the owner | No | No | No | No |

A person must create an account before being added by email. Add member also updates an existing member's role. Removal clears assignments in that workspace and immediately revokes workspace access. Every request checks current database membership.

The current tab keeps its JWT in sessionStorage and checks it with /auth/me on reload. Sign-out clears the token. JWTs expire eight hours after issuance. If browser storage is disabled, refreshing requires sign-in. Password resets increment a session version checked on every authenticated request, revoking all older tokens immediately. CORS allows only WEB_ORIGIN (comma-separated exact origins). Rate limits are process-local; shared storage is needed before scaling to multiple API instances. Production trusts one reverse proxy for the intended Render topology.

## Structure

~~~text
apps/api/prisma/        Schema and migrations
apps/api/src/auth.ts    Authentication endpoints and guard
apps/api/src/access.ts  Workspace, project and issue authorization
apps/api/src/dto.ts     HTTP validation
apps/api/src/work.ts    Workspace/project/issue/comment operations
apps/api/src/db.ts      Prisma PostgreSQL driver adapter
apps/api/src/app.ts     Nest module, CORS, validation, health, errors
apps/api/test/          Security and real database integration tests
apps/web/src/          React dashboard, board, team, authentication
scripts/setup-env.mjs  Local environment initialization
compose.yaml           Local PostgreSQL
render.yaml            Render API/database Blueprint
.github/workflows/ci.yml
~~~

## Checks

~~~powershell
npm run typecheck
npm test
npm run build
~~~

The API development script compiles TypeScript before watching, preserving the decorator metadata NestJS requires. Tests import the compiled API for the same reason.

By default, npm test runs password, permission and DTO validation tests. Database tests are skipped unless TEST_DATABASE=1. To run all tests against a separate disposable test database:

~~~powershell
docker compose exec -T db createdb -U issuetrack issuetrack_test
$env:DATABASE_URL = "postgresql://issuetrack:local_dev_only@localhost:15432/issuetrack_test"
$env:JWT_SECRET = "test-only-secret-with-at-least-32-characters"
$env:TEST_DATABASE = "1"
npm run db:deploy
npm test
Remove-Item Env:DATABASE_URL, Env:JWT_SECRET, Env:TEST_DATABASE
~~~

Create the test database once; createdb reports an error if it exists. Tests require a database name ending in _test and clean up their own random fixtures. Coverage includes account isolation, membership roles, malformed input, concurrent issue numbers, cascading comment deletion and assignment cleanup. CI runs the complete suite with PostgreSQL.

## Deploy to Render and Vercel

Repository: [AjinkyaSatam/IssueTrack](https://github.com/AjinkyaSatam/IssueTrack). Deployment configurations are included; a hosting account must be connected to publish. See [the credential and deployment checklist](DEPLOYMENT.md).

### Render API and PostgreSQL

Import root render.yaml as a Blueprint. Select plans in Render; the configuration makes no free-hosting promise.

- Build: npm ci && npm run build -w @issuetrack/api
- Pre-deploy: npm run db:deploy
- Start: npm run start -w @issuetrack/api
- Health: /api/health
- Set WEB_ORIGIN to your exact Vercel production origin without a trailing slash.
- DATABASE_URL comes from Render PostgreSQL; JWT_SECRET is generated.
- Keep npm development dependencies during build/migration; Prisma CLI is a development dependency.
- If your chosen plan has no pre-deploy command, start with: npm run db:deploy && npm run start -w @issuetrack/api

### Vercel frontend

Import the same repository. Root Directory: apps/web. Allow access to files outside that directory for the workspace lockfile.

- Framework: Vite.
- Install: cd ../.. && npm ci
- Build: cd ../.. && npm run build -w @issuetrack/web
- Output: dist.
- Set VITE_API_URL to https://YOUR-API.onrender.com/api.
- Redeploy when VITE_API_URL changes; Vite embeds it at build time.
- apps/web/vercel.json provides build and SPA rewrites.

Set the final Vercel production URL as Render's WEB_ORIGIN and redeploy the API. Verify /api/health and the registration/workspace flow before sharing.

## API

Paths start with /api. Except authentication and health, use Authorization: Bearer TOKEN.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /auth/register, /auth/login | Register / sign in |
| GET | /auth/me, /health | User / database health |
| GET / POST | /workspaces | List / create |
| GET / POST | /workspaces/:id/projects | List / create projects |
| GET / POST | /workspaces/:id/members | List / add or change role |
| DELETE | /workspaces/:id/members/:userId | Remove member |
| GET / POST | /projects/:id/issues | List / create issues |
| PATCH / DELETE | /issues/:id | Edit / delete |
| GET / POST | /issues/:id/comments | Read / add comments |

Framework references: [NestJS authentication](https://docs.nestjs.com/security/authentication), [Prisma driver adapters](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Vite](https://vite.dev/guide/).

## Browser smoke test

With the app running locally and Microsoft Edge installed:

~~~powershell
npm run test:e2e
~~~

The Playwright test creates a temporary QA account, workspace, project, issues and comment, checks desktop/mobile layouts, then removes its own fixtures. Screenshots go to artifacts/qa (ignored by Git). Set DATABASE_URL to the same local development database as the running API; the test reads apps/api/.env by default. Do not point this browser test at a shared production deployment.

The root package pins the transitive Effect dependency to 3.22.1 to address GHSA-7589-6fvf-x4pw while retaining Prisma's compatible major version. Run npm run audit when updating dependencies.

## Project reports

Open a project and choose Export PDF or Export CSV. Exports follow the current search, priority, and Assigned to me filters. Workspace viewers can export what they are allowed to read; outsiders cannot export a project. Reports contain issue IDs, titles, descriptions, statuses, priorities, assignments, reporters, dates and comment counts. CSV files use UTF-8, quote multiline content and neutralize formula prefixes. PDFs include a summary, wrapping issue details and numbered pages. PDF text uses bundled Noto Sans Latin fonts; other writing systems may need additional font coverage.

Authenticated endpoints: GET /api/projects/:id/reports/pdf and GET /api/projects/:id/reports/csv. Optional parameters: q, priority and assigneeId. Each export is limited to 10,000 matching database rows; use filters for larger projects.

## Password recovery and invitations

Every completed sign-in, including the initial sign-in at registration, queues a notification email with the time and sign-in method. Failed password/code attempts do not send sign-in notifications. Delivery happens through the existing durable mail worker and retries on temporary provider failures.

Select Forgot password, enter your account email, then enter the emailed six-digit code to sign in directly. The response is the same whether an account exists or not. Codes expire in 10 minutes, work once, and allow at most five guesses. Resends have a 60-second account cooldown; a newly issued code invalidates the previous one. Codes use a keyed HMAC with a random per-request nonce, and queued emails are encrypted. This flow does not change the password or revoke other sessions. Existing authenticator MFA is still required if the account has enabled it. Previously issued password-reset links remain supported until they expire; new requests use email codes.

On Team members, owners/admins can send email invitations, see delivery status, resend, and revoke them. Invitations expire after 7 days. Recipients sign in or register using the invited email, then explicitly accept. Invitations never change an existing member's role. Only an owner can invite admins; the sender must still have permission when the invitation is accepted.

Invitation and legacy reset-link tokens have 256 bits of randomness and are hashed in action records. Browser links carry tokens in the URL fragment, which is removed from the address bar after the page reads it. Referrers are disabled. Email messages waiting for delivery are encrypted with AES-256-GCM. Delivered or failed message bodies are cleared. Do not rotate MAIL_ENCRYPTION_KEY while messages are queued; otherwise pending messages cannot be decrypted. By default the key derives from JWT_SECRET, so rotating that secret has the same effect. Rotating JWT_SECRET also invalidates pending email sign-in codes.

### Local inbox

~~~powershell
docker compose up -d --wait db mail
npm run db:deploy
npm run dev
~~~

Open http://localhost:8025 to read local messages. Default SMTP is 127.0.0.1:1025; Mailpit captures messages and does not send them to real recipients. APP_URL defaults to http://localhost:5173. Use that same frontend address when following links.

### Production email

The Render Blueprint defaults to Gmail SMTP for a project without its own domain. Set SMTP_USER to the sender Gmail address, SMTP_PASS to its app password, and MAIL_FROM to that same address. It uses smtp.gmail.com:587 with STARTTLS. Choose a host/plan that permits outbound SMTP; Render's free web service blocks SMTP ports. See [EMAIL_SETUP.md](EMAIL_SETUP.md) for exact setup and provider references.

For HTTPS delivery through Resend after you have a verified sender domain, set these environment variables in Render:

- APP_URL: the exact HTTPS frontend URL.
- EMAIL_PROVIDER: resend.
- RESEND_API_KEY: your provider key, set only in the hosting secret/environment settings.
- MAIL_FROM: a sender address on your verified sending domain.
- MAIL_ENCRYPTION_KEY: a stable secret of at least 32 characters; the Blueprint generates one.

Alternatively choose EMAIL_PROVIDER=smtp and configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and MAIL_FROM. Set SMTP_SECURE=true for implicit TLS (normally port 465), false for STARTTLS (normally 587). Production SMTP requires TLS. Confirm that your hosting plan permits SMTP connections, or use the HTTPS provider. Do not commit credentials.

A worker in the API process checks the durable database outbox every five seconds, claims jobs with a lease, and retries with backoff up to eight attempts. Undelivered messages older than 30 minutes fail and can be requested again. Delivery status means the mail provider accepted the message, not that it reached an inbox. Resend requests have stable idempotency keys; SMTP delivery is at least once and may duplicate after a process crash. Use MAIL_WORKER_DISABLED=1 only in tests. No real external email has been sent during development checks.

New endpoints:
- POST /api/auth/forgot-password: email; queue a one-time sign-in code.
- POST /api/auth/verify-email-code: email and six-digit code; return a session or an existing MFA challenge.
- POST /api/auth/reset-password: token and password; legacy reset links only.
- GET/POST /api/workspaces/:id/invitations: list/send; sending uses email and role.
- DELETE /api/workspaces/:id/invitations/:invitationId: revoke.
- POST /api/invitations/accept: token, authenticated as the invited account.

The full database integration suite now also requires local Mailpit on ports 1025 and 8025. CI supplies both PostgreSQL and Mailpit. It checks actual SMTP receipt, expired/revoked/superseded links, wrong-account acceptance, concurrent token consumption, session revocation, report permissions, filter behavior, formula escaping and multi-page PDF generation. Mailpit contains only development/test mail; keep its ports bound to loopback.

## Optional authenticator MFA

Open Account security after signing in. Confirm your password, choose Set up authenticator, scan the QR code with an authenticator app, and enter its six-digit code. Save the ten recovery codes immediately; they are shown only once and each works once. Replacing codes invalidates the previous set. Enabling, disabling or replacing codes revokes existing sessions and returns a fresh session to the current browser.

When MFA is enabled, password and email-code login return only a three-minute challenge. Verification is required before an API session is issued. Authenticator codes cannot be reused in the same time step. Five incorrect factor attempts lock verification for ten minutes across challenges. Sensitive security changes require a password plus an unused factor when MFA is enabled. Email sign-in and legacy password reset preserve active MFA; keep recovery codes for a lost phone. MFA is optional and is not needed for the basic email flow.

TOTP secrets are encrypted at rest with AES-256-GCM; recovery codes are hashed. Set a stable MFA_ENCRYPTION_KEY of at least 32 characters in production. The Render Blueprint generates one. Preserve it with database backups: changing it without a key migration makes existing authenticators unusable. Development falls back to JWT_SECRET; npm run setup initializes an explicit key while preserving that fallback value for existing local data.

## Inbound GitHub integration

Configure GITHUB_WEBHOOK_SECRET, GITHUB_REPOSITORY and GITHUB_PROJECT_ID on the API. Add a repository webhook at https://YOUR-API.onrender.com/api/integrations/github using application/json, the same secret, and Issues, Pull requests and Push events. No GitHub personal access token is required for this inbound integration.

Opened/edited/closed/reopened GitHub issues create or update mapped local issues. GitHub issue numbers are stored separately from IssueTrack issue numbers. The workspace owner is the local reporter. A pull request targeting the default branch that mentions APP-12 moves a BACKLOG/TODO issue into IN_PROGRESS. A default-branch commit or merged pull request containing Fixes APP-12, Closes APP-12 or Resolves APP-12 marks it DONE. Replace APP with your project's key. Other branches do not complete issues. Webhooks require a valid SHA-256 signature and the configured repository; repeated payloads are ignored transactionally. Refresh the board to see incoming changes.

This integration handles new inbound events for one configured repository/project per API instance. It does not import old GitHub issues, publish changes back to GitHub, synchronize comments/labels/assignees, or recreate a mapped issue deleted locally. Event receipts are retained for replay protection. The full test suite covers signature rejection, repository isolation, duplicate/concurrent deliveries, issue updates and branch-aware status changes.
