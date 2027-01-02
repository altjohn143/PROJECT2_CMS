# MBI CMS architecture and delivery plan

## System boundary

```
Reporter Gmail ──> labelled, allowlisted inbox ──> Apps Script ──> Express ingestion API
                                                          │                │
                                      controlled Google Drive <─────────────┤
                                                                           MongoDB
                                                                             │
Staff browser ── Google OIDC ──> React/Vite CMS ── HTTPS REST/Socket.IO ────┘
```

Apps Script is a separate Google-hosted project. It reads only explicitly labelled messages from approved senders, copies eligible attachments to a controlled Drive folder, and submits idempotent JSON to the API. It never runs inside Node, imports all unread mail, or exposes credentials to the browser.

## Data ownership and collections

| Collection | Purpose | Key/index |
|---|---|---|
| users | approved staff identity, role and desks | `googleSub` unique, email unique |
| reporter_profiles | approved email sender/byline/routing | sender email unique |
| editorial_desks | controlled desk membership/routing | slug unique |
| submissions | immutable source email metadata/body/link | Gmail `messageId` unique |
| stories / story_revisions | editable working record and immutable snapshots | story desk/stage/due-date indexes |
| attachments / layout_outputs | Drive references and safety metadata | Drive ID/checksum indexes |
| comments / workflow_events / audit_logs | collaboration and accountability | story/timestamp indexes |
| notifications / email_outbox | persisted user and reporter delivery state | recipient/state, idempotency key unique |
| ingestion_jobs / ingestion_errors | retryable operational trace | state/attempt timestamps |

MongoDB stores text and metadata only. Drive stores binary source and layout artifacts.

## Authorization matrix

| Action | Editor | Layout | Executive | MIS |
|---|---:|---:|---:|---:|
| Read assigned/permitted story | yes | approved/assigned only | all desks | all desks |
| Edit editorial text | yes | no | yes | yes |
| Editorial approval / revision request | yes | no | yes | yes |
| Upload layout proof | no | assigned only | yes | yes |
| Final approval | supervisor policy | no | yes | yes |
| Manage users, desks, sender allowlist | no | no | yes | yes |
| Integration health/retry | no | no | yes | yes |

Every rule is enforced in Express with identity, role, desk/assignment and current-state validation; hiding a UI action is never authorization.

## Workflow matrix

Executives and MIS administrators may perform every defined transition across all desks.

| From | Allowed next state | Primary actor |
|---|---|---|
| Received | Pending Desk Assignment | MIS/editor routing policy |
| Pending Desk Assignment | Desk Review | editor |
| Desk Review | Under Editing, Revision Requested, Rejected | editor |
| Under Editing | Revision Requested, Resubmitted / Under Review, Editorially Approved | editor |
| Revision Requested | Resubmitted / Under Review | ingestion/manual triage |
| Resubmitted / Under Review | Under Editing, Editorially Approved, Rejected | editor |
| Editorially Approved | Assigned to Layout | editor |
| Assigned to Layout | Layout In Progress | layout artist |
| Layout In Progress | Layout Submitted | layout artist |
| Layout Submitted | Final Review | editor/executive |
| Final Review | Ready for Publication, Revision Requested | authorized final reviewer |
| Ready for Publication | Published / Archived | expressly authorized executive workflow |

Rejected and withdrawn are terminal paths with reasons. Every transition creates a workflow event containing previous/next stage, actor, timestamp, reason and story version. Phase 1 uses a shortened visual board and demo rules only.

## Delivery plan

1. **Phase 1 — complete:** local React/Express demo, seed data and functional editorial paths.
2. **Phase 2:** Mongoose repositories, OIDC verification, session/CSRF/CORS protections, schemas, RBAC/object authorization, durable revisions/audit logs and tests.
3. **Phase 3:** mock ingestion fixtures, idempotent endpoint, Apps Script project with Script Properties, labelled/allowlisted inbox setup and Drive safety controls.
4. **Phase 4:** layout queue/proofs, approved reporter email outbox, reporting and durable notifications.
5. **Phase 5:** security tests, responsive/accessibility checks, deployment/runbooks, backup/restore and capacity review.

## Risks and prerequisites

- Supervisor must ratify the state names, final authority, desk-routing rules, retention policy and role boundaries.
- MIS must own the production Workspace inbox, Drive folder, OAuth client, API secrets and Atlas/hosting accounts.
- Real Gmail/Drive work needs explicit owner authorization and synthetic labelled test messages first.
- The free tiers are appropriate for OJT demonstration only; capacity, privacy and SLA need a production decision.
- File type/size limits, archive handling, Drive link permission failures and duplicate/reply matching require manual-review paths rather than automatic trust.
