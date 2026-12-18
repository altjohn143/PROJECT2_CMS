# MBI Modernized Newsroom CMS

Phase 2 internal newsroom prototype. It persists to MongoDB Atlas through Mongoose and keeps Gmail/Drive entirely simulated.

## Architecture

```
Reporter Gmail -> [Phase 3: Apps Script] -> [Phase 3: Express ingestion]
                                              | 
React + Vite CMS <-> Express REST API <-> [Phase 2: MongoDB]
```

The Express API uses Mongoose models, validated REST input, role/object checks, HTTP-only signed sessions, rate limits, security headers and explicit CORS. Google ID tokens are verified server-side against the configured OAuth client ID; only an existing active staff record can sign in.

## Run locally

1. Copy `.env.example` to `.env`; create a free MongoDB Atlas database and set `MONGODB_URI`. Generate a long `SESSION_SECRET`.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open http://localhost:5173. API runs on port 4000.

With `DEMO_MODE=true`, the first start seeds synthetic stories and four locally selectable demo users. This endpoint is absent when demo mode is disabled. For Google sign-in, create a Google OAuth web client, add the frontend origin, configure `GOOGLE_CLIENT_ID`, and provision the staff member in `users` before they can enter.

## Implemented

- Responsive staff dashboard, submission queue, story workspace, local article saving/version capture, comments, and Kanban workflow.
- MongoDB models for users, desks, simulated submissions, stories, attachments, comments, immutable revisions, notifications, activity logs and workflow events.
- Authenticated API, backend-enforced roles/workflow, persisted editing/versioning, search/filter/pagination API and notification records.
- Architecture and policy seams for future persistence/integration.

## Mocked / pending

- Browser Google Identity button, rich Tiptap editor, drag-and-drop, layout uploads and production deployment.
- The real integration must only be configured after explicit account authorization. Use a company-owned inbox/folder in production; no address belongs in committed configuration.

## Supervisor decisions needed

- Final editorial state names/transitions and each role’s approval authority.
- Desk routing, reporter allowlist ownership, retention period and final-review authority.
- Google Workspace ownership model, allowed upload types/sizes, and access/audit policy.
