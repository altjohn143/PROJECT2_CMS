# Codex Master Prompt — MBI Modernized Newsroom CMS

## 1. Project objective

Act as a senior full-stack engineer and help our OJT development team build a modern, secure, responsive newsroom Content Management System (CMS) for Malaya Business Insights (MBI).

The company wants to modernize its previous CMS, FluentPress. Use the existing system only as a functional reference: its article workflow, user roles, desk assignment, comments, notifications, Kanban task routing, revision handling, and editorial controls. Do **not** rebuild the old WordPress/PHP architecture or copy its proprietary UI or code. Create an original, modern application.

Reference repository (private; access only if authorized): https://github.com/jhrmsf/mbi-fluentpress-core

Build an independent application, not an extension to WordPress, FluentBoards, or Gutenberg. Do not modify the reference repository. Before writing code, inspect the current workspace, identify any existing project files and avoid overwriting unrelated work. Propose a sensible implementation plan, then implement the phases below.

## 2. Central requirement: reporters never need to log in to the CMS

Reporters will continue using the familiar Gmail mobile app or Gmail website. They submit news scoops, articles, photographs, clips, documents, ZIP files, or Google Drive links to a centralized email inbox.

**Temporary development inbox:** johnmatthewolano4@gmail.com

This is a temporary testing account, not a permanent production newsroom inbox. Make the address configurable through private development configuration and Google Apps Script Script Properties. Do not embed the real email in public source code, production defaults, browser bundles, or committed example files. Use placeholders in example configuration, and display the configured address only to authorized staff where required.

Use a dedicated Gmail label/filter (e.g. MBI_SUBMISSIONS) for test submissions rather than importing all personal emails in the inbox. Prefer a reporter allowlist combined with a designated label or recognizable subject prefix during the pilot. Test with synthetic articles and dummy files only. Do not read, forward, expose, import, or delete unrelated personal messages. The owner must explicitly authorize Apps Script to access the inbox and Drive. Never request their Google password, recovery codes, or private credentials.

For the production rollout, the MIS team must be able to replace the inbox and the Drive folder with company-owned Google Workspace resources without a code rewrite. Reporters use their own Gmail accounts and do not share passwords or install a separate application. Editors, layout artists, management and MIS are CMS users.

## 3. Required modern technology stack

- Frontend: React, Vite, TypeScript, React Router.
- UI: Tailwind CSS and shadcn/ui; responsive desktop-first layout with mobile breakpoints.
- Backend: Node.js, Express.js, TypeScript, REST API.
- Database: MongoDB Atlas with Mongoose. Use the free tier during prototype development.
- Email automation: Google Apps Script with GmailApp, ScriptApp, and UrlFetchApp.
- File storage: Google Drive, using Apps Script DriveApp and/or the Google Drive API where appropriate. Store references and metadata rather than large media blobs in MongoDB.
- Article editor: Tiptap open-source core and free extensions.
- Kanban workflow: dnd-kit and server-authorized workflow transitions.
- Authentication: Google OAuth/OpenID Connect for staff login; role-based authorization on the backend. The CMS should not request access to each staff member's Gmail inbox.
- Notifications: Socket.IO only when needed; persist notification records and offer polling as a reliable fallback.
- Progressive Web App: one responsive web application that may optionally be installed on supported desktop and mobile devices. Do not cache confidential articles or authentication data for offline availability by default.
- Version control: Git and a separate authorized GitHub repository.
- Deployment: Cloudflare Pages for the Vite frontend, Render for the Express API, and MongoDB Atlas for the database. Prefer no-cost services for the prototype and document their limits.
- Developer tools: VS Code, npm, ESLint, Prettier, and automated tests.

Astro may be evaluated later for a separate public-facing news website. It is not required for the internal CMS. Do not add unnecessary frameworks or paid dependencies.

## 4. Target system architecture

    Reporter Gmail (app or web)
        |
        v
    Centralized Gmail inbox
        |
        v
    Google Apps Script (scheduled ingestion)
        |                      |
        |                      v
        |                Company-controlled Drive storage
        |                      |
        v                      v
    Authenticated Express ingestion API
        |
        +--> MongoDB (records, article text, metadata, workflow)
        |
        v
    React + Vite CMS / PWA
        |
        +--> Editors
        +--> Layout artists
        +--> Management
        +--> MIS administrators

Editorial feedback and revision requests travel back to the reporter through Gmail. Reports and draft newspaper outputs remain internal; publication is not automatic.

## 5. User roles and authorization

### Reporters (external users)
- Submit articles in the email body or as attachments (e.g., TXT, DOCX, PDF).
- Attach photos, videos, audio, supporting documents and archives, or include accessible Google Drive links.
- Receive submission acknowledgments and editorial feedback by email.
- Submit revised articles as email replies; preserve linkage where possible and route ambiguous replies to manual review.
- No CMS login, app installation, or access to internal workflow.

### Editors
- See incoming submissions and their assigned editorial desks.
- View original email information, attachments and current story version.
- Create and edit stories in Tiptap, with autosave and revision history.
- Assign desk/category, labels, priority, editor, layout artist and deadline as permitted.
- Approve, reject, request revisions, comment and move stories through allowed workflow transitions.
- Request reporter revisions via email and track delivery state.

### Layout artists
- View assigned, editorially approved stories and approved media.
- Download source articles and assets; optionally export a simple text/HTML content package.
- Prepare print layouts using existing desktop publishing software.
- Upload layout proofs or final files to controlled Drive storage and submit them for approval.
- Cannot silently edit approved story text or bypass editorial approval.

### Management
- Monitor submissions, deadlines, desk workloads and publication readiness.
- Access authorized reports and approve final versions according to company policy.
- Review audit trails as appropriate; do not grant unrestricted MIS permissions by default.

### MIS administrators
- Provision approved users, manage roles, desks, workflow settings, and sender allowlists.
- Configure ingestion status, inspect operational error logs, retry failed jobs, and monitor capacity.
- Manage authorized integrations, account ownership, backups and deployment.
- Restrict sensitive configuration to administrators. No secrets visible in the frontend.

Implement server-side role and object-level authorization. Every API operation must check user identity, permitted role, permitted desk/assignment and appropriate story state, as applicable. UI hiding is not a security control. Use least-privilege permissions.

## 6. Editorial workflow

Suggested states; confirm names and transitions with the supervisor before production.

1. Received
2. Pending Desk Assignment
3. Desk Review
4. Under Editing
5. Revision Requested
6. Resubmitted / Under Review
7. Editorially Approved
8. Assigned to Layout
9. Layout In Progress
10. Layout Submitted
11. Final Review
12. Ready for Publication
13. Published / Archived

Rejected or withdrawn stories are separate terminal paths with reasons. A revision request returns to the reporter via email; a corrected submission links to the existing story when determinable. The MIS administrator can resolve duplicate or unmatched submissions without deleting source evidence.

Retain meaningful FluentPress concepts: story records, editorial desks, Kanban cards, comments, revision history, notifications, and role-specific views. Do not automatically publish externally. Publishing to a public site is an optional future integration requiring explicit authorization.

Use per-role transition rules and maintain a history of every transition, actor, timestamp, reason, and story version. Validate transitions (including drag-and-drop) on the server.

## 7. Gmail and Apps Script integration

Place integration scripts in a separate repository folder (e.g. apps-script/), with a setup README and an example configuration with placeholders.

Implementation outline:
1. Authorize Apps Script using the temporary account; configure an explicit submission label and approved sender list.
2. Use a time-driven trigger (start with a 5-minute interval; make configurable) to retrieve only labeled, eligible messages.
3. Process each Gmail message individually, including new replies in existing threads. Extract message ID, thread ID, sender display name/email, subject, date, plain text and optionally safe HTML.
4. Distinguish inline email images/signature assets from genuine attachments where possible.
5. Store authorized attachments in a scoped Drive folder; detect Drive links and validate file IDs and access permissions. Do not make them publicly accessible. Flag inaccessible links for manual review rather than failing the entire story silently.
6. Send a structured JSON payload with article text, file references and metadata to the authenticated Express API via HTTPS. Store API credentials only in script properties or backend secret management; never expose them in frontend code or logs.
7. Write the submission record idempotently using a unique Gmail message ID; associate file uploads with stable per-message/attachment identifiers to avoid duplicate file copies after retries. Preserve original source metadata.
8. Only mark a message as processed after accepted persistence; record failures with retry/backoff, a maximum attempt policy and safe manual recovery. Continue to process other messages.
9. Acknowledge successful receipt and optionally relay editor-approved feedback to the reporter via Gmail. Use an idempotent outbound outbox so retries do not send duplicates; log delivery status.
10. Handle Drive file links, multi-attachment emails, quoted reply history, incomplete messages and revised submissions. Queue suspicious or ambiguous messages for staff review.

Do not process every unread message or assume Gmail labels alone prove an approved sender. Filter authorized senders and test labels. Do not automatically open external arbitrary URLs, execute macros, unpack untrusted archives or render unsanitized HTML. Validate file types and sizes; flag unsupported files for manual review.

Keep Apps Script outside the Node runtime: it executes in Google's environment. Document precisely how to create the script, configure properties, grant account permissions, install/remove triggers and run manual tests. Build a mock ingestion mode first, requiring neither actual Gmail access nor OAuth credentials.

## 8. Data model

Design collections and indexes for at least:

- users: identity provider subject, name, email, role, departments/desks, active status
- reporter_profiles: approved sender email, name/byline, desk mapping, active status
- editorial_desks: name, slug, permitted users, optional routing rules
- submissions: source message ID (unique), thread ID, sender, subject/body, received date, source type, processing status and linked story ID
- stories: headline, slug, summary, body, desk, reporter/byline, editorial stage, priority, due date, assignees, current version and record timestamps
- story_revisions: immutable revision history, editor, timestamp, version content or structured change record
- attachments: story/submission reference, Drive ID, original name, MIME type, bytes, kind, checksum where practical, access status and timestamps
- comments: story, author, content, optional parent, timestamps and edit metadata
- layout_outputs: story or edition, proof/final Drive references, creator, status and approvals
- workflow_events: previous/next stage, actor, timestamp, reason
- notifications: recipients, event type, read state and reference
- ingestion_jobs / ingestion_errors: job state, attempts, last successful sync, safe diagnostic details
- email_outbox: recipient, related submission/story, approved template, idempotency key, send state
- audit_logs: actor, action, target, timestamp; redact tokens and sensitive payloads.

MongoDB holds text content and structured records, not binary media. Google Drive holds original documents, photos, audio, videos and layout files. Use document references, pagination, unique constraints where needed, indexes, consistent timestamps, and controlled data retention.

## 9. Interface and experience

Create a distinct, modern newsroom design: clean typography, generous spacing, a neutral professional palette with restrained brand accents, accessible contrast, clearly labeled controls. No decorative filler. Accessible keyboard navigation and mobile-friendly layouts.

Suggested screens:
- Staff Google sign-in and access-denied page
- Dashboard with actionable metrics: submissions pending, reviews, layouts due, ready for publication
- Inbox/submissions list (search, filter by desk/status/date, sort, pagination)
- Story detail with original email, author/byline, attachment previews or downloads, editor, status, timeline and comments
- Tiptap editorial editor with save state and revision viewer
- Kanban workflow board with permitted drag-and-drop transitions
- Layout queue with approved article text, media list, proof uploads and final approval status
- Notifications
- Management reporting
- MIS user/role/desk management, ingestion health and retry controls

Use sample data for demo mode. Make interactions genuinely functional against the backend; clearly identify features that are mock-only or not yet configured. Do not use public news or company confidential files in seed data.

## 10. Security, privacy and reliability

- Google identity login: validate identity tokens on backend, issuer/audience/expiry, verified email, and an approved staff record. Never grant roles based on client-provided fields.
- Issue secure, appropriately scoped sessions; protect cookie-based requests from CSRF where needed. Configure CORS for explicit approved origins and HTTPS in deployment.
- Validate all inputs with a suitable schema library, sanitize article HTML, prevent injection, rate-limit authentication and ingestion, protect routes and downloads, and implement safe file preview.
- Use dedicated credentials for ingestion with narrowly scoped access; verify requests and reject replay or malformed payloads. Use environment variables for backend configuration and Script Properties for script configuration.
- Never commit real secrets, OAuth refresh tokens, service account keys, production URLs containing tokens or personal data. Include .env.example with placeholders and .gitignore rules.
- Validate Drive permissions; do not expose private newsroom assets through public sharing links. Respect least privilege and use company ownership or authorized storage.
- Provide concurrency-safe saves, idempotent ingestion, backups, version history and conflict handling.
- Preserve the original message and source attachments without overwriting them. Never delete inbox messages automatically.
- Show sync errors and missing files clearly; log metadata without unnecessary article content or credentials.
- Do not connect real company data, change production permissions, or deploy publicly without the team's authorization.

## 11. Implementation phases and deliverables

### Phase 0: Plan
Inspect the workspace and prepare a concise project overview, architecture diagram, data model, permissions matrix, state-transition matrix, risks, dependencies and implementation plan. Identify assumptions needing supervisor confirmation.

### Phase 1: Functional prototype
Create frontend and backend structure, seed synthetic newsroom data, implement the responsive staff dashboard, internal roles, submission list, story detail, basic article editor, and Kanban board. Use mock authentication only in explicit local demo mode, never production.

### Phase 2: Persistence and security
Connect MongoDB, implement validated API routes, secure authentication, RBAC, story assignments, version history, activity logs, and workflow transitions. Verify failures with automated tests.

### Phase 3: Email and media integration
Implement ingestion endpoint, mock Gmail message fixtures, idempotency tests, and separate Apps Script integration. Clearly document temporary inbox setup and the production migration steps. Ask for authorization before using real account data. Test with designated synthetic submissions only.

### Phase 4: Layout and feedback
Implement layout queue, controlled file references, proof submission, final approval, reporter revision notifications, and reporting. Implement retries and notifications without duplicate messages.

### Phase 5: Hardening and deployment
Add automated unit and integration tests; run lint, type checks and production builds; verify responsive layouts and access boundaries. Document deployment on Cloudflare Pages, Render and MongoDB Atlas, including environment variables, backup/restore and operational monitoring. Verify third-party limits and pricing in current official documentation. Free tiers are for OJT demonstration, not guaranteed production capacity or SLA.

Provide a README with prerequisites, clean setup, run instructions, ports, mock test accounts, environment variable names, Apps Script setup, integration tests, and deployment instructions. Include an explicit list of implemented, mocked and pending features. Commit only to the new authorized project repository when requested.

## 12. Acceptance criteria

- A permitted reporter can submit a dummy email containing an article and multiple attachments/Drive links; it appears in the CMS exactly once after synchronization.
- The same Gmail message and repeated retries do not create duplicate stories or file copies.
- Unrelated personal emails and unapproved senders are not imported.
- A revised email can be linked to the correct story or held for manual triage.
- Editors can edit and save article versions without losing the original submission.
- A layout artist sees only authorized approved/assigned material and can submit a proof.
- Invalid role/desk access and unauthorized state transitions are blocked by the backend.
- A staff member cannot modify other users' roles or read unauthorized stories through direct API requests.
- An editor can request a revision; feedback is delivered to the approved reporter once and tracked.
- Missing Drive permissions or an interrupted API sync produce useful errors and can be safely retried.
- All credentials are configurable and never embedded in frontend bundles or committed source.
- The application runs locally in demo mode with no paid services; a free-tier deployment is documented.
- The temporary test inbox can be replaced with a company-owned inbox without modifying the core source.
- Type checks, lint, unit tests, integration tests and production build pass, or their exact failures are documented honestly.

Begin by describing the architecture and implementation plan, then create Phase 1 in the current workspace. Keep the project maintainable and appropriate for a student development team handing the system over to MIS. Prefer simple, working components over unnecessary complexity, and clearly identify any decisions or limitations that need supervisor approval.
