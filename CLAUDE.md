@AGENTS.md

# ExamFlow — working agreement

University thesis project: Online Examination & Quiz System with Auto-Grading.
The approved plan (scope, ERD, routes, grading rules, assumptions) is in `docs/PLAN.md`;
the ERD source is `docs/erd.mmd`.

## Workflow (from the project owner — follow strictly)

- Work in phases (see `docs/PLAN.md`). **Stop for the owner's approval at the end of every phase.**
- Each phase lives on its own branch `phase-N-<name>` and is merged into `main` only after approval.
- Before ending a phase: `npm run format`, `npm run lint`, `npm run typecheck`, `npm test`, and
  `npx next build` must all pass; then commit with a clear message and summarise done / next.
- Ask before changing the stack, scope or data model. State assumptions when something is ambiguous.
- Never hardcode secrets; never skip tests.

## Stack facts that are easy to get wrong

- **Next.js 16.4 with Cache Components on.** Any `cookies()`/session read must sit inside a
  `<Suspense>` boundary; every dashboard route segment therefore has a `loading.tsx`. Call
  `requireRole()` / `requireUser()` first in a page before using `new Date()` or the database.
- Next 16 renamed middleware to `src/proxy.ts`. It is **optimistic routing only**; real
  authorisation is `src/lib/rbac/guards.ts` (pages) and `authorizeRequest()` (actions/routes).
- **Prisma 7**: client is generated to `src/generated/prisma` (import from
  `@/generated/prisma/client`); the runtime uses `@prisma/adapter-neon` with the pooled
  `DATABASE_URL`; the CLI uses `DATABASE_URL_UNPOOLED` via `prisma.config.ts`.
- CHECK constraints live in hand-written SQL inside migrations (Prisma ignores them; no drift).
- Auth.js v5 (beta) credentials + JWT. The JWT is identity only; role/status come from the DB on
  every request. Bump `User.sessionVersion` to sign a user out everywhere (role change, suspend,
  password change/reset).
- `server-only` modules cannot be imported by Vitest except via the alias in `vitest.config.mts`.
- Emails: `EMAIL_PROVIDER=console` prints them (with links) in the dev-server log; `smtp` sends
  through Gmail (App Password in `SMTP_PASS`). Account emails stay plain letters without picture or button (spam filters); `resend` needs a domain. Sender = `env.emailFrom`.
  Locally the dev server runs on port 3001 (`APP_URL` must match, port 3000 is taken).
- Questions: one Zod schema (`src/lib/validation/question.ts`) is shared by the editor, Server
  Actions, the spreadsheet importer and the seed. The spreadsheet format lives in
  `src/lib/questions/spreadsheet/` (import, export and template use the same columns).
- Bank visibility rules: `src/lib/questions/access.ts` (`visibleBanksWhere` for queries).
- Mutating Route Handlers must call `isSameOriginRequest` (CSRF) before anything else.
- Exams: stored status DRAFT/PUBLISHED/ARCHIVED; the phase (scheduled/open/closed) is derived
  (`src/lib/exams/phase.ts`, which also defines what may be edited when). Publishing runs
  `planExam` (pure, `src/lib/exams/publish-plan.ts`) and `publishExam` (DB client passed in,
  `src/features/exams/publish-service.ts`), freezing question snapshots on `ExamQuestion`.
- Marks arithmetic: always via `src/lib/domain/marks.ts` (integer cents), never floats.
- Exam datetime inputs are converted to ISO in the browser (`src/lib/datetime-local.ts`);
  forms depending on timezone render client-only (`useIsClient`).
- Attempts: DB logic in `src/features/attempts/attempt-service.ts` (DB client passed in; row
  locks via `SELECT … FOR UPDATE`; lazy finalisation after deadline + `SAVE_GRACE_MS`).
  Students only ever get `toStudentQuestion` (`src/lib/exams/student-view.ts`) with opaque
  option keys `k0…` (`option-keys.ts`); translate keys back with `responseFromKeys`.
  Timing rules: `src/lib/domain/timing.ts`; shuffling: `src/lib/domain/shuffle.ts`.
- Grading: the pure engine is `src/lib/domain/grading.ts` (numeric answers via
  `src/lib/domain/decimal.ts`, never floats). `src/features/grading/grading-service.ts` stores
  grades (`gradeLocked` needs the attempt row lock; `ensureResults` grades anything missed).
  Finalising an attempt grades it afterwards, never inside the closing transaction.
- Results: release and review rules are `src/lib/results/visibility.ts`; students only get
  `toReviewItem` (`src/lib/results/review.ts`) with `answerKey: false`: correct and model answers never
  reach a student, also after the exam (Phase 28; stored `reviewMode` FULL means RESPONSES).
  A PROVISIONAL result reads "Waiting for marking", never 0 or a fail (`src/lib/results/outcome.ts`).
- The seed simulates finished attempts for the closed diagnostic (`prisma/seed-attempts.ts`).
- Analytics: pure statistics in `src/lib/domain/analytics.ts`; loading in
  `src/features/analytics/queries.ts` (best attempt per student). Read access to results and
  analytics is `readableExamWhere` (teacher: own exams, admin: all); writes keep `ownedExamWhere`.
- Charts: `LazyBarChart` (Recharts loaded on demand); formats are named strings, never functions,
  because Server Components pass the props. Every chart has a table alternative.
- Exports: `src/lib/export/table.ts` (CSV neutralises formulas; XLSX writes typed cells). The PDF
  result slip is `src/features/results/pdf/result-document.tsx` (Helvetica, plus an inlined Noto Sans
  Bengali for Bangla: wrap people's text in `Written`, with a `size` from `SIZES`, because the font's
  letter placement is corrected per size). Times in files and emails use `app.timezone` via `src/lib/datetime-zone.ts`.
- Notifications: texts and dedupe keys in `src/lib/notifications/messages.ts`; producers and email
  delivery in `src/features/notifications/notification-service.ts`. Actions call
  `notifyAfterResponse` (Next `after()`) and never send inline. `/api/cron/daily` (Bearer
  `CRON_SECRET`) closes expired attempts, grades, sends reminders and retries emails.
  When an attempt's last answer is marked (on submit, by the AI or a teacher) `notifyResultMarked`
  sends "Result ready", and "Result updated" when a mark changes later; the teacher results page sends
  "Results available" for AFTER_CLOSE exams that have closed (dedupe keys make repeats silent).
- Admin: account rules in `src/lib/admin/user-policy.ts`; invitations use a 7-day password-reset
  token. Shared views (`exam-results-view.tsx`, `attempt-review-view.tsx`) take `canManage` /
  `canGrade`, so the admin pages are read-only.
- Database: read-only Prisma operations are retried on transient connection errors
  (`src/lib/server/db-retry.ts`, applied in `db.ts`); never retry writes.
- E2E: `e2e/` (Playwright + axe). `e2e/prepare-db.ts` (run with tsx by the global setup, because
  the generated Prisma client is ESM) recreates the E2E student and exam; specs read
  `e2e/.fixture.json`. Locally: `E2E_BASE_URL=http://localhost:3001 PW_CHANNEL=chrome npm run test:e2e`.
- Route handlers that touch the database without reading the request call `await connection()`
  first, so the build never runs (or freezes) them.
- If a CSS change does not show up in dev, Turbopack's cache is stale: stop the server and delete
  `.next/dev`.
- Look (Phase 32, the owner's KYAU design): green #054a20 bars, gold accents, white 18px cards. Tokens are in
  `globals.css`: one accent `--area` (green) and `--area-2` (gold); the `data-area` attributes only switch
  decoration. Header, sidebar and footer are `data-tone="brand"`, which gives any component inside
  them light text and gold accents. Gold text on white must be `--brand-gold` and large (contrast). Logos:
  `public/kyau-examflow.png`, `kyau-examflow-on-dark.png` and `kyau-seal.png`, used through
  `components/layout/brand.tsx`; `logo.png` is for emails; the PDF slip has the seal inlined
  (`results/pdf/seal.ts`). The seal is a redrawing until the owner supplies the official file. Inter for body
  text, Plus Jakarta Sans for the name and headings (`font-display` / `font-heading`). Never hard-code accent
  colours in components. Dark mode follows `prefers-color-scheme` (the `dark:` variant). Emoji are Fluent 3D PNGs in
  `public/emoji` (MIT) via `src/components/emoji.tsx`; `StatCard`/`EmptyState` turn the Lucide
  icon they receive into an emoji (`emojiForIcon`); the menu uses Lucide line icons.
- Question pictures: `QuestionImage` rows (bytes in Postgres) are uploaded via
  `POST /api/question-images` and re-encoded by `src/lib/images/question-image.ts` (sharp; never
  import it into client code: browser-safe helpers are in `question-image-view.ts`). They are
  served only by `GET /api/question-images/[id]` after `canViewQuestionImage`
  (`src/lib/questions/image-access.ts`): students only for questions in their own attempts.
  Publishing freezes the picture into the snapshot and `ExamQuestion.imageId`; the daily job
  deletes unused pictures after a day. A picture always needs `imageAlt` (CHECK + Zod).
- Simple flow (Phases 11-15): menus (`nav-config.ts`) show only batches, exams, grading, results and
  admin Settings; hidden pages still exist by URL. UI words: "course" = `Subject`, "batch" =
  `Group`. A batch's courses are `GroupSubject` rows (`Group.subjectId` is unused); admins move
  students with `src/features/groups/move-student.ts`. Teachers sign up themselves and can do
  nothing until an admin approves them (`User.approvedAt`). An approved teacher opens every batch
  and creates exams in any of its courses (`src/lib/exams/course-access.ts`), but changes only
  batches they created (`/teacher/groups/[groupId]/manage`). `SubjectTeacher` only matters for
  shared question banks and the courses a teacher may add to their own batch. An exam created for a
  batch gets its `ExamAssignment` at once, so publishing notifies the batch. See
  "Student ID" below for how students get into a batch. Deleting a
  batch (`src/features/groups/delete-batch.ts`) first assigns its exams to its students one by one. `/student` lists the courses of approved batches. Exam questions come only from an uploaded
  file (Phase 26: no form for typing a new one; `QuestionForm` corrects saved questions and AI drafts) and
  are stored in a private "Exam questions" bank.
- Student ID (Phase 39): students sign up with a department (`Department`, list in admin Settings), the 16-digit
  `User.studentNo` (text, leading 0; unique) and their batch in their own words (`User.batchText`). There is no
  public batch list. `src/lib/groups/batch-text.ts` decides whether the words clearly mean one `Group` (then the
  student is on its waiting list); otherwise the admin chooses. `/admin/approvals` lists everyone waiting
  (`waitingStudentWhere`): approve into a batch, or reject (suspends, frees the ID, deletes nothing). Students
  sign in with ID + written batch (`login-batch.ts`); the email works only while an account has no ID, and
  `requireStudent` sends such accounts to `/student/details` (not from exam pages). An unconfirmed sign-up
  does not keep an ID (`claimStudentNo`). Test: `e2e/student-id.spec.ts`.
- Student dashboard (Phase 33): what an exam is to the student (in progress, not started, completed, missed) and
  the averages are pure in `src/lib/domain/student-progress.ts`. A submitted exam is completed while its
  window is still open. Averages use only released, fully marked results, so a hidden score stays hidden.
- Class test average (Phases 37 and 41): `Exam.courseRole` says which class test an exam is (editable also after
  attempts); the university makes the final result itself, so FINAL is no longer offered, shown or counted (old
  exams keep it). `Subject.classTestPercent` is what the average is out of. The rules are pure in
  `src/lib/domain/course-total.ts`: an average only when both tests count, missed = 0 only after closing, hidden
  or unmarked = not counted. Loading: `src/features/course-totals/queries.ts`, per batch and course; the
  teacher's table (`/teacher/groups/[groupId]/marks/[subjectId]`) uses the student's release rules and includes
  exams made by other teachers. Test: `e2e/course-marks.spec.ts`.
- Exam types: `Exam.kind` is MCQ or WRITTEN_MCQ (`src/lib/exams/exam-kind.ts`); null = made before
  kinds existed, any type. It is fixed at publish. A written question's model answer is
  `Question.explanation`. `examQuestionSchema` requires it when writing inside an exam; the bank and
  the importer do not, so `planExam` blocks publishing without key, model answer or marks and
  leaves such questions out of random pools.
- AI marking: written answers of WRITTEN_MCQ exams are marked by Claude after submitting. Pure rules
  and prompt: `src/lib/domain/ai-marking.ts`; storing: `src/features/grading/ai-grading-service.ts`
  (marker passed in; claims each answer, calls the API outside transactions, never overwrites a
  teacher); API call: `ai-client.ts` (shared client: `src/lib/server/anthropic.ts`, the only file that uses
  `ANTHROPIC_API_KEY`); trigger:
  `finishResultsAfterResponse` (`ai-queue.ts`). Unreadable, unsure or failed = `Answer.aiFlag`,
  status stays PENDING_MANUAL, never 0. Never send the student's name or email. Students never see
  `aiReason` (it gives the model answer away). Tests use a local stand-in (`e2e/ai-marking.spec.ts`;
  `ANTHROPIC_BASE_URL`), never the real API.
- Question paper photos: `/teacher/exams/[examId]/questions/paper` uploads pages through
  `/api/question-images`, `POST /api/exams/[examId]/paper-draft` lets Claude copy the questions
  (rules and prompt: `src/lib/domain/question-paper.ts`), and the teacher checks each draft in
  `QuestionForm` (`review`). Drafts are never stored or saved unchecked. Key, model answer and marks
  are filled only when the paper shows them. Test: `e2e/question-paper.spec.ts` (stand-in).
- Question files (Phase 24, no AI): `readQuestionFile` (`src/lib/questions/document/read-file.ts`) reads
  a .docx (`docx.ts`, own reader, works out automatic numbers) or a PDF (`pdf.ts`, unpdf) into lines;
  the layout rules are pure in `src/lib/domain/question-file.ts`. Nothing is guessed: what is missing
  goes to `problems`. The teachers' template is `public/templates/question-paper-template.docx`, made by
  `npx tsx scripts/make-question-template.ts`. Try a file: `npx tsx scripts/read-question-file.ts <file>`.
  Upload: `/teacher/exams/[examId]/questions/upload` → `POST /api/exams/[examId]/question-file` (reads
  only, stores nothing) → preview with live checks (`src/features/questions/file-review.ts`) →
  `addFileQuestionsAction` (all or none; refuses a question the exam already has). Test:
  `e2e/question-file.spec.ts`.
- Marks in question files (Phase 43): `[5]`, `[2+3]`, `(5 marks)`, and without brackets `Marks: 5` or `5 marks` after a
  finished sentence. Marks in words never decide where a question starts (model answers contain them).
- Pictures in question files (Phase 40): the server only says where they are (`FileQuestion.pictures`): for a PDF a
  box on a page, found from the drawing commands (`src/lib/domain/pdf-figures.ts`, pure), for Word the path of the stored
  picture. The browser cuts them out (`src/features/questions/file-pictures.ts`, pdf.js loaded on demand) and
  uploads them like any question picture. One per question. Lettered parts that ask something, without a key, make a
  written question; "Each question carries N marks" counts for its section.
- Drag and drop (Phase 27): `useFileDrop` (`src/hooks/use-file-drop.ts`) takes files dropped on the nearest
  `data-drop-area`; pages that use it also call `useBlockStrayDrops`, so a missed drop never opens the
  file. In an exam a drop gets the same short excuse as the file picker (`use-proctoring.ts`).
- Exam security (Phase 29): `Exam.closeOnLeave` (form default on; older exams off). `use-proctoring.ts`
  reports a departure at once, with unsaved answers; signals of one departure share a `leaveId`
  (`src/lib/domain/leave.ts`). `recordProctorEvents` counts under the attempt lock and closes with
  `submitReason` VIOLATION at the second. `attemptRelease` hides that result until the window ends: use
  it, not `isResultReleased`, for anything one student sees. Test: `e2e/exam-security.spec.ts`.
- Fail for leaving (Phase 42): `Exam.failOnLeave` (form default off, only with `closeOnLeave`). Grading then stores
  `Result.passed` false for a VIOLATION attempt whatever its marks (`failsForLeaving` in `leave.ts`), and it reads
  "Fail: left the exam". Reopening removes the result, so the fail goes too. Test: `e2e/fail-on-leaving.spec.ts`.
- Reopening (Phase 31): `reopenAttempt` puts a VIOLATION attempt back IN_PROGRESS with its clock stopped
  (`Attempt.resumeMs`); `startClock` (`locks.ts`) starts it at the student's first action, so call it after
  `lockAttempt` wherever a student writes. Time used = finished - started - `pausedMs`. The teacher's
  timeline is `leaveLog` (`src/lib/domain/leave-log.ts`).
- Answer photos: `AnswerPhoto` rows (bytes in Postgres) for ESSAY answers only, max 6. Upload:
  `POST /api/attempts/[attemptId]/answers/[answerId]/photos`; logic with the attempt row lock in
  `src/features/attempts/answer-photos.ts`; served by `GET /api/answer-photos/[photoId]` after
  `canViewAnswerPhoto`. Photos count as an answer (`gradeResponse` extras `photoCount`).
- Exam runner hooks (`src/features/attempts/client/`) must return stable identities
  (`useMemo`/`useCallback`): effects depend on them, and an unstable object re-runs effects on
  every timer tick.
- Exam runner state: refused answers are in `useAutosave().invalid` (`src/lib/exams/autosave-ack.ts`);
  photo uploads live in `use-answer-photos.ts` so they survive moving between questions, and
  submitting checks `pending`. An absence that begins with the picker open is a photo break, however long
  (`photo` on `ProctorEvent`, never `counted`; over `PHOTO_BREAK_MS` it is recorded). Never link to a new tab
  from the exam screen: that counts as leaving. `use-keep-screen-on.ts` holds the screen wake lock.
- Form field ids come from `useFieldId` (`src/hooks/use-field-id.ts`; `TextField` does it itself):
  after a client navigation Next keeps the previous page hidden in the DOM, so fixed ids clash.

## Conventions

- Pure, framework-free logic goes in `src/lib/domain/**` or other `src/lib/*` files with
  colocated `*.test.ts`. Server Actions return `ActionResult` (`src/lib/server/action-result.ts`)
  and always: authorise → rate-limit (if sensitive) → validate with Zod → act → audit.
- Feature code lives in `src/features/<domain>/` (`actions.ts`, `queries.ts`, `components/`).
- Never send answer keys to the client: student-facing data goes through whitelist serializers.
- Demo accounts: `admin@examflow.test`, `teacher@examflow.test`, `teacher2@examflow.test`,
  `student@examflow.test` (+ student2..12); password = `SEED_DEMO_PASSWORD` in `.env`.
