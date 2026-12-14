# IssueTrack

A team issue tracker built from scratch: React + TypeScript + Vite, NestJS, Prisma, and PostgreSQL. No source repository was cloned or copied.

## Run locally

Requires Node.js 22.12+ (22.x recommended), npm, and running Docker Desktop.

~~~powershell
npm install
node scripts/setup-env.mjs
docker compose up -d --wait db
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

This is the first working version. GitHub synchronization, PDF/CSV exports, email invitations, password recovery, email verification, refresh tokens, audit history and pagination are future work. Registration is open. Review those requirements before opening a real organization deployment.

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

Sessions stay in memory; refreshing requires sign-in. Logout clears the browser token; JWTs expire after eight hours and have no server-side blacklist. CORS allows only WEB_ORIGIN (comma-separated exact origins). Rate limits are process-local; shared storage is needed before scaling to multiple API instances. Production trusts one reverse proxy for the intended Render topology.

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

Create a GitHub repository and push this project when ready. This setup does not push or deploy anything.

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
