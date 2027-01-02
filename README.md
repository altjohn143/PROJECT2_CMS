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

## Newsroom migration

Startup adds missing FluentPress desks and categories by slug. It preserves existing desks, category edits, stories and staff permissions. The four earlier desks remain separate. Executive and MIS Admin can assign new desks under MIS admin and map categories to the earlier desks under Story categories. Archive a category to retain existing classifications. Reassign its stories before renaming it.

Approved senders can put these optional lines at the very beginning of an email.

    Story type: Advisory
    Routing desk: sports-team
    Suggested category: Basketball
    Suggested tags: Urgent

    Game tomorrow at 6 p.m.

A reporter’s configured desk takes priority, followed by the supplied desk, a unique category desk when no desk is requested, and the original Business fallback. Categories outside the chosen desk fall back to General. Follow-ups stay on the existing story. Without a type header, new stories default to Full Story. The original submission remains available separately. Template headings append to the draft and should be edited or removed before publishing.
## Release and recovery checklist

Run the build, then run the local drill from the repository root with Chrome and mongod installed.

```sh
npm run build
node --import tsx scripts/newsroom-drill.mjs
```

The drill uses a new loopback MongoDB directory and a disposable Chrome profile. It exercises demo onboarding, the admin session list, proof and final review through local API requests, publication confirmation in Chrome, and session revocation. It exports nonempty synthetic collections except login sessions as extended JSON and checks document equality in a second database. It does not verify production snapshots, indexes, Drive files, Google identity, or email delivery. Temporary MongoDB files remain under the OS temporary directory.

### Before deployment

- Confirm the Vercel project, frontend commit, API rewrite and matching Render API release. Set production mode, disable demo mode, configure approved HTTPS origins, Google client ID, a strong session secret and the ingestion and upload integrations. Confirm the provider logs and alert destinations.
- Deploy the frontend and API together. Existing cookies without a server-side session require sign-in again. Verify Google login with an approved test identity, desk access, Drive permissions, notification delivery and logout.
- Review full-access staff and unassigned desks under MIS admin, Security and audit. Verify assignments against an authorized roster. Review historical exceptions IN-8741603 and IN-7667316 against original proofs before making any record corrections.
- For ingestion incidents, check Sync status. Flagging a retry records a request. Check sender approval and quota, then reprocess the original message with its original ID through the authorized mail integration. Confirm one linked submission and a successful job.

### Production recovery drill

1. Confirm a recent encrypted provider snapshot, retention, backup operator access and the newsroom's recovery time and data loss targets. Record snapshot identifier and UTC time. Retain independent copies of linked Drive assets under the organization’s recovery policy.
2. Restore to a separate private database with fresh credentials. Keep email, uploads, webhooks, demo mode and scheduled jobs off. Never point the drill at the live database.
3. Compare collection counts, indexes, story versions, assignment references, approvals and attachment metadata against the snapshot inventory. Remove restored sessions in the isolated copy before testing. Verify a sample of the referenced Drive assets separately.
4. Record elapsed time, gaps and sign-off. Retain production unchanged. Require an approved recovery window and rollback plan before any cutover.

## Advisory Desk

Start a new email thread with the first line `Story type: Advisory`. Editors can reserve a page, set the expected filing time in Manila time and select **Review and await full story**. The desk refreshes every minute and flags overdue items. Page reservations are planning notes. Cancellation preserves the record and stops conversion.

To file the article, reply in that thread from the original approved address. Start with `Story type: Full Story`, leave a blank line, then paste the article without quoted history. The CMS retains the story ID and editorial details, records the conversion and starts the full story at Received. Ordinary replies do not convert it. Deploy the backend and frontend and update the installed Gmail script as described in apps-script/README.md.
