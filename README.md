# Basil & Brass RSVP Concierge

Turns one uploaded guest list into a reliable final headcount and dietary summary for the host, within two hours, with no one chasing guests. Built from the PRD (Basil & Brass RSVP Concierge — Product Requirements Document).

**Status:** API layer complete (checkpoints C3 upload/validation, C4 state machine/allocation, C5 demo mode, plus the live email loop wiring for C6). Front end (C7) is a placeholder page.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 64 tests: rules, validation, parser, end-to-end engine
```

With no `.env.local`, the app runs on an **in-memory store** with the **rule-based parser** — enough to run the whole demo. Copy `.env.example` to `.env.local` to connect real services. `.env.local` is git-ignored; never commit keys.

## How it works

A rule-driven state machine with exactly one AI step (reading a guest's reply). The model fills named fields with verbatim evidence; **code decides everything**.

| Area | File |
|---|---|
| Upload validation (PRD 6.5, R18) | `src/lib/rules/validation.ts` |
| Guest state machine + "code decides" (6.1, 7.4) | `src/lib/rules/stateMachine.ts` |
| Seat allocation (6.3, R7–R8) | `src/lib/rules/allocate.ts` |
| Reminder timing (6.2, R2) | `src/lib/rules/schedule.ts` |
| Final report (6.4, R14–R15) | `src/lib/rules/report.ts` |
| Reply parser: Claude Haiku 5.5 → Gemini → rules, via Cloudflare AI Gateway when set (7.2) | `src/lib/parse/` |
| Email templates + mailers (Resend / demo outbox) | `src/lib/email/` |
| Outbox: enqueue → re-check send rule → send (8.2, R17) | `src/lib/engine/outbox.ts` |
| Inbound: match → parse → decide | `src/lib/engine/inbound.ts` |
| Close: allocate, waitlist, escalations, report | `src/lib/engine/close.ts` |
| Per-minute tick | `src/lib/engine/tick.ts` |
| Store: Supabase (live) / memory (dev, demo, tests) | `src/lib/store/` |
| Database schema, RLS, pg_cron | `supabase/migrations/0001_init.sql` |

Safety properties enforced in code and tested: no email to declined/opted-out guests; max 2 reminders and 1 clarification; headcount never above capacity; only roster guests and the host are ever emailed (never the caterer); demo events can never reach Resend; every subject starts `[EV-xx]`; close runs exactly once.

## API

Auth: when Supabase is configured, host routes need `Authorization: Bearer <Supabase access token>` (magic-link session). Without Supabase, a local dev user is used. Demo routes need no sign-in.

| Route | Method | What it does |
|---|---|---|
| `/api/upload` | POST multipart `file` | Validates the Excel template; returns `{event_draft_id, errors[], warnings[], roster_preview, timeline_preview}`. Sends no guest email. Emails the host what is wrong if the file is invalid. |
| `/api/events` | GET | The host's events (owner: all) for the Events home. |
| `/api/events/:id` | GET | Live dashboard state: counts, guests, timeline, activity feed with parse evidence, dietary, report, banners. Poll every 5s. |
| `/api/events/:id/confirm` | POST `{acknowledge_warnings}` | Host's one click. Sets t₀, queues invites. |
| `/api/events/:id/cancel` | POST | Cancels a draft or running event; queued emails are blocked. |
| `/api/events/:id/report` | GET | The final report as plain text (Copy for caterer). |
| `/api/events/:id/turnout` | POST `{actual_attendance}` | Records actual attendance after the event. |
| `/api/parses/:id/correct` | POST `{fields, note}` | "Correct this" on a parsed reply; stored and applied by the same rules. |
| `/api/inbound` | POST | Resend webhook. Verifies the Svix signature, dedupes, returns 200 fast, processes after the response. |
| `/api/tick` | POST | pg_cron every minute. Needs `Authorization: Bearer $CRON_SECRET`. Reminders, queued replies, close, housekeeping. |
| `/api/health` | GET `?deep=1` | Service status for database, email, model, gateway, tracing (checkpoint C2). Never returns keys. |
| `/api/metrics` | GET | Owner: spend, budget, accuracy vs turnout, override rate, kill-criterion counters, stalled ticks. |
| `/api/admin/pause` | GET / POST `{paused, reason}` | Owner: global pause of all sending. |
| `/api/rules` | GET | R1–R18 in plain words, parser model and prompt version. |
| `/api/demo/start` | POST | Creates EV-DEMO (12 guests, 3 VIPs, capacity 14, gap 1 min, window 3 min) via the real validation. |
| `/api/demo/:id/tick` | POST `{skip}` | Demo clock: tick now, or skip to the next reminder/close. |
| `/api/demo/:id/reply` | POST `{guest_id, text, from?}` | Reply as a guest; runs the real inbound path. `from` simulates an unknown sender. |
| `/api/demo/:id/outbox` | GET `?guest_id=` | Demo outbox / guest inbox (bodies rebuilt from templates). |
| `/api/demo/:id/reset` | POST | Deletes the demo event. |

The template for hosts is served at `/BasilBrass_Input_Template.xlsx`.

## Deploy on Vercel (shareable link)

1. **Supabase** (one project for test, one for live): run `supabase/migrations/0001_init.sql` in the SQL editor. Enable `pg_cron` and `pg_net`. Turn on email (magic link) auth.
2. **Vercel**: import the GitHub repo, add every variable from `.env.example` in Project → Settings → Environment Variables. The in-memory store does **not** work on Vercel (many short-lived instances), so Supabase is required there, even for the demo.
3. **Scheduler**: Vercel Hobby cron runs only daily, so the per-minute tick comes from Supabase. Uncomment and run the `cron.schedule(...)` block at the bottom of the migration with your Vercel URL and `CRON_SECRET`.
4. **Resend**: verify the sending domain, set the inbound webhook to `https://<your-app>/api/inbound`, copy the signing secret to `RESEND_WEBHOOK_SECRET`. A paid plan is needed for live events (free tier caps at 100/day, inbound counted).
5. **Cloudflare AI Gateway** (replaces Portkey, which would not load): create a gateway, put the account and gateway IDs in `CF_AIG_ACCOUNT_ID` / `CF_AIG_GATEWAY_ID`, and a run-only gateway token in `CF_AIG_TOKEN` (gateways are authenticated by default). Provider keys stay in this app; the gateway adds logging, caching and retries. The daily budget cap is enforced in code (`DAILY_LLM_BUDGET_INR`).
6. **Langfuse**: create a project and put its keys in `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`. Traces go to the OpenTelemetry endpoint (`/api/public/otel/v1/traces`); the old ingestion API was shut down on 2026-11-16.
7. Check `https://<your-app>/api/health?deep=1`.

## Things to verify at setup (from the PRD's "re-check at setup" notes)

- Resend inbound: the body-fetch endpoint (`GET /emails/receiving/:id`) and webhook field names are read defensively in `src/lib/email/inbound.ts`; confirm against current docs.
- Gemini model ids get retired for new accounts (2.5 Flash already is); set `GEMINI_MODEL` if 3.8 Flash goes the same way.
- Rate cards in `src/lib/parse/llm.ts` and the per-email cost in `src/lib/engine/outbox.ts` are approximate.

## Deliberate choices beyond the PRD text

- **Parse cap is 3 per guest, not 2.** The PRD's worst case is 2 (reply + clarification), but R11 lets an accepted guest change their answer. A 4th reply is flagged for the host instead of pausing the whole event.
- **Invalid-upload email** goes to the file's host email only for signed-in users.
