# ExamFlow — Approved Plan

Approved by the project owner on 2026-11-24 (Phase 0, "approve defaults").
This file is the reference for every later phase. Changes to stack, scope or data model need
the owner's approval and are recorded in the decision log at the bottom.

## Phases

| Phase | Scope                                                         | Status              |
| ----- | ------------------------------------------------------------- | ------------------- |
| 0     | Plan: folder structure, ERD, routes, assumptions              | ✅ approved         |
| 1     | Scaffold, DB schema, auth, RBAC, layout, seed                 | ✅ approved, merged |
| 2     | Question bank + CSV/XLSX import/export                        | ✅ approved, merged |
| 3     | Exam builder, scheduling, assignment                          | ✅ approved, merged |
| 4     | Exam-taking engine (timer, autosave, resume, auto-submit)     | ✅ approved, merged |
| 5     | Grading engine, results, manual grading queue                 | ✅ approved, merged |
| 6     | Analytics, exports, email notifications, admin dashboard      | ✅ approved, merged |
| 7     | Hardening: security review, performance, accessibility, tests | ✅ approved, merged |
| 8     | Deploy to Vercel, smoke-test production, docs                 | ✅ approved, merged |
| 9     | Branding: logo, display font, area colours, dark mode         | ✅ approved, merged |
| 10    | Question pictures: upload, exam display, access control       | ✅ approved, merged |
| 11    | Simple flow: classes, batches, exam questions, answer photos  | ✅ approved, merged |

Every phase ends with: format, lint, typecheck, unit tests, production build, a commit on
branch `phase-N-…`, a summary, and a stop for approval (merge to `main` after approval).

## Stack

Next.js 16 (App Router, Turbopack, Cache Components, `proxy.ts`), React 19, TypeScript strict ·
Tailwind v4, shadcn/ui (Radix, "nova" preset) · Neon Postgres + Prisma 7 (`@prisma/adapter-neon`) ·
Auth.js v5 credentials + JWT, argon2id (`@node-rs/argon2`) · Zod 4, React Hook Form ·
Nodemailer (Gmail SMTP) / Resend ·
papaparse, exceljs, `@react-pdf/renderer` · Recharts (lazy) · Vitest, Playwright + axe ·
ESLint 9 flat config, Prettier, GitHub Actions CI · Vercel (Hobby).

## Owner decisions (Phase 0 questions, defaults accepted)

1. **Database:** a separate Neon project `online-quiz-dev` (region ap-southeast-1) for development
   and tests, created via the Neon connector. Production uses a Neon database from the Vercel
   Marketplace, provisioned in Phase 8.
2. **Email:** Resend if a verifiable domain is available; otherwise Nodemailer + Gmail app password.
   Development uses `EMAIL_PROVIDER=console`. _Decided 2026-11-25: no domain, so Gmail with an
   App Password (`EMAIL_PROVIDER=smtp`), locally and in production._
3. **Vercel plan:** Hobby. Cron runs once a day; "exam starting soon" becomes a next-24-hours digest.
4. **Auth library:** keep Auth.js v5; verification, reset and rate limiting are built in-house.
5. **Rate limiting:** Postgres table (`RateLimitBucket`), no extra service.

## Architecture rules

- Server Components by default; client components only for interactivity.
- `proxy.ts` = optimistic redirects. Authorisation = `requireRole/requireUser` in pages and
  `authorizeRequest` in Server Actions / Route Handlers, always re-reading the user from the DB.
- Ownership is enforced inside queries (`where: { id, createdById: me }`).
- Grading and answer keys never leave the server. Student DTOs are whitelist-serialised.
- Correctness never depends on cron: expired attempts are finalised lazily on read/submit;
  the daily cron is only a backup.

## Folder structure

```
docs/            thesis notes, ERD (erd.mmd), this plan
e2e/             Playwright specs (Phase 7)
prisma/          schema.prisma, migrations/, seed.ts
src/app/         (public)/ auth pages · (dashboard)/ admin|teacher|student|profile · (exam)/attempt (Phase 4) · api/
src/features/    one folder per domain: actions.ts, queries.ts, components/
src/components/  ui/ (shadcn), layout/, forms/, shared widgets
src/lib/         auth/, rbac/, server/, email/, validation/, domain/ (pure grading/timing/shuffle/analytics)
src/proxy.ts     optimistic route protection
```

## Route map

Public: `/`, `/login`, `/register` (students only), `/verify-email`, `/forgot-password`, `/reset-password`.

| Area    | Routes                                                                                                                                                                                                                                                |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin   | `/admin`, `/admin/users` (+`/new`, `/[id]`), `/admin/subjects` (+`/[id]`), `/admin/groups` (+`/new`, `/[id]`), `/admin/reports`, `/admin/exams/[id]` (+`/analytics`, `/results/[attemptId]`; read-only), `/admin/audit-log`, `/admin/settings`        |
| Teacher | `/teacher`, `/teacher/banks`, `/teacher/questions` (+`/new`, `/[id]/edit`, `/import`), `/teacher/groups`, `/teacher/exams` (+`/new`, `/[id]`, `/[id]/edit`, `/[id]/assign`, `/[id]/results` (+`/[attemptId]`), `/[id]/analytics`), `/teacher/grading` |
| Student | `/student`, `/student/exams/[id]` (lobby), `/attempt/[attemptId]`, `/student/results` (+`/[attemptId]`)                                                                                                                                               |
| Shared  | `/notifications`, `/profile`, `/dashboard` (redirects to role home)                                                                                                                                                                                   |

API route handlers: `/api/auth/[...nextauth]`, `/api/attempts/[id]/{answers,events,submit,state}`,
`/api/questions/{import,export,template}`, `/api/exams/[id]/results/export`,
`/api/exams/[id]/analytics/export`, `/api/results/[attemptId]/pdf`, `/api/cron/daily`, `/api/health`.
All other mutations are Server Actions.

## RBAC matrix

| Capability                                                      | Admin    | Teacher                                 | Student                 |
| --------------------------------------------------------------- | -------- | --------------------------------------- | ----------------------- |
| Users, roles, subjects, teacher assignment, settings, audit log | ✅       | –                                       | –                       |
| Groups/classes                                                  | ✅ all   | ✅ own                                  | –                       |
| Question banks                                                  | read all | ✅ own + reuse SHARED in their subjects | –                       |
| Exams: build, schedule, assign                                  | read all | ✅ own, in assigned subjects            | –                       |
| Results, analytics, exports                                     | ✅ all   | ✅ own exams                            | own results, per policy |
| Manual grading                                                  | –        | ✅ own exams                            | –                       |
| Take exams                                                      | –        | –                                       | ✅ assigned only        |

Implemented as `PERMISSIONS` in `src/lib/rbac/permissions.ts`.

## Grading rules (Phase 5)

Implemented by the pure engine `src/lib/domain/grading.ts` (unit-tested); `src/features/grading/`
only loads and stores. Penalty = exam `negativeMarkPercent` × question marks, rounded half up to
the hundredth. Blank answers always score 0 and are never penalised.

| Type                            | Full marks when                                                                           | Non-blank wrong |
| ------------------------------- | ----------------------------------------------------------------------------------------- | --------------- |
| Single choice / True-False      | exactly the correct option is selected                                                    | −penalty        |
| Multiple choice, all-or-nothing | selected set = correct set                                                                | −penalty        |
| Multiple choice, partial        | `max(0, c/C − w/W) × marks` (rounded half up); if 0 → wrong                               | −penalty        |
| Short answer                    | normalised (trim, collapse spaces, NFKC, case-fold unless case-sensitive) ∈ accepted list | −penalty        |
| Numeric                         | `abs(x − answer) ≤ tolerance`, compared exactly (BigInt decimals, never floats)           | −penalty        |
| Essay                           | AI (Written + MCQ exams) or teacher, 0..marks; PROVISIONAL until then                     | –               |

- Total floored at 0. Arithmetic in integer hundredths. Pass = total ≥ pass mark.
- Typed numbers: spaces ignored; commas grouping digits in threes are thousands separators
  (`1,500`); otherwise a single comma is a decimal point (`3,14`); anything else is wrong.
- Teachers may override any answer with 0..marks plus feedback (MANUAL); "use automatic grade"
  hands it back. Re-grading recomputes everything except MANUAL answers, so it is idempotent.
- Result counts: correct = full marks; incorrect = answered with ≤ 0 marks; partial answers are
  neither (shown per question); essays awaiting a teacher count as pending.
- Grading runs right after an attempt closes, in its own transaction (a grading error can never
  block a submission); any closed attempt without a result is graded when results are viewed.
- Analytics (`src/lib/domain/analytics.ts`): difficulty p = mean of each student's item score
  as a share of its marks, clamped to 0..1 (a penalised answer counts as 0); discrimination
  D = p(top 27%) − p(bottom 27%), ranking the students who received the item by total %;
  "insufficient data" below 10 graded answers; essays awaiting a teacher are left out. Bands:
  p ≥ 0.8 easy, < 0.3 hard; D ≥ 0.4 very good, ≥ 0.3 good, ≥ 0.2 fair, below that poor (Ebel).

## Assumptions

1. One role per user. Public sign-up creates students; admins create teachers/admins and can
   disable sign-up. Email verification is required before first login. Demo accounts use `*.test`.
2. Teachers own what they create; SHARED banks are reusable within a subject; admins read all.
3. Exams: DRAFT → PUBLISHED → ARCHIVED; upcoming/open/closed derive from the window. Questions
   and marks lock once attempts exist; questions are snapshotted into the exam at publish.
4. Random rules draw from a pool fixed at publish; each attempt samples with its own seed;
   every pick in a rule has equal marks.
5. Deadline = min(startedAt + duration, endsAt); late starters get the remainder (lobby warns);
   saves later than deadline + 5 s are rejected.
6. Results visibility IMMEDIATE | AFTER_CLOSE | MANUAL (teachers can release early or hide
   again); review NONE | RESPONSES. Students never see correct or model answers (Phase 28; FULL is
   an old stored value that now means RESPONSES). Class stats use each student's
   best attempt.
7. Negative marking per exam (% of question marks), off by default; totals never below 0.
8. Times stored in UTC, shown in the viewer's timezone; emails use the system timezone setting.
9. Imports ≤ 2 MB / 1,000 rows; per-row errors; valid rows imported in one transaction.
10. Passwords 8–128 characters, no composition rules. English UI. Essays included in the MVP.
11. Working name "ExamFlow" (`src/lib/config.ts`).

## Decision log

| Date       | Decision                                                                                                                                              | Why                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-24 | Keep **Cache Components** (Next 16.4 default)                                                                                                         | Future default; per-segment `loading.tsx` + Suspense gives streaming dashboards.                                                          |
| 2026-11-24 | CSP via headers with `script-src 'unsafe-inline'` (no nonces)                                                                                         | Nonce CSP is incompatible with partial prerendering; all other directives locked down.                                                    |
| 2026-11-24 | Pin **Prisma 7.10.1**                                                                                                                                 | npm `latest` tag pointed at a Prisma 8 release candidate.                                                                                 |
| 2026-11-24 | Env names `DATABASE_URL` (pooled) / `DATABASE_URL_UNPOOLED` (direct)                                                                                  | Match what the Vercel Neon integration injects.                                                                                           |
| 2026-11-24 | Email verification and password reset require a button press (POST)                                                                                   | Mail scanners pre-fetching links cannot consume tokens.                                                                                   |
| 2026-11-24 | `sessionVersion` on User                                                                                                                              | Lets role changes, suspension and password changes revoke JWT sessions immediately.                                                       |
| 2026-11-24 | `activeLock` + unique index for one active attempt                                                                                                    | Schema-native (no raw partial index), enforced by Postgres.                                                                               |
| 2026-11-24 | Teachers may add topics to subjects they teach (editor + import)                                                                                      | Topic tags must be quick to create; admins still own subjects. _(Assumption, Phase 2)_                                                    |
| 2026-11-24 | Questions used in an exam are archived, not deleted                                                                                                   | Keeps historical results and analytics intact.                                                                                            |
| 2026-11-24 | Copying questions only within the same subject                                                                                                        | Topics belong to a subject; avoids orphaned topic links.                                                                                  |
| 2026-11-24 | Import is two stateless requests (validate → commit re-parses the file)                                                                               | No file storage on Vercel; what is imported is exactly what was shown.                                                                    |
| 2026-11-24 | One spreadsheet format for import, export and template                                                                                                | Exported files round-trip; seed data uses the same parser.                                                                                |
| 2026-11-24 | CSV export neutralises formula injection; XLSX writes text cells                                                                                      | OWASP CSV-injection guidance.                                                                                                             |
| 2026-11-24 | Route handlers that mutate check Origin / Sec-Fetch-Site                                                                                              | Server Actions get CSRF checks from Next.js; route handlers do not.                                                                       |
| 2026-11-24 | `logging.serverFunctions: false`                                                                                                                      | The dev server otherwise logs Server Action arguments, including login passwords.                                                         |
| 2026-11-24 | npm audit: 9 findings in CLI/tooling deps (Prisma config, shadcn CLI, exceljs→uuid)                                                                   | None reachable at runtime; re-assess in Phase 7.                                                                                          |
| 2026-11-24 | Random-rule pools are disjoint; the most specific rule claims questions first                                                                         | A question can appear at most once per attempt; "2 hard SQL" is not starved by "5 SQL".                                                   |
| 2026-11-24 | Exam window must be at least as long as the duration                                                                                                  | Otherwise the duration is meaningless; late starters still get only the remaining window.                                                 |
| 2026-11-24 | After the first attempt only title, instructions, end time (extend), attempts (increase) and result settings may change                               | Nothing that changes a grade or shortens anyone's time can be edited mid-exam.                                                            |
| 2026-11-24 | Unpublish allowed until the first attempt; it discards pools and snapshots                                                                            | Lets teachers fix mistakes without ever changing an exam someone has seen.                                                                |
| 2026-11-24 | Exam subject is fixed at creation                                                                                                                     | Question pools and topics are per subject.                                                                                                |
| 2026-11-24 | Teachers manage their own classes; classes of a subject they teach are also assignable                                                                | Admin class management arrives with the admin area (Phase 6). _(Assumption, Phase 3)_                                                     |
| 2026-11-24 | Publish/unpublish logic takes the DB client as a parameter                                                                                            | The Server Action and the seed share exactly the same code.                                                                               |
| 2026-11-24 | Each attempt's layout (question order, rule picks, option order) is stored as Answer rows when it starts                                              | Resume, grading and review all read one fixed layout; the seed is kept for audit.                                                         |
| 2026-11-24 | Seeded PRNG: mulberry32, with FNV-1a sub-seeds per question                                                                                           | Reproducible shuffles; one question's option order never depends on another's.                                                            |
| 2026-11-24 | Students see opaque per-attempt option keys (`k0`, `k1`, …), never option ids                                                                         | Ids are time-ordered or numbered; sorting them would reveal the authoring order and undo the shuffle.                                     |
| 2026-11-24 | Saves and submission lock the Attempt row (`SELECT … FOR UPDATE`)                                                                                     | A save can never land during or after finalisation.                                                                                       |
| 2026-11-24 | Per-answer revision numbers; older saves are ignored; time spent is cumulative and capped by elapsed time                                             | Retries, duplicates and out-of-order requests are harmless.                                                                               |
| 2026-11-24 | Saves are accepted until deadline + 5 s, then rejected with 409                                                                                       | Covers the network latency of the last autosave, nothing more.                                                                            |
| 2026-11-24 | Lazy finalisation: any read or write after deadline + grace closes the attempt with `submittedAt = deadline`                                          | No background workers on Vercel; the Phase 6 cron is only a backup.                                                                       |
| 2026-11-24 | Unsaved answers are kept in localStorage and sent with `sendBeacon` when the page is hidden                                                           | Survives refreshes, crashes and offline periods; the server stays authoritative.                                                          |
| 2026-11-24 | Client clock offset from the round-trip midpoint; the deadline is enforced only on the server                                                         | Changing the computer's clock gains nothing.                                                                                              |
| 2026-11-24 | Integrity events: tab hidden, window blur ≥ 2 s, fullscreen exit; max 500 per attempt; never auto-fail                                                | Signals for the teacher, shown to the student, and cannot flood the database.                                                             |
| 2026-11-24 | Time-outs (including the browser's own auto-submit) are stored as EXPIRED / TIMEOUT                                                                   | Teachers can tell "submitted" from "time ran out".                                                                                        |
| 2026-11-24 | Grading runs after the close in its own transaction; missing results are graded when viewed                                                           | A grading bug can never stop a student from submitting; results self-heal.                                                                |
| 2026-11-24 | Numeric answers compared as exact decimals (BigInt), students may type `3,14` or `1,500`                                                              | Floats misjudge boundaries (0.1 + 0.2 ≠ 0.3); students use local number formats. _(Assumption, Phase 5)_                                  |
| 2026-11-24 | FULL review shows the answer key only after the exam window closes                                                                                    | Otherwise an early finisher could pass the key to classmates still taking the exam. _(Assumption, Phase 5)_                               |
| 2026-11-24 | Teachers can override any answer's marks (0..marks, with feedback), not only essays                                                                   | Lets them accept a short-answer variant the accepted list missed. _(Assumption, Phase 5)_                                                 |
| 2026-11-24 | Answer grades updated with one `UPDATE … FROM (VALUES …)` statement                                                                                   | One round trip per answer made submitting slow against a remote database.                                                                 |
| 2026-11-24 | CHECK constraints: result score within 0..max, teacher marks ≥ 0, pending answers unmarked                                                            | The database rejects impossible grades even if application code has a bug.                                                                |
| 2026-11-24 | Seed simulates finished attempts for the closed diagnostic (graded by the real engine)                                                                | The demo shows results, a grading queue and integrity flags without anyone sitting the exam first.                                        |
| 2026-11-25 | Analytics and exports use each student's best attempt; item statistics count only students who received the item                                      | Same basis as the results page; random rules give students different questions.                                                           |
| 2026-11-25 | Admins read every exam's results, analytics and attempts (read-only, under `/admin/exams`)                                                            | RBAC matrix: admins see all results; grading and releasing stay with the exam's teacher.                                                  |
| 2026-11-25 | Notifications: one row per notice with a dedupe key; produced and emailed after the response (`after()`)                                              | A double click, retry or the cron can never notify twice; actions never wait for email.                                                   |
| 2026-11-25 | "Exam assigned" on publish/assign (open or upcoming exams only), also to students added to a class later                                              | Students hear about every exam they can take, once. _(Assumption, Phase 6)_                                                               |
| 2026-11-25 | "Results available" on manual release, and from the daily job for after-close exams closed in the last 7 days                                         | Immediate results get their own notice since Phase 19. _(Assumption, Phase 6)_                                                            |
| 2026-11-25 | Daily job at 01:00 UTC (`vercel.json`); `Authorization: Bearer CRON_SECRET` compared in constant time; steps isolated                                 | The Hobby plan allows one run a day; a failing step never blocks the others; every run is audited.                                        |
| 2026-11-25 | Unsent or failed notification emails are retried by the daily job for 3 days; the email setting skips them                                            | Transient provider errors recover without duplicates; account emails (verify/reset/invite) always send.                                   |
| 2026-11-25 | Admin-created accounts get an invitation link (single-use reset token, valid 7 days); admins never set passwords                                      | Nobody but the user knows the password; using the link also confirms the email address.                                                   |
| 2026-11-25 | Role changes only for accounts without exams, banks, classes, attempts or memberships; no self-demotion or self-suspension                            | Avoids orphaned exams; the last active admin can never be locked out. _(Assumption, Phase 6)_                                             |
| 2026-11-25 | PDF result slip (`@react-pdf/renderer`, Helvetica) without the answer key; characters outside Windows-1252 print as "?"                               | Built-in fonts need no font files; non-Latin names need an embedded font (possible later). _(Limitation)_                                 |
| 2026-11-25 | Exports, PDFs and emails show times in the system time zone (`app.timezone`), labelled                                                                | Files and emails have no viewer time zone; pages still use each viewer's own.                                                             |
| 2026-11-25 | Pinned Recharts 3.10.1 and `@react-pdf/renderer` 4.9.0 (releases older than two weeks)                                                                | Supply-chain caution with fresh releases; Recharts is loaded only on pages with charts.                                                   |
| 2026-11-25 | Seed: class CSE-3A has 12 students, 11 of whom finished the diagnostic                                                                                | The discrimination index needs 10 students, so the analytics demo shows every statistic.                                                  |
| 2026-11-25 | Security review against the OWASP Top 10 written up in `docs/security.md`                                                                             | One place for the thesis and operators: threats, controls, tests, accepted risks.                                                         |
| 2026-11-25 | Per-user limit on generated downloads (60 PDFs/exports per 10 minutes)                                                                                | PDF and spreadsheet generation are the most expensive requests a user can trigger.                                                        |
| 2026-11-25 | Read-only Prisma operations retried on transient connection errors (150 ms, 600 ms); 10 s connection timeout                                          | Neon computes wake up and WebSockets drop; repeating a read is safe, repeating a write is not.                                            |
| 2026-11-25 | `/api/health` uses `connection()`                                                                                                                     | Otherwise the build ran its query and could have frozen a static answer.                                                                  |
| 2026-11-25 | Playwright E2E with its own data (an E2E student and exam recreated per run) and axe checks                                                           | Repeatable runs that never use up the demo accounts' attempts; accessibility is tested, not assumed.                                      |
| 2026-11-25 | E2E run serially, one worker; sessions saved per role                                                                                                 | One shared database; logging in once per role keeps tests under the login rate limit.                                                     |
| 2026-11-25 | E2E in CI only when a test database is configured (`vars.E2E_ENABLED`)                                                                                | The Neon driver needs a Neon database; CI otherwise runs format, lint, types, unit tests, audit and build.                                |
| 2026-11-25 | Pinned @playwright/test 1.65.0 and @axe-core/playwright 4.14.0; one playwright-core via `overrides`                                                   | Two copies of playwright-core broke the types.                                                                                            |
| 2026-11-25 | `overrides`: effect 3.22.4 (Prisma CLI), uuid 11.1.1 (exceljs); shadcn moved to devDependencies                                                       | Runtime dependency audit is clean; Prisma CLI and Excel export re-tested.                                                                 |
| 2026-11-25 | Muted text colour darkened to oklch(0.51 0 0)                                                                                                         | The shadcn default was 4.38:1 on tinted cards (WCAG AA needs 4.5:1).                                                                      |
| 2026-11-25 | Email through SMTP (nodemailer 10.3.1) as the no-domain option: Gmail with an App Password; `EMAIL_FROM` defaults to the Gmail address                | Owner decision 2 ("otherwise Nodemailer + Gmail app password"); real emails reach students without a domain.                              |
| 2026-11-25 | nodemailer 10.3.1 via `overrides` although next-auth's optional peer range is ^7 \|\| ^8                                                              | Versions up to 10.1.3 have high-severity advisories; next-auth only uses it for its (unused) email provider.                              |
| 2026-11-25 | UI restyle after the owner's reference (learny.framer.website): grey page, white 18px cards, dark buttons, Inter, Pattaya logo                        | The default shadcn look felt generic; styling only, no behaviour changes.                                                                 |
| 2026-11-25 | "Apple-style" emoji = Microsoft Fluent Emoji 3D (MIT), self-hosted as 96 px PNGs in `public/emoji`                                                    | Apple's emoji artwork may not be used on other sites; native emoji differ on Windows/Android.                                             |
| 2026-12-09 | Phase 9 branding: owner's logo (header, sidebar, emails, icons); Plus Jakarta Sans replaces Pattaya for the name and headings                         | Owner request; Jakarta pairs with Inter, reads well at heading sizes, variable 200-800.                                                   |
| 2026-12-09 | Accent colour per area via `data-area` (public, admin, teacher, student, insights, exam); frame coloured through `:has()`                             | Pages feel distinct; colours live only in globals.css; all accents pass WCAG AA (checked by axe).                                         |
| 2026-12-09 | Dark mode follows `prefers-color-scheme` (no toggle); dark accents are light with near-black text                                                     | Owner request; no new dependency or theme script; axe checks dark pages too.                                                              |
| 2026-12-09 | Phase 10: one optional picture per question, stored in Postgres (`QuestionImage`, re-encoded to WebP <= 1600 px, no EXIF)                             | Owner decision: no new service or account; access checks stay in our own route.                                                           |
| 2026-12-09 | Pictures are frozen into exam snapshots (`ExamQuestion.imageId`); students load them only after starting that exam                                    | No leak before the exam opens; later edits to the bank never change a running exam.                                                       |
| 2026-12-09 | `sharp` 0.35.5 pinned as a direct dependency (it was already installed through Next.js)                                                               | Decodes and re-encodes uploads on the server; strips metadata such as GPS.                                                                |
| 2026-12-13 | Phase 11 simple flow: menus show only classes, exams, grading and results; other pages stay reachable by URL                                          | Owner: "ekdom simple". Nothing is deleted, so the thesis keeps banks, analytics and reports.                                              |
| 2026-12-13 | Wording: "class" = Subject (admin gives it to teachers), "batch" = Group of students; no schema change                                                | The owner's words; the existing tables already model both.                                                                                |
| 2026-12-13 | Teachers sign up themselves; they see no batch or student until an admin gives them a class; admins are notified                                      | Owner decision "Nije khulbe, admin class dibe". Admins are told only after the email is verified (no spam).                               |
| 2026-12-13 | Students choose their batch at sign-up (required when batches exist); teachers may invite any batch or chosen students                                | Owner decision "Signup-e batch select". Batches span classes (one batch takes many subjects).                                             |
| 2026-12-13 | Questions are written inside the exam; they are stored in a private "Exam questions" bank per teacher and class                                       | One editor, one validation and the publish snapshot stay unchanged; banks remain for reuse.                                               |
| 2026-12-13 | Written answers accept up to 6 photos of paper (`AnswerPhoto`, Postgres, WebP <= 2000 px), stored at once, not through autosave                       | Owner request (handwritten answers). A photo-only answer counts as answered and goes to manual marking.                                   |
| 2026-12-13 | The header bell polls the unread count every 30 s (visible tabs only) and refreshes the page on news                                                  | Students sat on an open page and never saw the invite; a count query is cheap at course scale.                                            |
| 2026-12-14 | Unmarked results show "Not marked yet" and "Waiting for marking", never 0 or "Not passed"; class figures use marked results                           | Owner saw 0 and "Not passed" for unmarked written answers. Marking only adds marks, so a pass stands.                                     |
| 2026-12-14 | Grading the last answer notifies the student ("Marked"); opening results after close sends "Results available" at once                                | The daily job alone told students up to a day late. Dedupe keys keep repeat visits silent.                                                |
| 2026-12-14 | Form fields get per-form ids (`useFieldId`); the exam runner bar wraps and shortens on phones                                                         | Next keeps the previous page hidden in the DOM, so fixed ids clashed. Found in the manual check.                                          |
| 2026-12-14 | Admins see Settings in the menu again                                                                                                                 | Owner could not find the time zone setting (production still on UTC).                                                                     |
| 2026-12-24 | A self-registered teacher cannot sign in until an admin approves (`User.approvedAt`); existing accounts stay approved                                 | Owner-side safety request.                                                                                                                |
| 2026-12-24 | Students type their batch number at sign-up (the batch code); teachers can invite a batch by typing it; teachers still invite any batch               | Owner request.                                                                                                                            |
| 2026-12-24 | A batch chosen at sign-up needs an admin's approval (`GroupMember.approvedAt`); members added by staff are approved at once                           | QA finding SQA-003: a spare account could pick a batch and see its open exam.                                                             |
| 2026-12-26 | Phase 13: an answer the server refuses is shown as "Not saved" and blocks a manual submit; Bangla digits count as numbers                             | It used to read "Saved" while the old answer stayed on the server.                                                                        |
| 2026-12-26 | Submitting waits for photo uploads; camera or file picker use up to 2 minutes is not an integrity event                                               | Photos were lost, and every photo flagged the student. Longer absences are still recorded.                                                |
| 2026-12-26 | Sign-up, email-link and confirmation limits per address fit a whole class; strict limits are per email and per link                                   | One campus address could register only 5 people an hour.                                                                                  |
| 2026-12-26 | Phase 14: a batch has several courses (`GroupSubject`); the old `Group.subjectId` is copied and kept, unused                                          | Owner's flow: open a batch, see its courses. No data is dropped.                                                                          |
| 2026-12-26 | Admins move a student to another batch in one step, approved at once; refused while they take an exam of the old batch                                | Owner's flow: admins correct a batch. Attempts and results belong to the student and are kept.                                            |
| 2026-12-26 | Admin pages say "Courses" instead of "Classes"                                                                                                        | Owner's word. Teacher pages follow when their flow is reworked.                                                                           |
| 2026-12-26 | Phase 15: an approved teacher opens every batch and creates exams in any of its courses; course ticks are optional                                    | Owner's flow: approval is the only gate. Replaces the 2026-12-13 rule.                                                                    |
| 2026-12-26 | An exam created from a batch is assigned to it at once; publishing notifies all approved students                                                     | Owner's flow: no separate invite step. Students never see drafts.                                                                         |
| 2026-12-26 | The teacher menu shows "Batches" instead of "My classes"; assigned courses open from the Batches page                                                 | Owner's flow starts at the batch. Nothing is removed.                                                                                     |
| 2026-12-26 | Phase 16: students choose their batch from a list at sign-up and at sign-in; at sign-in it must be one of theirs                                      | Owner's flow. Batch names are public on these pages; admin approval still guards the exams.                                               |
| 2026-12-26 | The batch is checked after the password; a student in no batch signs in with "I am not in a batch yet"                                                | A stranger learns nothing from the error; students an admin added are not locked out.                                                     |
| 2026-12-26 | Students see the courses of their approved batches, each with its exams                                                                               | Owner's flow.                                                                                                                             |
| 2026-12-26 | Phase 17: an exam is "MCQ only" or "Written + MCQ" (nullable `Exam.kind`; older exams stay as they are)                                               | Owner's flow. Other question types are hidden from the in-exam form but still work from the bank.                                         |
| 2026-12-26 | Phase 17: publishing needs an answer key, a model answer for each written question, and marks                                                         | Grading (soon by AI) has nothing to compare with otherwise.                                                                               |
| 2026-12-26 | Phase 18: Claude (`claude-opus-5-6`) marks written answers from the model answer; new status AI, flags UNREADABLE / UNSURE / FAILED                   | Owner's flow. Anything but a clear, valid mark goes to the teacher and is never 0; a teacher's mark always wins.                          |
| 2026-12-26 | Phase 18: only "Written + MCQ" exams are marked by AI; older exams wait for the teacher as before                                                     | Their teachers were never asked for a model answer, and old answers would cost money unexpectedly.                                        |
| 2026-12-26 | Phase 19: new exams publish each result as soon as every answer is marked ("Result ready"); teachers may still choose after close or by hand          | Owner's flow. Correct answers and the AI's reasons still wait for the end of the window. Existing exams keep their setting.               |
| 2026-12-26 | Phase 19: changing a mark later sends "Result updated", at most once an hour per attempt; "Results available" goes only to completely marked students | Students hear about the new mark without a message per question, and never "ready" while still waiting.                                   |
| 2026-12-26 | Phase 20: Claude copies questions from photos of a paper (max 6); the teacher checks and saves them one by one                                        | Owner's flow. A misread question must not reach students, so nothing is saved unchecked.                                                  |
| 2026-12-26 | Phase 20: the AI never solves a question; key, model answer and marks are filled only when the paper shows them                                       | The answer key stays the teacher's own decision (Phase 17).                                                                               |
| 2026-12-26 | Phase 21: every page fits a 360 px phone; figures sit two per row, tables hide less important columns, touch targets are larger                       | Owner's flow is used on phones. `e2e/phone.spec.ts` visits every reachable page; `e2e/phone-flow.spec.ts` runs the whole flow.            |
| 2026-12-26 | Phase 21: the exam screen shows the save status on phones and asks a signed-out student to sign in again (answers stay on the device)                 | It only said "Retrying", and nothing at all on phones.                                                                                    |
| 2026-12-26 | Phase 21: a submit that meets an exam closed in another tab goes to the exam page; "Time is up" offers a way back when the server is not reached      | Both could leave the student stuck. The server closes the attempt at the deadline either way.                                             |
| 2026-12-27 | Without an AI key the pages do not mention AI and "Upload question paper" is hidden; written answers wait for the teacher                             | The owner wants to run the project on free plans only. AI marking comes back by adding the key.                                           |
| 2026-12-27 | Phase 22: the default time zone is `Asia/Dhaka`; a migration changes a stored `UTC`, never another choice                                             | Notices and emails were six hours behind the school's clock.                                                                              |
| 2026-12-27 | Phase 22: a new exam opens now and closes the next day; the publish checklist follows the questions on narrow screens                                 | The old default opened tomorrow, and Publish was below all settings.                                                                      |
| 2026-12-27 | Phase 22: teachers get "Answers to mark", at most once an hour per exam (with AI on: only for answers it left to them)                                | Without AI nothing told them that answers were waiting.                                                                                   |
| 2026-12-27 | Phase 26: questions come only from an uploaded Word or PDF file; the pages for typing a new question are removed, correcting saved ones stays         | The supervisor asked for upload instead of typing. Existing questions, exams and results are unchanged.                                   |
| 2026-12-27 | Phase 28: students never see correct answers, model answers, explanations or the AI's reasons, also after an exam closes and for older exams          | The supervisor asked for it. Teachers and admins still see everything. No data changes.                                                   |
| 2026-12-27 | Phase 29: in exams with `closeOnLeave` (on for new exams) leaving gives one warning; the second time the server submits and closes the exam           | The supervisor asked for it. Replaces "never auto-fail" there; older exams keep only recording.                                           |
| 2026-12-27 | Phase 29: tab, focus and fullscreen signals of one departure count once; losing the internet, a reload or a file picker (2 min) never counts          | Only leaving on purpose may close an exam.                                                                                                |
| 2026-12-27 | Phase 29: an exam closed for leaving cannot be started again, and its result waits for the end of the window                                          | Marks would give answers away before the teacher decides (reopening follows in Phase 31).                                                 |
| 2026-12-27 | Phase 30: opening the camera, gallery or file picker never counts as leaving; more than 2 minutes is recorded as "not counted"                        | The supervisor asked for it. A browser cannot see what is opened from inside the camera, so the teacher gets the length.                  |
| 2026-12-27 | Phase 30: the exam keeps the screen on, opens at the same question after a reload, and shows answer photos in a dialog instead of a new tab           | A locked phone, a page dropped by the phone while the camera is open, or looking at one's own photo must not close an exam.               |
| 2026-12-27 | Phase 31: the teacher can reopen an exam closed for leaving, until the exam window ends; answers stay, marks given so far are removed                 | Leaving can be an accident (a phone call). Answers can change again, so old marks would be wrong.                                         |
| 2026-12-27 | Phase 31: the time left at closing is given back from the moment the student continues, also past the end of the window (at least 1 minute)           | The student should not lose time while waiting for the teacher or reading the notice.                                                     |
| 2026-12-28 | Phase 32: KYAU branding (green and gold, both logos, header, sidebar, footer, sign-in panel, result slip); sign-in stays email + batch                | Owner's design picture. Its "Roll / Student ID" sign-in, About/Contact/Help pages and social links have no data or pages behind them yet. |
| 2026-12-28 | Phase 33: student dashboard with counts, exam cards and tabs, latest results and an average per course; new-exam notices show the marks               | Owner's request. No new data: everything is worked out from attempts and released results.                                                |
| 2026-12-30 | Phase 42: a teacher can choose that leaving an exam a second time is a fail; off by default, the marks stay visible, reopening takes it away          | The owner asked for it. Off by default because a phone call can also interrupt an exam.                                                   |
| 2026-12-30 | Phase 43: question files may write marks as "5 marks", "Marks: 5" and "[2+3]"                                                                         | Teachers write them that way. "(5)" and a number inside a sentence stay unread, because they may be part of the question.                 |
