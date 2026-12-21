# Gmail and Drive ingestion setup — review before activation

This project is intentionally **inactive by default**. It contains no inbox address, Drive ID, API URL, sender address, token, or trigger. Do not run `syncSubmissions`, `setupDriveFolder`, or `installFiveMinuteTrigger` until the owner has reviewed and approved the configuration.

## Mock-first verification

1. Start the local API with `DEMO_MODE=true`.
2. Sign in as the demo MIS user in the CMS, then invoke `POST /api/ingestion/mock`; it imports only the checked-in synthetic fixture and can be safely repeated.
3. Confirm the resulting submission/story is present once. No Gmail or Drive access occurs during this test.

## Authorized live setup

1. In the centralized Gmail account, create a Gmail label named `MBI_SUBMISSIONS` and a filter that applies it only to intended synthetic pilot messages.
2. Create a standalone Apps Script project at script.google.com while signed into the authorized mailbox owner account. Copy `Code.gs` and `appsscript.json`.
3. In **Project Settings → Script Properties**, set: `API_URL` (public HTTPS endpoint plus `/api/ingestion/gmail`), `INGESTION_SHARED_SECRET`, `SUBMISSION_LABEL=MBI_SUBMISSIONS`, `APPROVED_SENDERS` (comma-separated pilot senders), and `DRIVE_FOLDER_ID=CREATE_ONCE`. Optionally set `BATCH_SIZE=3` and `PROCESSED_LABEL=MBI_PROCESSED`.
4. After confirming ownership and permissions, run `setupDriveFolder` once. Record its returned/generated folder ID in Script Properties. The script creates `MBI_CMS` and a readable subfolder per submission, for example `2026-12-21 15.02.29 — April Sarmiento — MBI-a1b2c3`. The short `MBI-` suffix prevents collisions when the same sender submits more than once at the same second. Do not change sharing to public.
5. Run `syncSubmissions` manually with one labelled synthetic message. Google will request Gmail/Drive/external-request permissions; review and approve only if authorized.
6. Inspect the CMS inbox and ingestion status. If correct, run `installFiveMinuteTrigger`. To immediately stop it, run `removeTriggers`.

### Quota-safe batching

`syncSubmissions` reads a maximum of three new threads by default (never more than five). After every thread imports successfully, it adds `MBI_PROCESSED`; future runs query only `MBI_SUBMISSIONS` threads without that processed label. This avoids repeatedly reading the complete submission label. Leave the original `MBI_SUBMISSIONS` label in place as the source-audit label. If an API request fails, the thread is not marked processed and can be retried safely after the failure is resolved.

## Google Cloud and API requirements

- Apps Script uses the owner’s Apps Script authorization; no Gmail password, OAuth refresh token, or browser secret belongs in source code.
- Deploy the Express API over HTTPS. Set the same random `INGESTION_SHARED_SECRET` only in server environment variables and Apps Script Properties.
- Add reporter sender addresses to `reporter_profiles` in MongoDB before importing. The server rejects unknown senders to safe manual triage.
- The script reads only messages carrying the exact label and whose sender matches the allowlist. It never deletes, forwards, opens URLs, executes files, or processes unsupported/oversize attachments.
- Drive links in email bodies are intentionally deferred to manual review in this phase; accessible links must be validated server-side before use.

## Production migration

Replace only Script Properties (mailbox-owned script, Drive folder ID, API URL, sender list, and secret). No source-code change is needed. Use company-owned Workspace resources before production.
