# MBI Modernized Newsroom CMS

Internal newsroom CMS. It persists to MongoDB Atlas through Mongoose, supports controlled Gmail ingestion through Apps Script, and keeps Drive assets private.

## Architecture

```
Reporter Gmail -> [Phase 3: Apps Script] -> [Phase 3: Express ingestion]
                                              | 
React + Vite CMS <-> Express REST API <-> [Phase 2: MongoDB]
```

The Express API uses Mongoose models, validated REST input, role/object checks, HTTP-only signed sessions, rate limits, security headers and explicit CORS. Google ID tokens are verified server-side against the configured OAuth client ID; only an existing active staff record can sign in.

## Google staff access

Set `GOOGLE_CLIENT_ID` in the API environment and `VITE_GOOGLE_CLIENT_ID` in the frontend environment to the same Google OAuth Web Client ID. To provision the first MIS administrator without exposing a management API, set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_NAME` in the API environment, restart the API once, then remove those two bootstrap variables. Every later staff member must be provisioned by MIS with a stored role and desk assignment. Google login requests only identity information; it does not request access to individual staff Gmail accounts.

## Run locally

1. Copy `.env.example` to `.env`; create a free MongoDB Atlas database and set `MONGODB_URI`. Generate a long `SESSION_SECRET`.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open http://localhost:5173. API runs on port 4000.

With `DEMO_MODE=true`, the first start seeds synthetic stories and four locally selectable demo users. This endpoint is absent when demo mode is disabled. For Google sign-in, create a Google OAuth web client, add the frontend origin, configure `GOOGLE_CLIENT_ID`, and provision the staff member in `users` before they can enter.

For an approved real staff member, run `npm run provision:user -- staff@example.com editor business`. Roles are `editor`, `layout`, `executive`, and `admin`; demo desk slugs are `business`, `markets`, `finance`, and `enterprise`. Google login requires `DEMO_MODE=false`, `GOOGLE_CLIENT_ID`, and `VITE_GOOGLE_CLIENT_ID`.

## Implemented

- Responsive staff dashboard, submission queue, story workspace, local article saving/version capture, comments, and Kanban workflow.
- MongoDB models for users, desks, simulated submissions, stories, attachments, comments, immutable revisions, notifications, activity logs and workflow events.
- Authenticated API, backend-enforced roles/workflow, persisted editing/versioning, search/filter/pagination API and notification records.
- Architecture and policy seams for future persistence/integration.
- Phase 4 editorial workspace: Tiptap formatting controls, automatic draft saves, word count, conflict-safe version saves, article metadata and assignee controls, revision history, threaded comment storage and mention notifications.
- Server-authorized dnd-kit Kanban board, layout queue, direct controlled-Drive layout uploads, versioned layout-output references, proof decisions, executive activity CSV export, reporter allowlist management, Gmail sync status and retry-request audit records.
- Notification inbox with 30-second polling, unread badge, individual read state, and mark-all-read controls.
- Reporter feedback is stored in an idempotent email outbox with the story reference ID. No reporter email is sent until the authorized Gmail/Apps Script delivery worker is completed.

## Mocked / pending

- Production deployment and real Gmail/Drive automation require authorized service configuration. Use a company-owned inbox/folder in production; no address belongs in committed configuration.
- Reporter feedback is still queued in the email outbox until an authorized delivery worker is configured. The Gmail Apps Script and direct layout-upload bridge both require the owner-controlled setup in `apps-script/README.md`.

## Supervisor decisions needed

- Final editorial state names/transitions and each role’s approval authority.
- Desk routing, reporter allowlist ownership, retention period and final-review authority.
- Google Workspace ownership model, allowed upload types/sizes, and access/audit policy.

## Executive and MIS administrator access

The API converts existing Management accounts to Executive at startup. Executives and MIS administrators have identical full access across all desks, including staff administration, integrations, dictionary rules, editorial work, layout uploads, reports and publication. Desk selections do not restrict this role. Workflow order, active-account checks and last-administrator protections still apply.
