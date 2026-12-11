## [2026-12-11] v1.2.92 - Pause Controls for Opportunity Scout & Morning Brief Scout
- **Settings State & UI (`src/hooks/useUserSettings.js`, `src/components/panels/SettingsPanel.jsx`)**:
  - Added `opportunity_scout_paused` and `morning_brief_scout_paused` boolean flags to `DEFAULT_FEATURE_FLAGS` and rendered a **Scout Controls** card in Settings -> Signals & Scout.
  - Fixed React 18 batching race in `updateFeatureFlag` by computing `nextFlags` synchronously from `featureFlagsRef` + `localStorage` before `setFeatureFlags` and Supabase `upsert`, guarded `.limit(1)` on `fetchRemoteSettings`, and synced `resetSettings` defaults back to Supabase `user_settings`.
- **Edge Functions (`supabase/functions/scout-opportunities/index.ts`, `supabase/functions/generate-morning-brief/index.ts`)**:
  - Added `user_settings.feature_flags` pause checks gated on `!manual && !adminOverride` (`force: true` alone no longer bypasses pause), and updated `scout-opportunities` same-day deduplication to respect `force: true`.
- **Client Hooks, HUD & Manual Triggers (`src/hooks/useMorningBrief.js`, `src/hooks/useMorningSequence.js`, `src/components/views/DayBriefView.jsx`, `src/components/panels/HardwareScoutPanel.jsx`, `src/components/layout/HUD.jsx`)**:
  - Checked local and remote `morning_brief_scout_paused` on auto-runs in `useMorningBrief` while keeping `manual: true` working from `DayBriefView` (even when `briefItems.length === 0`) and `HardwareScoutPanel` (surfacing `data.skipped` notices).
  - Updated `useMorningSequence` to transition immediately to `'brief'` when Morning Brief Scout is paused (avoiding the 12-second loading stall) and listen to `USER_SETTINGS_EVENT`.
  - Updated `HUD.jsx` to suppress the missing-brief system alert when paused and react live to settings/brief updates.
- **Local Scripts (`scripts/run_cloud_scouts.js`, `scripts/scout_opportunities.js`, `.gitignore`)**:
  - Updated `run_cloud_scouts.js` to resolve `userId` via `resolveLockedUserId`, read `user_settings.feature_flags`, split `.last_scout_date` into independent `.last_opportunity_scout_date` and `.last_morning_brief_date` lockfiles (gitignored), and skip paused scouts unless `--force-admin` is passed.
  - Updated `scout_opportunities.js` to exit early when `opportunity_scout_paused` is true unless `--force` or `--admin-override` is passed.
- **Docs & Tests**:
  - Updated `docs/DATABASE_SCHEMA.md`, `docs/features/morning_brief_scout.md`, `.agent/REGRESSION.md`, and Vitest suites (`useUserSettings.test.js`, `SettingsPanel.test.jsx`, `useMorningBrief.test.js`, `useMorningSequence.test.js`).

## [2026-12-11] v1.2.91 - Browser-Only Local Audit Report Viewer (No Supabase Upload)
- **AuditorPanel Local Report Wiring (`src/components/views/DayGuideView.jsx`)**:
  - Fixed `probeLocalRunner()` key mismatch (`repData.report_markdown` from `scripts/local_runner.js` `/api/report`, which previously only checked `report`/`markdown`), auto-opening the report viewer when `docs/task_audit_report.md` is present.
  - Added zero-server `Open Local Report (.md)` file picker + browser-only `localStorage` cache (`polaris_local_audit_report_v1`) and Clear button so `docs/task_audit_report.md` renders with structured markdown formatting in the Auditor tab without uploading to Supabase.
  - Updated `src/components/views/DayGuideView.test.jsx` (`16/16` tests passing).

## [2026-12-08] v1.2.90 - Local Agent Runner, Morning/EOD Popups, Locked Slot 1 & Phone Web Push
- **Local Agent Runner (`scripts/local_runner.js`, `npm run agent:ui`)**:
  - Added HTTP+SSE control plane strictly bound to `127.0.0.1:4177` with strict CORS (`localhost`, `127.0.0.1`, `https://anindita-sa.github.io`) and `Access-Control-Allow-Private-Network: true` for GitHub Pages HTTPS.
  - Whitelisted `daily_audit`, `rate_workload`, and `full_pipeline` with single-flight `409` lock, `GET /api/status`, `GET /api/report`, SSE/JSON `POST /api/run`, and standalone dark-void HTML control panel (`scripts/local_runner.test.js`).
- **Locked Slot 1 Audit & Deployment Alignment**:
  - Updated `scripts/run_daily_audit.js` to query `daily_plan` slot 1 (`locked === true` or `source === 'manual'`) and pass `locked_slot1_task_id` into `auditData`.
  - Updated `scripts/lib/audit_rubric.js` (`buildAuditPromptPayload`, `buildAuditPrompt`, `validateAndNormalizeLlmOutput`) to force `locked_slot1_task_id` as Primary 1 while aligning slots 2-3 to Two-Mode rules; updated `scripts/deploy_daily_objectives.js` to preserve locked/manual Slot 1 `task_id`.
- **Morning Focus & EOD Check-in Popups**:
  - Created `src/components/modals/MorningFocusPopup.jsx` (mode + anchor picker/creator, `day_state` + locked Slot 1 `daily_plan` upsert, 800ms local runner probe) and `src/components/modals/EodCheckinPopup.jsx` (Walk/Movement, habits via `habit_logs.date`, anchor done, tomorrow mode, missed meal batch logger).
  - Updated `src/pages/Dashboard.jsx` (`?eod=1`, `?tab=fuel|fitness`, single ordered modal queue, `open-morning-focus`/`open-eod-checkin` events), `src/components/TodaysTasksShuffle.jsx` (header triggers), and `src/components/views/DayGuideView.jsx` (AuditorPanel Local Agent Runner SSE bar + report viewer).
- **Phone Web Push & Schema Registration**:
  - Registered `push_subscriptions` (`id, user_id, endpoint, p256dh, auth, created_at`) in `docs/DATABASE_SCHEMA.md`, `scripts/lib/db_schema.js`, and `scripts/lib/safe_supabase.js`.
  - Added `src/hooks/useWebPush.js`, updated `src/sw.js` (`push` listener + scope-relative `notificationclick`), `src/hooks/useNotificationSettings.js` (meal reminder & EOD hour defaults), and `src/components/panels/SettingsPanel.jsx` ("Phone Web Push & Meal/EOD Reminders" card).

## [2026-12-08] v1.2.89 - Calendar-Aware 14-Day Workload & Rhythm Engine + Two-Mode Hyperfocus
- **Shared Workload & Rhythm Engine (`src/lib/workloadRhythm.js`)**:
  - Created pure ESM engine shared by Node scripts and React UI: `DEFAULT_WAKING_WINDOW` (8:30-22:00 IST with 25m entry / 20m exit buffers), `classifyPillar`, `computeDayFreeWindows` (UTC-to-IST clipping, all-day/transparent/Polaris-subcalendar exclusion), `computeBurstAndMode` (120m/session pomodoro cap, ignoring `io_logs`, burst streak >= 2 / Low / Unwell switching), and `computeWorkload14Days` (`in_progress` support + 30m estimate fallback).
- **Supabase Snapshot Schema (`public.workload_snapshots`)**:
  - Added migration `supabase/migrations/20261208160000_create_workload_snapshots.sql` with RLS and explicit `GRANT SELECT, INSERT, UPDATE, DELETE` for `authenticated` and `service_role`; documented in `docs/DATABASE_SCHEMA.md` and registered in `scripts/lib/db_schema.js` and `scripts/lib/safe_supabase.js`.
- **Two-Mode Audit, Deployment & iCal Snapshot Scripts**:
  - Updated `scripts/audit_query.js` (`in_progress` tasks + 14d `calendar_events` & `day_state`), `scripts/lib/audit_rubric.js` (`determineDayMode`, Two-Mode Hyperfocus Anchor + 2 Low-load tasks vs Maintenance/Recovery 0 High-load cap), and `scripts/deploy_daily_objectives.js` (`mental_load` select, parent deadline protection via `collectTaskIdsToActivate`, stale slot skipping).
  - Created `scripts/rate_workload.js` (optional private `GCAL_ICS_URLS` iCal parser + `calendar_events` merge, upserting `public.workload_snapshots`), added `npm run workload:rate`, wired `scripts/run_triage_wrapper.ps1`, and updated `.agent/rules/task-scheduling-discipline.md`.
- **Operate Cockpit UI & GCal Subcalendar Sync**:
  - Updated `src/hooks/useGoogleCalendarSync.js` (stale future event pruning, `createPolarisFocusBlock` targeting secondary `Polaris` subcalendar).
  - Replaced `src/components/TodaysTasksShuffle.jsx` with Hyperfocus Anchor & Rhythm cockpit, `src/components/views/BlueprintView.jsx` with live 14-Day Workload & Rhythm Map, and `src/components/views/DayGuideView.jsx` AuditorPanel with Audit & Sustainability Pulse.

## [2026-12-07] Generic Antigravity DB CLI Tools, Privacy Hygiene & Payload Stager
- **Canonical Schema & Safe Client Alignment**:
  - Created `scripts/lib/db_schema.js` exporting the full `SCHEMA_TABLES` / `ALL_DOWNLOADABLE_TABLES` registry synced with `docs/DATABASE_SCHEMA.md`, fail-closed `.user_id_lock` enforcement (`resolveLockedUserId`, `resolveEffectiveUserId`), strict table/column validators (`validateTableName`, `validateTableFields`), and zero em/en dash assertion helpers (`hasEmOrEnDash`, `assertNoDashesDeep`).
  - Expanded `ALLOWED_TABLES` in `scripts/lib/safe_supabase.js` to cover all schema-documented tables (preserving `.delete()` block, read-mostly enforcement, and audit logging).
- **Generic Antigravity DB CLI Tools**:
  - Built `scripts/db_download.js` (`downloadTables`, `formatDownloadSummary`, `parseDownloadArgs`): read-only client (`createSafeClient('db_download.js', true, false)`), strict `.user_id_lock` / `_uid` scoping (`user_id` or `profiles.id`), `--tables`/`--all`, `--status`, `--out`, and `--compact`.
  - Built `scripts/db_upsert.js` (`planDbUpsert`, `executeDbUpsert`, `assertDailyPrimaryDensity`): declarative idempotent upserter for `milestones`, `tasks` (pattern cleanups, `unparkUnmatched`, `parents`, staggered `children`, `upsert`), `curriculum_categories`, `curricula`, `curriculum_topics`, `curriculum_resources`, and `goals`, with `--dry-run`, schema validation, `user_id` lock enforcement, and Daily Primary Density Guard (`<= 3` primaries/day for dates `>= today`).
- **Declarative Payload Conversion & PII/Target Scrubbing**:
  - Converted the Dec 3 post-endsem sync dataset (23 milestones, 9 hyperfocus parent containers, 58 staggered children, Academic category, and `Reinforcement Learning & Research Methodology` curriculum with 10 topics + 5 resources) into gitignored declarative JSON (`scripts/db_post_endsem_2026_payload.json`; pending move to `../private_backups/` alongside retirement of the 7 one-off files).
  - Updated `.gitignore` with `scripts/db_*_payload*.json` while keeping `scripts/db_download.js` and `scripts/db_upsert.js` tracked.
  - Scrubbed stale hardcoded targets, personal dates, advisor/agency names, and `auth.uid()` values from `scripts/audit_query.js`, `scripts/task_triage.js` (line 891 category update), `scripts/lib/audit_rubric.js`, `scripts/run_daily_audit.test.js`, `docs/CHANGELOG.md`, and `docs/PROGRESS.md`.
- **Verification**:
  - Added `scripts/db_tools.test.js` (11 unit tests); all 6 script test suites pass (`84/84` tests). Schema drift check passed (0 errors, 0 warnings across 153 files); Vite production build passed (2839 modules, 35 SW precache entries / 1756.93 KiB); 0 em/en dashes across all edited/created files.

## [2026-12-04] Local Ollama qwen3:4b Upgrade & Daily Audit Pipeline
- **Local Model Upgrade (`qwen3:4b`)**:
  - Removed legacy `qwen2.5:3b` and `qwen2.5:1.5b` models from local Ollama and pulled `qwen3:4b` (2.5 GB).
  - Updated `scripts/lib/llm_utils.js`, `scripts/task_triage.js`, and `scripts/lib/task_intake_engine.js` to default to `process.env.OLLAMA_MODEL || 'qwen3:4b'` with `think: false`, `num_ctx: 8192`, `num_thread: 6`, `temperature: 0.2`, `120000` ms timeout, and optional JSON Schema `format` support.
- **Automated Daily Task Audit Runner (Strictly Local)**:
  - Created `scripts/lib/audit_rubric.js` implementing deterministic Rubric v2 scoring (no composite, no letter grade), `halve_effort_bands`, unlogged midpoints, blackout deductions, D2/D5 caps, `Output at cost`/`Overload` load-cap enforcement, `PROGRESS.md` trajectory parsing, strict JSON Schema with leading `reasoning` CoT field, `deploy_daily_objectives.js`-compatible rendering, and em/en dash scrubbing.
  - Created `scripts/run_daily_audit.js` (strictly local `127.0.0.1:11434`, zero cloud fallback, `--report-only` and `--think` flags, 1 repair retry on invalid JSON, automatic `temp_audit_data.json` cleanup) and 11 unit tests in `scripts/run_daily_audit.test.js`.
- **Automation Wrapper & Shortcuts**:
  - Updated `scripts/run_triage_wrapper.ps1` to launch headless `ollama serve` at `BelowNormal` CPU priority and run `weekly_audit.js` -> `task_triage.js` -> `run_daily_audit.js` -> `run_cloud_scouts.js` in order (supports `-ForceAudit`, `-SkipAudit`).
  - Added `"audit"` and `"audit:report"` scripts in `package.json` and updated `docs/ARCHITECTURE.md`.

## [2026-12-03] v1.2.87 - Matrix Tab-Transition Fix, RL Curriculum Track & Post-Endsem Sync
- **Matrix Tab-Transition Reliability Fix**:
  - Removed `<AnimatePresence mode="wait">`, `<motion.div initial={{ opacity: 0 }}>`, and outer `<Suspense>` wrapper around sub-tabs in `src/components/views/DayGuideView.jsx`, statically importing `MatrixCanvasView` so `'spatial'` mounts synchronously while lazy sub-tabs (`TodaysTasksShuffle`, `BlueprintView`, `DayBriefView`) use isolated inner `<Suspense>` boundaries.
  - Keyed `<ChunkErrorBoundary key={activeView}>` and `<Suspense key={activeView}>` in `src/pages/Dashboard.jsx` so chunk errors or pending suspense states never bleed into `day_guide`.
  - Hardened `src/components/views/MatrixCanvasView.jsx` mobile flex sizing (`min-h-0 min-w-0` on canvas column, `max-h-[45vh] md:max-h-none` on expanded `<aside>`), filtered `polaris-tasks-changed` by `e?.detail?.table`, and replaced inline `Math.random()` render transitions with deterministic `getFloatDuration(id, base)`.
  - Added 17 integration tests in `src/components/views/DayGuideView.test.jsx` (12) and `src/pages/Dashboard.test.jsx` (5).
- **Curriculum Expansion**:
  - Added `Reinforcement Learning & Research Methodology` track (`48h`, 10 topics, 5 resources) under `Academic` in `src/data/curriculumDefaults.js`.
- **Post-Endsem Master's, FYP & Sem 8 Sync Tooling**:
  - Fixed `faculty advisor` `milestone_id` propagation and tightened `mastersKeywords` exclusions in `scripts/nest_project_tasks.js`.
  - Created idempotent `--dry-run`-first sync script `scripts/sync_post_endsem_2026.js` with built-in 3-primary/day density assertion, 23 active/cancelled/done milestones, 9 hyperfocus parent containers (4 Primary, 5 Secondary scheduled Feb+ for Matrix Protection), and 11 unit tests in `scripts/sync_post_endsem_2026.test.js`.

## [2026-11-26] Canadian Thesis Master's Milestones Sync & RFC 5545 Calendar Export
- **Canadian Master's Thesis Milestones (Supabase)**:
  - Idempotently inserted 6 canonical Canadian Master's Thesis application milestones into `milestones` table for user `[user-id-locked]` (target Canadian thesis programs).
  - Created parent container task "Canadian Thesis Master's Applications (Fall 2027)" in `tasks` with status `scheduled` and deadline `2026-12-15` (quadrant `important_not_urgent`, category `polaris`, mental load `medium`).
  - Child application staging subtasks deferred to maintain Day Guide matrix protection and comply with the 3-primary daily task cap.
- **RFC 5545 Google Calendar Export**:
  - Re-exported `../Higher's application and Internship stuff/docs/application_deadlines.ics` with 40 milestones (120 VEVENT blocks: 40 deadlines, 40 7-day buffers, 40 14-day runways) and 280 VALARM popup reminder triggers.
  - Verified strict RFC 5545 compliance, line folding (max 75 octets), and zero em/en dashes.
- **Sync Tooling & Loader**:
  - Created `scripts/sync_canadian_milestones.js` for safe idempotent synchronization.
  - Created `scripts/lib/resolve_loader.js` for clean external script module resolution against Polaris dependencies.

## [2026-11-10] v1.2.86 - Secrets Hardening & Repository Isolation Architecture
- **Masked Env Inspector Utility**:
  - Created `scripts/show_env.js` which parses `.env` files and displays variable names, character lengths, and the last 4 characters only (`NAME: [N chars] ...suffix`).
  - Completely eliminates accidental plaintext secret leaks in agent terminal logs and audits.
- **External Secrets Isolation Architecture**:
  - Implemented `scripts/lib/env_loader.js` to decouple sensitive administrative credentials (Supabase service role keys, Google OAuth tokens) from the workspace.
  - Automatically loads from external folders outside the workspace (`E:\secrets\.env`, `E:\secrets\polaris.env`, or `POLARIS_SECRETS_PATH`) when available.
  - Updated `scripts/lib/safe_supabase.js` and `scripts/audit_query.js` to utilize `env_loader.js`.
  - Hardened `safe_supabase.js`: auto-creates `scripts/logs/` directory to prevent ENOENT crashes, and added `pomodoro_logs`, `io_logs`, and `wins` to strict allowlist.
- **Project Discipline & Security Rules**:
  - Added `.agent/rules/secrets-masking.md` and updated `GEMINI.md` with explicit security rules prohibiting direct reads of `.env*` files via shell commands or file tools.
  - Broadened `.gitignore` to match all `.env*` variants.
- **Leaked Backup Bundle & Snapshot Sanitization**:
  - Permanently deleted historical backup files in `private_backups/` containing exposed keys: `polaris_wip_snapshot/.env`, `polaris_wip_snapshot/.env.agent`, `polaris_full_backup.bundle`, `polaris_rewritten_history.bundle`, and `polaris_with_sanitized_commit.bundle`.

## [2026-11-10] v1.2.85 - Task Parking UI, Sidebar Tabs & Dedicated Filters
- **Matrix Canvas Toolbar Filter**:
  - Added dedicated Pause icon filter toggle in the top canvas toolbar with live parked items count badge.
  - Persisted filter toggle state in localStorage as `polaris_matrix_show_parked`.
  - Integrated `showParked` option into `src/lib/matrixNodeFilter.js` (Invariant 3b), allowing parked tasks on 2D quadrant canvas when filter is enabled, and hiding them when disabled by default.
- **Sidebar Tabs & Views**:
  - Restructured sidebar navigation into 5 dedicated top tabs with live counts: `Tasks` (active deployed tasks grouped by quadrant Q1-Q4), `Backlog` (unassigned capture bin), `Parked` (all parked tasks across the board), `Done` (completed tasks), and `Details` (selected task details).
  - Added top "Back" button in Details drawer returning to previous tab.
  - Retained collapsible parked tasks section in Backlog tray for 100% backward compatibility.
- **1-Click Park & Unpark Action Buttons**:
  - Added 1-click Pause icon button directly on all task cards and pills (canvas pills, deployed quadrant list cards, backlog cards, and Details drawer action bar).
  - High-visibility amber styling when parked (`text-amber-400 bg-amber-500/20 border-amber-500/40`), subdued outline when active (`text-nova/40 hover:text-amber-400 hover:bg-amber-500/10`). Hidden on child subtasks.
  - 1-click on active task immediately parks it (cascading to unfinished child tasks).
  - 1-click on parked task unparks it (immediate unpark to inbox for parent containers; unpark date picker modal with "No date" button for standalone tasks).
- **Test Suite & Verification**:
  - Added unit test coverage in `src/lib/matrixNodeFilter.test.js` and `src/components/views/MatrixCanvasView.test.jsx`.
  - Added subtask progress and mental load badge support for Parked tab cards, stable tab count badges during search filtering, and drawer deletion return navigation. All 48 test suites and 576 unit tests pass cleanly.

## [2026-11-08] v1.2.84 - Task Parking & Deadline Source System
- **Database Schema & Migrations (`tasks`)**:
  - Added `'parked'` to `tasks.status` check constraint (`inbox | active | in_progress | scheduled | done | archived | parked`).
  - Added `deadline_source` column to `tasks` (`text`, nullable, check in `'manual', 'auto'`).
  - Created migration `supabase/migrations/20261107170000_task_parking_and_deadline_source.sql`.
  - Documented new columns and status constraint in `docs/DATABASE_SCHEMA.md`.
- **Matrix Node Filtering & Consumer Immunity**:
  - `src/lib/matrixNodeFilter.js`: Added Invariant 3b excluding tasks with `status === 'parked'` from the 2D matrix plane regardless of deadline or quadrant.
  - `src/hooks/useWSJFScore.js`: Excluded parked tasks from active candidate scoring pool.
  - `src/hooks/useNudgeScheduler.js`: Excluded parked and archived tasks from overdue alert calculations.
  - `src/components/panels/RemindersPanel.jsx`: Excluded parked tasks from overdue reminder candidate items.
  - `src/components/panels/Timeline.jsx`: Excluded parked and archived tasks from milestone subtask timelines.
- **MatrixCanvasView UI & Interaction**:
  - Added Park Task / Unpark Task action button in Details drawer action bar, visible only on root tasks (hidden on child subtasks).
  - Added "Parked" option with Archive icon in Details drawer status dropdown.
  - Added amber `PARKED` badge on parked tasks in Backlog tray.
  - Parent Park Cascade: Cascades status = 'parked' and quadrant = null to unfinished subtasks. Unfinished children with deadline_source = 'auto' lose their deadlines, while manual deadlines and completed/archived subtasks remain untouched.
  - Parent Unpark: Immediately returns parent and unfinished subtasks to status = 'inbox', quadrant = null without opening date picker.
  - Standalone Unpark Modal: Features quick date chips and a "No date" button to return tasks to the unassigned backlog with deadline: null.
  - Backlog Tray Grouping: Grouped parked items in a dedicated collapsible "Parked Tasks" section with count badge and toggle.
  - Last Child Completion Popup: Triggered when the final active subtask is completed. When parent is parked, presents "Keep parked", "Complete parent", and "Unpark" choices.
  - Added persistent `ALL DONE` badge to Backlog items, Canvas card pills, and Details drawer subtasks header when 100% of a container's subtasks are completed.
  - Configured task creation and UI deadline edits to record `deadline_source: 'manual'`.
- **Database Cleanup & Script Hardening**:
  - Cleared undated parent bug on the 3 curriculum tasks (`Embedded Systems & C Firmware Mastery`, `Foundational Disciplines: Intellectual Frameworks`, `Applied Skills: Engineering, Security, Design & Rhetoric`) setting `quadrant: null`.
  - Hardened `scripts/lib/safe_supabase.js` and `scripts/task_triage.js` for safe database access.

## [2026-11-07] v1.2.83 - Dead Code Elimination & Repository Cleanup
- **Dead Component and Hook Pruning (`src/`)**:
  - Removed deprecated, unreferenced `src/components/TaskMatrix.jsx` (70KB legacy matrix component replaced by `MatrixCanvasView.jsx`).
  - Removed deprecated, unmounted `src/components/widgets/MusicPlayer.jsx` (retired in favor of Pomodoro-integrated audio).
  - Removed deprecated `src/hooks/useGoogleTasks.js` (Google Tasks OAuth sync retired in favor of native Dexie and Supabase task state).
  - Removed redundant `src/components/modals/NotificationSettingsModal.jsx` (superseded by direct `SettingsPanel.jsx` routing).
  - Preserved all components with test suites (`DailyTasks.jsx`, `newsDiversity.js`).
- **Obsolete Script Elimination (`scripts/`)**:
  - Safely backed up 11 obsolete one-off scripts to `private_backups/scripts/` and removed them from git tracking:
    - One-off migrations: `migrate_reading_tasks_to_media_log.js`, `migrate_subtasks_to_tasks.js`, `migrate_tasks_to_milestones.js`.
    - One-off runners and test scripts: `test_groq.js`, `test_scout.js`, `resync_today_plan.js`, `auto_patcher.js`.
    - Retired sprint scripts: `nest_ielts_tasks.js` (exam passed Oct 3, 2026; replaced by `nest_project_tasks.js`).
    - Obsolete persistence check: `verify_day_guide_persistence.js` (Sprint B tool covered by unit tests).
    - Legacy CLI ingestion pipes: `agent_outreach_insert.js`, `agent_scout_insert.js`.
- **Scratch Directory Removal**:
  - Backed up all untracked scratch debug tools and mockups (`scratch/check_active.js`, `scratch/check_ielts.js`, `scratch/check_ielts_direct.js`, `scratch/check_orphans.js`, `scratch/TaskMatrix_copy.jsx`, `scratch/architecture_review_20261007.html`) to `private_backups/scratch/` and removed `scratch/` folder.
- **Package.json and Documentation Alignment**:
  - Removed dead `"scout:report"` command pointing to non-existent `generate_starred_report.mjs`.
  - Updated `.agent/ARCHITECTURE.md`, `docs/ARCHITECTURE.md`, and `docs/COMPONENT_MAP.md` removing deleted component references.

## [2026-11-07] v1.2.82 - Documentation Reorganization & Working Tree Sanitization
- **Documentation Architecture & Modularization**:
  - Created modular technical specifications in `docs/features/`: `constellation_graph.md`, `focus_board.md`, `task_matrix.md`, `day_guide.md`, `morning_brief_scout.md`, `pomodoro_leveling.md` (incorporating `docs/LEVELING_ENGINE.md`), `daily_rituals_journal.md`, `curriculum_media.md`, `reachout_crm.md`, and `fitness_bridge.md`.
  - Rewrote `docs/FEATURES.md` as the master index catalog linking directly to modular specs in `docs/features/` and active plans in `docs/plans/`.
  - Consolidated active implementation plans under `docs/plans/`: `task_timer.md`, `morning_brief_tuning.md`, `task_parking.md`, `task_timer_search.md`, and `scout_category_tracker.md`.
  - Safely retired obsolete root and legacy docs: archived 12 completed plans and 4 redundant docs to `private_backups/docs_plans_archive/`, and removed `polaris_features_guide.md`, `docs/starred_opportunities_report.md`, and `docs/LEVELING_ENGINE.md`.
  - Retired `dev guides/` directory, moving `dev guides/curriculum_master_list.md` to `src/data/curriculum_master_list.md` and updating `scripts/side_quests.js`.
- **Private Data Sanitization & Backup Isolation**:
  - Archived one-off ingestion and sync scripts to `private_backups/scripts/` and removed them from git tracking (`scripts/ingest_embedded_curriculum.js`, `scripts/ingest_foundational_curriculum.js`, `scripts/ingest_applied_skills_curriculum.js`, `scripts/update_tracker_excel.js`, `scripts/deploy_masters_tasks.js`, `scripts/export_application_deadlines_ics.js`, `scripts/sync_milestones.js`, `scripts/verify_application_deadlines_ics.js`).
  - Added script ignore patterns to `.gitignore` to prevent future tracking leaks.
- **Database RLS Hardening & Live Verification**:
  - Created migration `supabase/migrations/20261107140000_fix_outreach_targets_rls.sql` revoking anon access on `outreach_targets`, dropping permissive `auth.uid() IS NOT NULL` policies, and enforcing strict `auth.uid() = user_id`. Dropped permissive legacy `auth only` and `allow update` policies across health tables (`meal_logs`, `workout_logs`, `weight_logs`, `mood_logs`, `supplement_logs`, `supplements`, `weekly_reports`).
  - Executed migration live against the production Supabase instance via the Management API. Verified that authenticated non-owner users and anon requests receive 0 rows or permission denied, while owner retains full access across all 21 outreach targets.
  - Audited all 62 public schema tables and private storage buckets (`journal-photos`), confirming rowsecurity is active everywhere with user-scoped isolation.
- **Git History Rewriting & Repository Sanitization**:
  - Rewrote git history with `git-filter-repo` using comprehensive replacement dictionary and message cleaner, eliminating personal names, emails, auth UIDs, and test score numbers across all commits.
  - Replaced author identities with `Anindita-SA <69839391+Anindita-SA@users.noreply.github.com>`.
  - Replaced em dash defaults with hyphens in `supabase/migrations/20260830062002_remote_schema.sql` ensuring 0 em/en dashes across all tracked files.
  - Pruned git reflogs and packed repository objects (`git reflog expire`, `git gc --prune=now`).
  - Created verified offline bundles in `private_backups/`.

## [2026-11-07] v1.2.81 - Pomodoro Timer Searchable Task Selector
- **Searchable Combobox Component (`src/components/widgets/TimerTaskSearch.jsx`)**:
  - Implemented an accessible, sleek combobox replacing native unscrollable OS selects in the Pomodoro Timer.
  - Supports live real-time filtering across titles and notes, quadrant badges (Q1, Q2, Q3, Q4, Today), completion checks, and estimated durations.
  - Provides categorized groups with scroll capping (`max-h-56`) when query is empty.
  - Supports quick clear (`X`), chevron dropdown toggle, full keyboard navigation (ArrowDown, ArrowUp, Enter, Escape, Tab), click-outside dismiss, and friendly empty state fallback ("Use '[query]' as focus topic").
  - Includes backward-compatibility for direct task ID selection events in unit tests.
- **Timer Integration (`src/components/widgets/PomodoroTimer.jsx`)**:
  - Integrated `TimerTaskSearch` in both the anchored timer widget and the fullscreen expanded view.
  - Preserved session comment syncing, task completion state, and automatic IO type classification (`classifyTaskType`).
- **Test Coverage (`src/components/widgets/PomodoroTimer.test.jsx`)**:
  - Added unit test suite covering task grouping, live keyword search, option selection, custom focus topic fallback, clear button, and keyboard navigation.
  - Verified all existing Pomodoro timer regression tests pass without errors.

## [2026-11-07] v1.2.80 - Scout Category Tracker (3-Day Rolling Window)
- **Database Schema & Migration (`scout_category_tracker`)**:
  - Created migration `supabase/migrations/20261107123000_create_scout_category_tracker.sql` establishing table `scout_category_tracker` with columns: `id`, `user_id`, `category`, `fetch_count`, `window_start_date`, `last_fetched_at`, `created_at`, `updated_at`, and unique constraint on `(user_id, category)`.
  - Enabled Row Level Security with authenticated user policies and explicit Data API grants to `authenticated` and `service_role`.
  - Documented `scout_category_tracker` in `docs/DATABASE_SCHEMA.md`.
- **Domain Logic & Query Synthesis (`src/lib/scoutCategoryTracker.js`, `scoutCategoryTracker.test.js`)**:
  - Implemented 3-day rolling window calculation (`getRollingWindowStatus`), automatic expiration handling, and lowest-count category detection (`getLowestCountCategories`).
  - Added dynamic Firecrawl search query synthesis for fellowship/grant opportunities (`buildFirecrawlOpportunityQuery`) and news items (`buildFirecrawlNewsQuery`), combining targeted category keywords with strict exclusion filters.
  - Added unit test suite in `src/lib/scoutCategoryTracker.test.js` covering rolling window expiration, lowest-count extraction, query generation, and count calculations (19/19 passing).
- **Edge Function Dynamic Crawling Integration (`scout-opportunities`, `generate-morning-brief`)**:
  - Created shared module `supabase/functions/_shared/scout_tracker.ts` handling window rollover, dynamic queries, and category count increments with graceful database fallbacks.
  - Updated `supabase/functions/scout-opportunities/index.ts` to dynamically target lowest-count categories via Firecrawl, incrementing category fetch counts upon successful ingestion.
  - Updated `supabase/functions/generate-morning-brief/index.ts` and `personal_prompts.ts` (`newsPrompt`) to pass 3-day rolling window scout targets and increment counts for selected news categories.
- **Settings UI (`src/components/panels/SettingsPanel.jsx`)**:
  - Added "Signals & Scout" tab and section in Settings with dedicated "Category Scout Tracker (3-Day Rolling Window)" card.
  - Displayed real-time 3-day counts (`X / 3d`), dynamic `NEXT FIRECRAWL TARGET` amber badge on lowest-count categories, `FETCHED TODAY` emerald badge on categories fetched today, and cycle progress indicator (`Window Day X of 3`).
  - Added interactive "Reset 3-Day Window" button allowing manual reset of rolling counts.
  - Added `scout_category_tracker` to JSON workspace backup tables.
- **Verification**:
  - All 47 vitest suites and 526 unit tests passing (100% pass rate).
  - Production build clean.
  - Zero em dashes, zero en dashes.

## [2026-11-07] v1.2.79 - Morning Brief News Scout & Anti-Repeat Optimization
- **Morning Brief 6-Pillar Expansion (`personal_prompts.ts`, `newsDiversity.js`, `generate-morning-brief/index.ts`)**:
  - Replaced legacy 5-pillar taxonomy with 6 canonical pillars:
    1. `Hardware, sensors & human-machine interface` (embedded systems, robotics, haptics, assistive tech, sensor nodes, power electronics).
    2. `Food systems & agritech` (sustainable agriculture, vertical farming, precision irrigation, hydroponics, soil health, crop robotics).
    3. `Nutrition science & wellbeing` (evidence-based nutrition, dietary science, metabolic health, lifestyle interventions, physical and mental wellbeing).
    4. `Tech & field implementation` (rural innovation, open hardware, environmental monitoring, conservation tools, appropriate technology).
    5. `Marine & ocean conservation` (oceanography, coastal ecology, blue carbon, marine science, reef restoration).
    6. `Community & grassroots ecology` (local and regional restoration, community-led stewardship, agroecology, indigenous environmental knowledge).
  - Explicitly banned pure pharmaceutical, genetic engineering, and cellular therapy topics in LLM prompts in favor of physical hardware, sustainable food growing, nutrition/wellbeing science, and field tech.
- **Feed Redundancy & Mapping Overhaul (`DEFAULT_FEEDS_BY_PILLAR`, `SOURCE_TO_PILLAR`)**:
  - Configured at least 2 verified, non-blocking RSS feeds per canonical pillar (Hackaday, TechXplore Robotics, TechXplore Hardware, AgFunderNews, Phys.org Agriculture & Plants, The Conversation Health & Wellbeing, ScienceDaily Nutrition, ScienceDaily Fitness & Wellbeing, Phys.org Engineering, TechXplore Tech News, Ocean Conservancy, Phys.org Oceanography, Phys.org Environment, Phys.org Ecology).
  - Enhanced `normalizeToPillar` to detect new domain keywords while maintaining backwards compatibility for historic brief entries (mapping legacy biotechnology to food systems and legacy health/medicine to nutrition & wellbeing).
  - Updated `isAnimalOrWildlifeStory` non-animal context regex to include nutrition, diet, food, agritech, hardware, robot, interface, wellbeing, mental health, and exercise to prevent false-positive wildlife classifications.
  - Eliminated fallback bias where unmapped feeds defaulted to Community Ecology by routing unmapped sources dynamically to the pillar with the fewest candidate items.
- **Zero Consecutive-Day Repeat Guarantee & 5-Day Frequency Tracking**:
  - Leveraged the 6-pillar pool (with 3 items selected daily) to achieve a mathematical zero-repeat guarantee across consecutive days: `maxYesterdayAllowed = Math.max(0, 3 - availableFreshPillars.length)`.
  - Implemented multi-day frequency tracking across the past 5 daily briefs, tallying appearance counts per pillar.
  - Updated `selectDiverseNewsItems` to prioritize fresh unrepresented pillars sorted ascending by 5-day frequency count, and sorted fallback passes B and C by frequency count to break static array index bias.
- **Verification**:
  - All unit tests in `src/lib/newsDiversity.test.js` updated to the 6 canonical pillars and passing (11/11 tests).
  - All 46 vitest suites and 506 unit tests passing (100% pass rate).
  - Production build clean with service worker precache.
  - Zero em dashes, zero en dashes.

## [2026-11-07] v1.2.78 - Daily Audit Directives Deployment & Scheduled Prompt Alignment
- **Daily Objectives Deployment (`scripts/deploy_daily_objectives.js`)**:
  - Built automated deployment script linking daily audit directives directly to Polaris:
    1. Parses Section 4 (Today's Directives: 3 Primaries and Quick Wins) from `docs/task_audit_report.md`.
    2. Matches target tasks in Supabase `tasks` table and updates their `deadline` to today's date (`status: 'active'`), preventing rollover tasks from remaining stuck in overdue status.
    3. Configures and upserts `daily_plan` (Slots 1, 2, 3) and `daily_plan_items` in Supabase, allocating Anchor slots (>= 60m) and Support slots with their required target boxes.
    4. Strictly respects Matrix Protection rules: max 3 primary tasks per day cap, zero arbitrary task dumping.
- **Scheduled Sidecar Prompt Alignment (`sidecar.json`)**:
  - Updated `C:\Users\anind\.gemini\config\sidecars\daily-polaris-task-audit-report\sidecar.json` to replace the legacy v1 prompt and 'no DB insertions' restriction with automated daily objective deployment via `scripts/deploy_daily_objectives.js`.
- **Skill Alignment (`.agents/skills/polaris-daily-audit/SKILL.md`)**:
  - Updated `polaris-daily-audit` skill documentation, template, and script mirrors with Step 2b for daily primary objectives deployment.
- **Verification**:
  - Deployed 3 primary slots and 5 items to Supabase `daily_plan` for 2026-11-07.
  - All 46 vitest suites and 505 unit tests passing (100% pass rate).
  - Production build clean in 6.65s (36 precache entries / 1,729.89 KiB).
  - Zero em dashes, zero en dashes.

## [2026-11-05] v1.2.77 - Canadian Professor Outreach Pipeline Ingestion & Orbit Reach Out Sync
- **Canadian Faculty Pipeline Ingestion (`outreach_targets`)**:
  - Ingested 4 new Canadian faculty targets from `docs/canadian_cold_email_drafts.md` into Supabase `outreach_targets` and `Masters_Tracker.xlsx`:
    1. Faculty Target 1 (University of British Columbia - ECE): Resonant converters, phase-shift modulation, and interleaved CLLC converters.
    2. Faculty Target 2 (Queen's University - ECE): Bidirectional DC-DC converter with direct power transfer.
    3. Faculty Target 3 (Target Univ B - ECE): Interlink converters and droop control for dual DC bus nanogrids.
    4. Faculty Target 4 (University of Toronto - MIE): Passive Irrigation Controller System (PICS) and decentralized solar-water systems.
  - Updated 4 existing Target Univ A targets with verified publication hooks (2024 - 2026 literature):
    - Target Univ A Target 1 (Target Univ ECE): SINDy microgrid identification and frequency control.
    - Target Univ A Target 2 (Target Univ Bioresource): Plant growth predictive modeling and sensor fusion.
    - Target Univ A Target 3 (Target Univ Bioresource): Spectral optimization and amber LEDs in CEA.
    - Target Univ A Target 4 (Target Univ ECE): Preserved live `sent` status (sent 2026-11-05, follow-up due 2026-11-12) while synchronizing verified source papers and profile URLs.
  - Total outreach targets in Supabase expanded from 17 to 21, visible directly in the Orbit -> Outreach view (`ReachOutView.jsx`).
- **Tracker Synchronization (`Masters_Tracker.xlsx`)**:
  - Synchronized `Cold Mail Pipeline` sheet with all 4 new Canadian targets and updated sent/follow-up tracking for Target Univ A Target 4.
- **Verification**:
  - All 46 vitest suites and 505 unit tests passing (100% pass rate).
  - Production PWA build clean (36 precache entries / 1,729.89 KiB).
  - Zero em dashes, zero en dashes.

## [2026-11-04] v1.2.76 - Focus Task Navigation, Outreach Nesting, Posture Check & Subtask View Filtering
- **Focus Task Navigation to Matrix Canvas (`src/components/panels/RemindersPanel.jsx`)**:
  - Wired task click navigation to `activeTask`, `ongoingTask`, and `nextTask` cards, matching the existing behavior of "Needs Attention" items.
  - Clicking any Focus Task card sets `polaris_pending_nav_task_id`, dispatches `nav-task-details`, and triggers `onOpenDayGuide()` to switch to the Matrix Canvas and center on the task card.
  - Action buttons (`Start`, `Play`, `Pause`, `Mark Done`, checkmark) preserve click propagation isolation so task execution remains immediate.
  - Added unit test coverage in `RemindersPanel.test.jsx`.
- **Outreach Tab Redundancy Elimination (`src/components/layout/BottomNav.jsx`, `HUD.jsx`, `FitnessBridge.jsx`, `Dashboard.jsx`)**:
  - Removed top-level `reach_out` tab from bottom navigation bar and desktop HUD.
  - Confirmed and preserved Outreach nesting inside Orbit (`FitnessBridge.jsx`), with `defaultSubTab` prop support and `localStorage` state persistence.
- **Database Restorations (Supabase)**:
  - Restored `Posture check` recurring nudge in `nudges` table (`60m` interval, active).
  - Restored 4 child subtasks under parent `[redacted-uuid]` (`Faculty referee LOR draft final review & dispatch`):
    1. Outline core academic strengths and courses taken under faculty referee (10m, low load).
    2. Draft 1-page LOR text detailing project contributions and academic standing (20m, medium load).
    3. Format on institutional letterhead template and verify contact info (10m, low load).
    4. Transmit draft to faculty referee for review and endorsement (10m, low load).
- **Subtask Isolation in Daily Views (`src/components/widgets/DayPlanBoard.jsx`, `TodaysTasksShuffle.jsx`, `DayGuideView.jsx`)**:
  - Excluded leaf child subtasks (`parent_task_id != null`) from Quick Wins, TodaysTasksShuffle candidate pool, and AuditorPanel candidate pool, preventing backlog subtask flooding.
- **Verification**:
  - All 46 vitest suites and 505 unit tests passing (100% pass rate).
  - Production PWA build clean (36 precache entries / 1,729.78 KiB).
  - Zero em dashes, zero en dashes.

## [2026-11-04] Daily Priorities Alignment & Quick Wins Deployment
- **Daily Priorities Reconciliation (Today: Wednesday, Nov 4, 2026)**:
  - Reconciled today's 3 primary tasks in Supabase:
    - Primary 1 (P0): `Draft 1-page conducted EMI paper proposal & scope pitch for faculty advisor` (`[redacted-uuid]`, 30m, Medium load, `urgent_important`, deadline `2026-11-04`).
    - Primary 2 (P0 Core Focus): `Integrate 50-ohm LISN blocks & parasitical coupling into DAB Simulink model` (`[redacted-uuid]`, 120m, High load, `urgent_important`, deadline `2026-11-04`).
    - Primary 3 (P0): Created and scheduled `Faculty referee LOR draft final review & dispatch` (`[redacted-uuid]`, 30m, Medium load, `urgent_important`, deadline `2026-11-04`).
  - Deployed today's 2 Quick Wins into active state with deadline `2026-11-04` (< 10 min each):
    - Quick Win 1: `Faculty target (Target Univ (ECE))` (`[redacted-uuid]`, 10m, Low load, `important_not_urgent`).
    - Quick Win 2: `Faculty target (Imperial College London (Energy Futures Lab))` (`[redacted-uuid]`, 10m, Low load, `important_not_urgent`).
    - Set outreach wave parent container (`[redacted-uuid]`) deadline to null to strictly protect the 3-primary daily cap rule.
  - Parked domestic chore remnants:
    - `Sort the documents on your cupboard (throw the unimportant ones)` (`[redacted-uuid]`) set to `category: 'domestic'`, `deadline: null`, `quadrant: null`.
    - Retired stale `2026-11-03` cupboard plan row (`[redacted-uuid]`) to status `skipped`.
  - Created `daily_plan` and `daily_plan_items` for `plan_date = '2026-11-04'`:
    - Slot 1 (Anchor): Faculty advisor Conducted EMI Paper parent (`8255fd8b-...`, 10 target boxes / 150m), holding Proposal (30m) and LISN Simulink (120m).
    - Slot 2 (Support): Faculty referee LOR dispatch (`b56671b3-...`, 2 target boxes / 30m).
    - Slot 3 (Support): Canadian & UK Outreach Wave parent (`ab025708-...`, 2 target boxes / 20m), holding 2 faculty targets (10m each).
- **Domain Module Updates (`src/lib/agendaPrioritizer.js`, `src/lib/dayPlanCreator.js`)**:
  - Updated `DEFAULT_AUDIT_PRIMARIES` to match today's agreed canonical targets: Proposal, LISN Simulink, faculty referee LOR dispatch.
  - Removed outdated `sketch` keyword matching from `getAuditRank`, replacing with conducted EMI / LISN / research proposal / Simulink simulation, faculty referee LOR review/dispatch, and engineering case studies.
  - Added domestic chore guard to `filterEligibleCandidates` in `src/lib/dayPlanCreator.js` (`task.category === 'domestic' || task.category === 'chores'`) to prevent domestic chores from auto-populating daily plan slots.
- **Test Suite Updates**:
  - Updated `src/lib/agendaPrioritizer.test.js` and `src/components/widgets/TodayAgendaWidget.test.jsx` to test and assert the new canonical targets.
  - All 46 test files and 503 tests passing (100% pass rate). Production build passing in 9.65s (37 precache entries / 1,729.25 KiB).

## [2026-11-04] Database & Strategy Alignment Reconciliation
- **Database & Strategy Alignment**:
  - Reconciled Supabase `milestones` table: rescheduled `Conducted EMI/EMC Filter Design & Simulation Study (faculty advisor)` to `2026-11-10` in progress, `Portfolio Site: Replace Placeholders with Real Engineering Projects` to `2026-11-15` in progress, and `Agri Solar Energy Survey Paper (Collaboration & Synthesis)` to `2026-11-20` in progress.
  - Cancelled duplicate `EMI / Power Converter Research Placement` and dropped `Aalto University CoID & Finland Scholarship Cutoff`.
  - Updated notes and titles for `Target MSc Program 1`, `Target MSc Program Cutoff`, `Target MSc University Excellence Scholarship (MSc Biosystems Engineering)`, and `Fellowship MSc SSIs Application Cutoff` to reflect Core P0 status and technical engineering tracks.
  - Re-scoped all 5 faculty advisor paper subtasks under parent `[redacted-uuid]` to the Conducted EMI/EMC workflow: 1-page proposal pitch, 50-ohm LISN modeling, CM/DM noise separation (150kHz - 30MHz), CISPR Class B limit verification, and manuscript drafting.
  - Purged obsolete IPD sketching intensive tasks and faculty outreach, updating portfolio tasks to engineering case studies (CHAARG, Concrete Speaker, Deskimon, Polaris).
  - Cleared overdue task debt from 29 down to 0: parked domestic chores, removed artificial daily deadlines on individual outreach tasks, completed finished feature tasks, and staggered active academic deadlines.
  - Backfilled `tasks.milestone_id` across 49 parent and child tasks to link daily execution directly to long-term admission and research deadlines.
- **Audit & Nesting Script Enhancements**:
  - `scripts/audit_query.js`: Added `'Target MSc'` and `'ssis'` to `p0Keywords`, added `'politecnico'` to `p1Keywords`, and added `m.status !== 'cancelled'` filter to exclude dropped milestones from the 90-day pace calculation.
  - `scripts/nest_project_tasks.js`: Updated canonical parent matching titles for CHAARG hardware/documentation and faculty advisor paper, eliminating mock duplicate parent creation and self-reparenting.
- **Verification**:
  - 46 test suites and 503 unit tests passing in vitest (100% pass rate); clean Vite PWA production build in 9.69s (37 precache entries / 1,727.66 KiB); 0 em dashes, 0 en dashes.

## [2026-11-03] Sprint C2: Daily Plan Board UI with Opt-In Feature Flag (v1.2.74)
- **One-Time Dev Plan Repair Tool (src/lib/resyncTodayPlan.js, src/main.jsx)**:
  - Created fixTodayPlan strictly locked to 2026-11-03, exposed via window.__fixTodayPlan in dev mode.
  - In-place updates of Slot 2 (2537be39 updated to parent 28a6d124, target_boxes 4, swapped_from null) and Slot 3 (4305377a updated to parent 8255fd8b, target_boxes 2, swapped_from null).
  - Never deletes or inserts daily_plan rows.
  - Inserts the 2 corresponding daily_plan_items via offlineInsert and flushes queue via flushQueue().
  - Runtime safety guard aborts without writing if any of the 3 plan rows has done_boxes > 0 or status !== 'planned'.
  - Added unit test suite in src/lib/resyncTodayPlan.test.js covering safety aborts, parameter locking, in-place updates, items insertion, and remote counts verification.
- **User Settings Sync Bug Fix (src/lib/offlineApi.js, src/lib/offlineApi.test.js)**:
  - Exempted user_settings table from numeric ID rewrite in validateRowPayload. Because remote user_settings uses integer primary key (id: 1) by design, it was previously rewritten to random UUIDs on every pull, causing orphaned rows to accumulate in Dexie under the 25% deletion guard.
  - Audited all 40 synced tables: confirmed user_settings is the only table in the system with an integer primary key; all other 39 tables use UUID primary keys.
  - Added unit test in src/lib/offlineApi.test.js verifying user_settings preserves integer id: 1 while other tables rewrite numeric IDs.
- **Box Model Refactor: Done Boxes Single Source of Truth (src/hooks/useDailyPlan.js, docs/DATABASE_SCHEMA.md)**:
  - Made done_boxes the single source of truth for slot tallies.
  - Tapping a box sets done_boxes directly (tick: +1, untick: -1, floor 0).
  - Checking a subtask sets done_boxes = max(done_boxes, ceil(sum of ticked subtask minutes / 15)).
  - Unticking a box lowers done_boxes and stays lowered even if ticked subtasks cover more boxes.
  - Stopped reading and writing manual_boxes across all runtime code paths. Column marked deprecated in DATABASE_SCHEMA.md.
  - Pomodoro timer completion increments done_boxes directly by 1.
- **SwapSlotModal Exclusion & Safety (src/components/widgets/dayplan/SwapSlotModal.jsx, src/components/widgets/DayPlanBoard.jsx)**:
  - Excluded the slot's current parent task from candidate selection in SwapSlotModal, preventing redundant self-swapping.
  - Added fallback to plan.task_id when parentTask is pending hydration.
- **Sync Recovery Engine (src/lib/resyncTodayPlan.js, scripts/resync_today_plan.js)**:
  - Created resyncTodayPlan and inspectSyncErrors for 2026-11-03 plan recovery.
  - Re-enqueues local daily_plan_items and updates mismatched daily_plan rows, flushes queue, and clears replayed entries from db.sync_errors.
  - Created scripts/resync_today_plan.js CLI for remote status audits.
- **Feature Flag System (src/components/widgets/DayPlanBoard.jsx, src/components/views/DayBriefView.jsx)**:
  - Added polaris_ff_new_board feature flag (default: false, OFF). Legacy TodayAgendaWidget remains the default active agenda until explicitly opted into.
  - Added board mode toggle in DayBriefView header allowing immediate switching between Legacy and New (C2) board views.
  - In new board mode, Curated Opportunities is omitted from the Day Brief flow and Tech Signals (News) is collapsed into a footer drawer toggle ([+ Show Tech Signals (N)]).
- **TimeboxRow Component (src/components/widgets/dayplan/TimeboxRow.jsx)**:
  - 44px minimum tap targets on all chips (min-h-[44px] min-w-[44px]).
  - Shows 15m default interval for full boxes; displays remainder minutes on the final box if total minutes is not a multiple of 15 (e.g., 20m -> 15m + 5m).
  - Visual indicators for filled vs unfilled boxes using high-contrast amber accents and solid colors (zero gradients).
- **SubtaskRow Component (src/components/widgets/dayplan/SubtaskRow.jsx)**:
  - 44px tap target checkboxes with strikethrough and opacity dimming on completion.
  - Renders ~ prefix on estimated duration when estimate_source === 'heuristic' (e.g., ~30m).
  - Displays subtask title and duration badge.
- **SlotCard Component (src/components/widgets/dayplan/SlotCard.jsx)**:
  - Distinct styling for Anchor (Slot 1, 2px amber border, primary prominence), Support (Slots 2 and 3), and Bonus (Slot 4, dashed border outside cap).
  - Displays project breadcrumb, parent task title, chosen subtasks list, timebox chip row, Start Focus button, and Swap trigger.
  - Retains completed cards in place struck through until midnight with cleared badge.
- **SwapSlotModal Component (src/components/widgets/dayplan/SwapSlotModal.jsx)**:
  - Mobile-first modal for swapping slot assignments in-place.
  - 44px tap targets for candidate selection from open parent tasks in the backlog.
- **RoutineDrawer Component (src/components/widgets/dayplan/RoutineDrawer.jsx)**:
  - Collapsed drawer for daily routines (habits and daily checks).
  - Header displays separate completion fraction (e.g., 1/2 done), independent of primary focus slot progress.
  - 44px tap targets for toggling habits and daily tasks.
- **DayPlanBoard Component (src/components/widgets/DayPlanBoard.jsx)**:
  - Single-column max-w-3xl container, strictly two heading sizes, 4-point spacing scale.
  - Header strip displaying current date, active mode, energy tier selector pills ([Low] [Medium] [High] [Unwell]), and primary focus slot progress bar.
  - Collapsible drawers for Pool (Backlog) and Quick Wins (low mental load tasks).
  - Floating 6-second auto-expiring Undo toast for slot auto-completions.
- **Test Suite & Verification (src/components/widgets/DayPlanBoard.test.jsx, src/components/views/DayBriefView.test.jsx)**:
  - Added 15 new unit and integration tests covering feature flag toggling, 44px tap targets, zero gradients, slot cards, routine drawer, swap modal, and undo toast.
  - Full test suite: 44 test files / 490 tests passing (100% pass rate). Production build clean in 7.43s.

## [2026-11-03] Sprint C1: Daily Plan Board Foundations & Reactive Engine (v1.2.73)
- **SQL Migration (supabase/migrations/20261102190000_create_daily_plan_items.sql)**:
  - Added manual_boxes column to daily_plan (INT NOT NULL DEFAULT 0).
  - Created daily_plan_items table (id, user_id, plan_id, task_id, position, completed_by_slot, created_at, UNIQUE on plan_id + task_id).
  - Configured Row Level Security with double-ownership verification on INSERT and UPDATE (auth.uid() = user_id AND plan_id belongs to auth.uid() in daily_plan AND task_id belongs to auth.uid() in tasks).
  - Added explicit PostgREST Data API grants for authenticated and service_role.
  - Added performance indexes on plan_id, user_id, task_id, and (plan_id, position).
- **Dexie Store Version 13 & Sync Engine Registration (src/lib/offlineStore.js, src/lib/syncManager.js)**:
  - Upgraded Dexie store to version 13 with daily_plan (manual_boxes indexed) and daily_plan_items ([plan_id+task_id] compound index).
  - Registered daily_plan_items in SYNC_TABLES for offline synchronization.
- **Deterministic Day Plan Creator Engine (src/lib/dayPlanCreator.js)**:
  - Implemented computeDeterministicScore with code-only formula: Score = Value + Urgency + RolloverBonus (size denominator removed; size only decides slot fit).
  - Implemented candidate filtering: strictly parent tasks (parent_task_id === null), open, not archived, milestone not done. Leaf subtasks strictly excluded.
  - Implemented slot allocation: Anchor (Slot 1) requires open_minutes >= 60 (or top scorer overall); Support (Slots 2 & 3) prioritizes tasks with deadline <= 48h; Bonus (Slot 4) receives next candidate.
  - Subtask selection: ordered by position ASC, created_at ASC, id ASC. Unestimated subtasks pre-filled with local heuristic at creation time with estimate_source = 'heuristic' (~ marker); heuristic is never executed at render time.
  - Added executeSprintCCutover({ userId, todayStr }) to purge today's legacy leaf rows and associated streams.
- **Reactive Day Plan Hook (src/hooks/useDailyPlan.js)**:
  - Dexie liveQuery observing db.daily_plan, db.daily_plan_items, and db.tasks in a single transaction.
  - Zero localStorage plan state: retired polaris_timeboxes_*, polaris_tracks_*, polaris_today_order_*, polaris_primary_candidates_*.
  - Local timezone midnight rollover timer and visibilitychange listener.
  - Mathematics: done_boxes = Math.max(manual_boxes, Math.ceil(sum(ticked_subtask_minutes) / 15)).
  - Slot clearance and parent completion rule: clearing slot auto-completes chosen subtasks; parent completes ONLY IF all child subtasks are done.
  - Selective reversible untick: reopening a slot reopens ONLY subtasks with completed_by_slot === true; manual checkoffs remain completed.
  - XP delta discipline: applyPlanXpDelta awards exactly 10 * done_boxes.
  - Single focus logging: centralized in logFocusSession writing to pomodoro_logs and io_logs with plan_id.
  - In-place swap: updates daily_plan row in place with swapped_from = oldTaskId and replaces daily_plan_items.
- **Unit & Sync Loop Test Suite (src/lib/dayPlanCreator.test.js, src/hooks/useDailyPlan.test.js, src/lib/syncLoopDayPlan.test.jsx)**:
  - Added 34 new tests across plan creation, reactive hook behavior, selective untick, and write loop discipline. All 43 test files and 475 tests passing (100% pass rate).

## [2026-11-02] 4-Track Applied Skills Curriculum & 3 Media/Literature Books Ingestion (v1.2.72)
- **Media & Literature Database Additions (src/data/curriculumDefaults.js, scripts/ingest_applied_skills_curriculum.js)**:
  - Added 3 verified books to SEED_MEDIA_LOG and synced into Supabase media_log with canonical Goodreads URLs, genre tags, and one-line takeaways:
    * "How to Kill Men and Get Away With It" by Katy Brent (Dark Comedy Thriller | status: want_to)
    * "I Who Have Never Known Men" by Jacqueline Harpman (Dystopian / Speculative Fiction | status: want_to)
    * "One of the Good Guys" by Araminta Hall (Psychological Thriller | status: want_to)
- **Applied Skills Curriculum (src/data/curriculumDefaults.js, src/components/curriculum/CurriculumView.jsx)**:
  - Added master curriculum "Applied Skills: Engineering, Security, Design & Rhetoric" (68h) with 4 specialized tracks covering 28 trackable checkbox tasks and 14 verified canonical resources:
    * Track A: Electrical Engineering & Digital Logic Mastery (8 tasks, 24h - Ben Eater 8-bit CPU, The Engineering Mindset, eater.net, Derive Notes)
    * Track B: Hands-On Cybersecurity & Systems Defense (7 tasks, 18h - freeCodeCamp Kali Linux, Hacker Joe Wireshark, Attack Chaining Lab, roadmap.sh)
    * Track C: Persuasive Rhetoric & Narrative Writing (6 tasks, 18h - Harvard Rhetoric PLL, Open University OpenLearn modules)
    * Track D: Industrial Product Design 7-Day Rapid Sketching Intensive (7 tasks, 8h - Jackie Create daily ideation drills)
  - Implemented interactive track filter bar in CurriculumView with individual track tabs for all 4 tracks (All 28, Track A: EE & Digital Logic 8, Track B: Cybersecurity 7, Track C: Rhetoric & Writing 6, Track D: Design Sketching 7), active slice badge, and filter reset.
- **Matrix Protection & Tasks Integration (scripts/ingest_applied_skills_curriculum.js)**:
  - Synced 4 curriculum chapters into curriculum_chapters.
  - Created master container task (4,080 min) and 4 child track tasks in tasks table with status 'inbox', deadline null, and quadrant null to respect the 14-day overlook and 3-primary daily cap rules.
- **Unit Testing & Verification**:
  - Added tests in CurriculumView.test.jsx verifying Applied Skills dashboard rendering, 4 track cards, and interactive track filtering. All 40 test files and 441 unit tests passing.

## [2026-11-02] 8-Track Foundational Disciplines Curriculum & 24 Verified Media/Literature Assets Ingestion (v1.2.71)
- **Media & Literature Master Inventory (src/data/curriculumDefaults.js, scripts/ingest_foundational_curriculum.js)**:
  - Added 24 verified assets across 8 disciplines (8 Books, 8 Video/Lecture Series, 8 Interactive Exploration Portals) to SEED_MEDIA_LOG and synced into Supabase media_log with canonical URLs, tags, and one-line takeaways.
  - Curated assets: Russell, Harford, Gombrich (Art History), Feynman, Gombrich (History), Strogatz, Sandel, Pinker, Yale PHIL 176, MRU Microeconomics, Smarthistory, PBS Space Time, Yale HIST 210, 3Blue1Brown Linear Algebra, Harvard Justice, Crash Course Linguistics, SEP, CORE Econ, The Met, PhET, World History Encyclopedia, Project Euler, Yale PLSC 114, and WALS.
- **Foundational Disciplines Curriculum (src/data/curriculumDefaults.js, src/components/curriculum/CurriculumView.jsx)**:
  - Added master curriculum "Foundational Disciplines: Intellectual Frameworks" (200h) with 8 modules/tracks covering 63 trackable checkbox tasks and 24 verified resources.
  - Implemented interactive track filter bar in CurriculumView with individual track tabs for all 8 tracks (T1 Philosophy, T2 Economics, T3 Art History, T4 Physics, T5 History, T6 Mathematics, T7 Politics, T8 Linguistics), active count badge, and filter reset.
- **Matrix Protection & Tasks Integration (scripts/ingest_foundational_curriculum.js)**:
  - Synced 8 curriculum chapters into curriculum_chapters.
  - Created master container task and 8 child track tasks in tasks table with status 'inbox', deadline null, and quadrant null to respect the 14-day overlook and 3-primary daily cap rules.
- **Unit Testing & Verification**:
  - Updated CurriculumView unit tests to verify 8 tracks and filter tabs. All 40 test files and 438 unit tests passing. Clean Vite PWA build (5.93s).

## [2026-11-01] Sprint B.6c: Remote Deletion Safety Guards, Queue Decoupling, and Practice Scores Isolation (v1.2.69)
- **Remote Deletion Safety Guards (src/lib/syncManager.js)**:
  - Enforced strict deletion preconditions in pullData: delete-missing-rows runs only when the remote request succeeds with no error, returned count is below the page limit (PULL_PAGE_LIMIT = 1000), and response is not empty while local rows exist for that user.
  - Implemented 25% deletion threshold: never deletes more than 25% of a table's local rows in one pull. If attempted deletions exceed 25%, skips deletion entirely and logs a dev warning.
  - Pending sync queue protection: rows with a pending mutation in _syncQueue are excluded from deletion even if absent in remote response.
- **Write Queue Decoupled from Pull Cooldown (src/lib/syncManager.js)**:
  - Decoupled offline write queue flushing from the 60-second pull cooldown in handleOnline. Reconnecting triggers immediate flushQueue() and pruneDLQ(), while the full table pull remains subject to the 60-second cooldown.
- **Module State & Sign-Out Hygiene (src/lib/syncManager.js, src/hooks/useAuth.jsx)**:
  - Added clearSyncManager() resetting currentUserId, lastFullPullTime, fullPullPromise, flushPromise, retryAttempt, clearing missingTables, and removing the active online event listener.
  - Lifted initializedUserId in useAuth to module level, cleared immediately on signOut() and null auth events. Signing in as a different user triggers an immediate full pull.
- **PracticeScoreTracker Offline Fallback & Isolation (src/components/curriculum/PracticeScoreTracker.jsx, src/lib/missingTables.js, src/lib/offlineApi.js)**:
  - PracticeScoreTracker checks isTableMissing('practice_scores') and bypasses all remote Supabase and offlineApi sync calls (load, add, delete), displaying local defaults and caching to localStorage.
  - offlineSelect Supabase fallback explicitly checks !isTableMissing(table) to avoid redundant 404 network queries.
- **End-of-Pull Telemetry (src/lib/syncManager.js)**:
  - Added dev-only console line at the end of each pull reporting rows written, rows deleted, and events dispatched per table.
- **Verification & Test Bench (src/lib/syncResilience.test.js, src/components/curriculum/PracticeScoreTracker.test.jsx)**:
  - Added 9 new unit tests covering: remote error response, empty response with local rows, truncated page at 1000 limit, normal deletion (<= 25%), deletion threshold (> 25% skipped with warning), pending queue protection, offline edit reconnect during cooldown (immediate write), sign-out state clearing and user switch pull, and missingTables Supabase call bypass.
  - Full test suite: 40 test files / 437 unit tests passing (100% pass rate). Production PWA build clean.

## [2026-11-01] Sprint B.6b: Sync Loop Hardening, Idempotency, and Migration Hygiene (v1.2.68)
- **SyncManager Idempotency and Pull Cooldown (src/lib/syncManager.js, src/hooks/useAuth.jsx)**:
  - Made initSyncManager idempotent per user id: clears previous online event listeners before adding new ones and maintains currentUserId module state.
  - In useAuth, re-initialization occurs only when user id changes, completely ignoring TOKEN_REFRESHED and repeated SIGNED_IN events for the same user.
  - Enforced a 60-second minimum interval between full pulls across all triggers (auth init, online events, manual refreshes).
  - Added dev-only logs (import.meta.env.DEV) at every pull start reporting trigger reason, table, and user id.
- **Differential Reconciliation and Remote Deletions (src/lib/syncManager.js)**:
  - pullData compares incoming remote records against local Dexie state (content and id matching).
  - Updates Dexie and dispatches polaris-tasks-changed or polaris-io-logs-changed only when records are added, modified, or deleted.
  - When records for the user are deleted remotely, safely removes corresponding local records in Dexie while protecting pending unsynced offline mutations.
  - Removed unconditional polaris-tasks-changed event dispatch previously executed at the end of every sync.
- **Missing Tables Circuit Breaker & Exponential Backoff Retries (src/lib/syncManager.js)**:
  - Maintains a session-level missingTables set. Missing tables returning 404 (PGRST205 / 42P01) are recorded once and skipped on future pulls as clean no-ops without error logs or sync retries.
  - Failure retries use exponential backoff with jitter (capped at 5 minutes), applied strictly to genuine network failures and not to normal pulls.
- **Removed get_user_data RPC Path (src/lib/syncManager.js, supabase/unapplied/)**:
  - Completely removed the get_user_data RPC query code path from syncManager. Full pulls query tables directly in 5-table chunks.
  - Moved supabase/migrations/20260928204600_create_sync_rpc.sql to supabase/unapplied/.
  - Moved the three practice_scores migration files (20260914190000, 20260920205000, 20260928204500) to supabase/unapplied/ pending review.
- **Morning Sequence Event Filtering (src/hooks/useMorningSequence.js)**:
  - useMorningSequence strictly filters data change events, reacting only when detail.table === 'morning_briefs' and ignoring all task events.
- **Removed Mount-Time Estimate Auto-Fill (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Removed the background useEffect that auto-filled heuristic estimates on unestimated primaries during mount. Estimates now populate only on explicit user click.
- **Slot Derivation Discipline (src/lib/dayGuidePersistence.js, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Derived slot assignment from the primary runway index (slot = Math.max(1, Math.min(3, runwayIndex + 1))). Primaries are strictly constrained to slots 1..3 and never assigned slot 4.
- **Reproduction & Resilience Test Bench (src/lib/syncLoopReproduction.test.jsx, src/lib/syncResilience.test.js, src/lib/dayGuidePersistence.test.js)**:
  - Extended reproduction test: verified 5 auth events (TOKEN_REFRESHED, SIGNED_IN) and 3 online events within 60s result in exactly 1 full pull with real syncManager and zero RPC calls.
  - Added fixture tests confirming remote deletions remove local Dexie rows and slot derivation assigns correct runway indices.
  - Full test suite: 40 test files / 427 unit tests passing (100% pass rate). Production PWA build clean.

## [2026-10-31] Sprint B.4: Single Source of Truth for Box Counts, Manual Overrides, and Plan Reconciliation (v1.2.67)
- **Single Source of Truth for Box Count (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Unified chip rendering, daily_plan.target_boxes, and auto-complete threshold into a single canonical resolver `getTaskTargetBoxes(task, track)`.
  - Fixed divergence where a 5-minute task previously rendered 2 chips (from stale taskTracksMap or rawTracks) while handleChipClick auto-completed after 1 chip.
- **Manual Box Count Override & Persistence (src/components/widgets/TodayAgendaWidget.jsx, src/lib/dayGuidePersistence.js, src/lib/offlineStore.js)**:
  - Added `daily_plan.target_overridden` (boolean NOT NULL DEFAULT false) to Dexie v12 store and persistence layer.
  - When a task estimate changes, target_boxes recomputes as Math.max(1, Math.min(8, Math.ceil(estimate / 15))) unless target_overridden is true.
  - Clicking `+` or `-` buttons sets `target_overridden: true`, dynamically finds available slots (1..4) to prevent constraint 23505 collisions, and preserves manual user adjustments across subsequent re-renders or estimate recalculations.
- **Sub-15-Minute Task Discipline (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Tasks with an estimate of 15 minutes or less do not display a tally box row; only the master checkbox is rendered.
  - Auto-complete is strictly bypassed for sub-15-minute tasks, eliminating premature auto-completion and micro-task box clutter.
- **On-Load Estimate & Daily Plan Reconciliation (src/lib/dayGuidePersistence.js, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Implemented `reconcileDailyPlanEstimates({ plans, tasks, userId, todayStr })` executing on initial day plan load.
  - Scans active daily plans: if `!plan.target_overridden` and the task estimate has updated since the row was written, reconciles `target_boxes` in state, daily_plan, daily_plan_streams, and localStorage. Prevents stale plan rows from locking a 5-minute task into 3 boxes.
- **Migration File Sequence Alignment (supabase/migrations/20261031183000_sprint_b2_fixes.sql)**:
  - Rewrote the B.2 migration file to mirror the exact human execution sequence applied by hand: 1) DROP existing check constraints and NOT NULL on day_state.energy_tier, 2) UPDATE data (mapping 'Unwell' to unwell = true, lowercase values), 3) ADD new check constraints and NOT NULL, 4) ADD auto_completed and target_overridden columns with Data API grants.
- **Fixture Tests & Verification**:
  - Full test bench: 38 test suites / 423 unit tests passing (100% pass rate). Production build succeeded in 8.68s.
  - Comprehensive fixtures added in TodayAgendaWidget.test.jsx and dayGuidePersistence.test.js for box count equality, manual override preservation, sub-15m box hiding, and on-load estimate reconciliation.

## [2026-10-31] Sprint B.3: Done-Today Retention and Undo Toast (v1.2.66)
- **Done-Today Task Retention (src/hooks/useTodaysTasks.js)**:
  - Fixed dropped "done-but-not-due-today" case: updated activeMatrixTasks filter to retain completed tasks (status === 'done') when deadline === todayStr, or completion_dates contains todayStr, or todayPlanTaskIds.has(t.id) via daily_plan.
  - Updated toggleComplete to append todayStr to completion_dates when completing, and strip it when uncompleting, persisting to tasks.
  - Refactored combined.sort to preserve list position by sorting primarily by sort_order ASC and created_at ASC without pushing completed tasks to the bottom.
- **6-Second Undo Completion Toast (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Added an Undo toast banner appearing for 6 seconds upon any completion (manual or auto).
  - Cleaned up timers on unmount, dismiss, or consecutive completions.
  - Clicking Undo reopens the task: for auto-completions, it unticks the triggering box, reverses XP via applyPlanXpDelta (delta -10), unlogs focus time, and calls toggleComplete with skipXP: true; for manual completions, it reopens the task and reverses completion XP.
- **Fixture Tests & Defense-in-Depth (src/components/widgets/TodayAgendaWidget.test.jsx, src/hooks/useTodaysTasks.test.js)**:
  - Added fixture test ticking the only box on a 1-box task, asserting the row remains visible and struck through (line-through), displaying the Undo toast, and verifying clicking Undo reopens the task, unticks the box, and reverses XP delta.
  - Added test in useTodaysTasks.test.js confirming tasks with future deadlines completed today are retained in tasks.
  - Added defensive guards against null titles during deduplication and enforced user_id validation in fillTaskEstimate.

## [2026-10-31] Sprint B.2: Auto-Complete, XP Delta Path, Pomodoro Linkage, and Dev Tools (v1.2.65)
- **day_state Live Schema Inspection & Migration (supabase/migrations/20261031183000_sprint_b2_fixes.sql)**:
  - Inspected live PostgreSQL catalogs via PostgREST OpenAPI and confirmed day_state contains (id, user_id, day, energy_tier, unwell, created_at, updated_at). Confirmed mode, energy, and notes do not exist.
  - Authored non-applied corrective SQL migration 20261031183000_sprint_b2_fixes.sql converting energy_tier check constraint to lowercase ('low', 'medium', 'high') without 'Unwell', and remapping existing 'Unwell' records to unwell = true.
- **Auto-Complete & Manual Completion Immutability (src/components/widgets/TodayAgendaWidget.jsx, src/lib/dayGuidePersistence.js, src/hooks/useTodaysTasks.js)**:
  - Added daily_plan.auto_completed (boolean NOT NULL DEFAULT false) to Dexie v11 store and persistence layer.
  - When tally done_boxes reaches target_boxes on an uncompleted primary, marks task done through toggleComplete with skipXP: true (no second XP award) and sets auto_completed = true.
  - Unticking below target reopens the task ONLY if auto_completed is true.
  - Manual completions via checkbox explicitly set auto_completed = false, ensuring they are never reopened by subsequent tally unfill operations.
- **XP Delta As The Only Path (src/lib/dayGuidePersistence.js, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Implemented applyPlanXpDelta(plan, nextDoneBoxes, addXP), computing delta = 10 * nextDoneBoxes - xp_awarded.
  - Removed fixed trackXP(false, true, 10) and trackXP(true, false, 10) from the widget click path; all tally XP now flows through the delta calculation.
- **PomodoroTimer Primary Plan Linkage (src/components/widgets/PomodoroTimer.jsx, src/components/widgets/PomodoroTimer.test.jsx)**:
  - When completing a Pomodoro session on a primary task, resolves plan_id from today's daily_plan row and writes plan_id to both pomodoro_logs and io_logs.
  - Verified single-writer behavior: exactly one pomodoro log and one io log created, with zero calls to tally click writers.
- **Dynamic task_type Keyword Classification (src/lib/dayGuidePersistence.js)**:
  - Confirmed tasks.task_type does not exist in schema.
  - Implemented classifyTaskType(task), classifying titles containing 'read', 'study', 'watch', 'lecture', or 'research' as 'input', and all other tasks as 'output'. Replaced hardcoded 'output' defaults.
- **Dev-Only Render Counters (src/components/views/DayBriefView.jsx, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Added render counters guarded by import.meta.env.DEV logging total renders and interval rates every 10 seconds to the console.
- **Verification & Defense-in-Depth**:
  - Full test bench: 38 test files / 416 unit tests passing (100% pass rate). Production build passed in 7.18s.
  - Added user_id filters to all offlineUpdate calls in useTodaysTasks.js for strict client-side tenant isolation.

## [2026-10-31] Sprint B.1: Estimates, XP, io_logs, and Hydration Fixes (v1.2.64)
- **Subtask Estimate Parsing & Backfill (src/components/panels/Timeline.jsx, supabase/migrations/20261031160000_sprint_b1_fixes.sql)**:
  - Added title regex parser (/\(~?(\d+)\s*(?:min|m)/i) in Timeline saveSubtasks writing estimated_minutes, time_estimate_minutes, and estimate_source = 'ai'.
  - Applied migration 20261031160000_sprint_b1_fixes.sql with one-time backfill of estimated_minutes for existing tasks matching (~N min) (22 rows updated).
  - Allowed 'heuristic' in tasks_estimate_source_check Postgres constraint.
- **Duration & Fallback Rules (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Removed silent 30-minute fallback. Unestimated tasks display an amber 'no estimate' badge.
  - Clicking 'no estimate' auto-fills duration using local heuristic (estimateDurationHeuristic) with estimate_source = 'heuristic' and user_id scoping.
  - Set box count formula to Math.max(1, Math.min(8, Math.ceil(estimate / 15))).
- **XP Delta Awarding & Replay Protection (src/lib/dayGuidePersistence.js, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Added daily_plan.xp_awarded (integer NOT NULL DEFAULT 0) to remote database and Dexie v10 schema.
  - Box toggles compute delta = 10 * done_boxes - xp_awarded, apply trackXP, and store xp_awarded in daily_plan.
  - Added unit test verifying 5 alternating tick/untick cycles plus offline replay yields net XP equal to 10 * boxes currently ticked.
- **IO Logs & Pomodoro Alignment (src/components/widgets/TodayAgendaWidget.jsx, src/components/widgets/IOBalanceBar.jsx, src/lib/syncManager.js)**:
  - Added nullable plan_id to pomodoro_logs and io_logs in database and Dexie v10 schema.
  - Single writer pattern: TodayAgendaWidget writes exactly one pomodoro_logs row and one io_logs row on tally check (with task_type || 'output').
  - The last box of a slot logs remainder minutes instead of 15.
  - Untick deletes only the newest rows matching plan_id (preventing unrelated IO log deletion).
  - IOBalanceBar refetches on polaris-io-logs-changed event and on remote sync pulls of io_logs.
- **Hydration & Zero-Jump Architecture (src/components/widgets/TodayAgendaWidget.jsx, src/hooks/useTodaysTasks.js)**:
  - Synchronous candidate primaries initialization on frame 0 eliminates paint flash and layout jump.
  - Memoized deep equality check skips setState when task IDs and order are unchanged.
  - Audited all polaris-tasks-changed listeners, enforced 300ms debounce in useTodaysTasks, and confirmed 0 refetches across 60s idle.

## [2026-10-31] Day Brief Refresh Loop & Interaction Lockout Fix (v1.2.63)
- **Destructive Unmount Gate Removal (src/components/views/DayBriefView.jsx)**:
  - Removed destructive if (tasksLoading || loadingExtras) component tree unmount gate.
  - Replaced with cold initial load check if (loadingExtras && briefItems.length === 0) so background task updates never unmount the tree or lock out interactions.
  - Forwarded task data and action methods (tasks, allBacklogTasks, isLoading, toggleComplete, addTask, addSubtask, attachSubtask, updateSortOrder) to TodayAgendaWidget.
- **Silent Task Fetching & Table Event Filtering (src/hooks/useTodaysTasks.js)**:
  - Added silent = false parameter to fetchTasks(). When silent = true, skips setIsLoading(true) to prevent UI disruption during background updates.
  - Filtered polaris-tasks-changed event listener in handleTasksChanged to only trigger on task tables (['tasks', 'daily_tasks', 'goals']), passing silent = true, and ignoring empty detail events.
  - Made toggleComplete, addTask, addSubtask, and attachSubtask post-mutation refreshes silent (fetchTasks(true)) to prevent user interaction jitter and loading flickers.
- **Idempotent Day Guide Import & Optional Props Fallback (src/components/widgets/TodayAgendaWidget.jsx)**:
  - Added hasImportedTodayRef guard to importTodayLocalStorageToDb conditioned on (!isLoading || tasks.length > 0) so database hydration waits for tasks to load and runs once per mount instead of executing on every reference change.
  - Accepted tasks, isLoading, and task action methods as optional props with backward-compatible fallback to useTodaysTasks().
- **Sync Event Table Detail (src/lib/syncManager.js)**:
  - Updated pullData in sync manager (L36) to pass { detail: { table } } with polaris-tasks-changed events.
- **Test Coverage**:
  - Added unit tests in src/components/views/DayBriefView.test.jsx verifying cold load placeholder rendering, persistent mounting during background tasks loading, and widget prop delivery.
  - Added unit tests in src/hooks/useTodaysTasks.test.js verifying silent fetch behavior, table event filtering (including empty detail objects), and silent toggle completion.
  - Added unit tests in src/components/widgets/TodayAgendaWidget.test.jsx verifying props override fallback, toggleComplete prop invocation, isLoading rendering, and hasImportedTodayRef single execution.

## [2026-10-30] Sprint B: Day Guide Persistence & Dual-Write Architecture (v1.2.62)
- **Database Schema Expansion (supabase/migrations/20261030223000_sprint_b_day_guide_persistence.sql)**:
  - Created tables daily_plan, daily_plan_streams, day_state, and exam_dates with Row Level Security, Data API grants, and foreign keys.
  - Seeded exam_dates for Robotics (12 Nov), BMS (13 Nov), Economics (16 Nov), and Entrepreneurship Development (23 Nov, unconfirmed).
- **Offline Dexie v9 Store & Sync Manager (src/lib/offlineStore.js, src/lib/syncManager.js)**:
  - Registered daily_plan, daily_plan_streams, day_state, and exam_dates in Dexie schema v9 and the sync manager push/pull queue.
- **Dual-Write & Database-Read (src/lib/dayGuidePersistence.js, src/components/widgets/TodayAgendaWidget.jsx)**:
  - Implemented dual-write engine: writes all tally box checks, box count adjustments, micro-streams, and primary order changes to both Supabase/Dexie and existing localStorage keys.
  - Implemented one-time idempotent import of today's localStorage values into daily_plan and daily_plan_streams.
  - Added rollback feature flag (polaris_ff_day_guide_db_read, default on) allowing instant fallback to reading localStorage with zero data loss.
  - Implemented pomodoro log unfill cleanup: removing the most recent pomodoro log for a task when a box is unchecked.
- **Persistence Verification Tool (scripts/verify_day_guide_persistence.js)**:
  - Added standalone verification tool comparing database rows against localStorage keys for the last 7 days.

## [2026-10-30] Embedded Systems & C Firmware Mastery Curriculum Ingestion (v1.2.61)
- **Curriculum Roadmap Ingestion (scripts/ingest_embedded_curriculum.js)**:
  - Ingested 98-hour, 8-module progressive firmware engineering curriculum synthesizing 4 community-vetted open-source repositories: Project-Based Tutorials in C (nCally), theEmbeddedNewTestament (George Li), TheEmbeDEADInterview (Sunil Vaghela), and Embedded_SWE_Prep (srnvl).
  - Mapped all 8 learning tracks to curriculum_chapters with sequential position ordering and competency pillar metadata.
  - Ingested all 56 granular checklist tasks into curriculum_topics with estimated hours, description metadata, and source repository citations.
  - Linked 4 verified reference repositories into curriculum_resources with direct URLs.
- **Matrix Protection & Task Ingestion**:
  - Created 1 parent container task (Embedded Systems & C Firmware Mastery, 5880 min / 98h) and 8 child module tasks in tasks.
  - Configured with status: 'inbox', quadrant: null, and deadline: null to strictly protect active Day Guide density and uphold the daily 3-primary task cap.
- **Curriculum Shelf Seed Data (src/data/curriculumDefaults.js)**:
  - Replaced the 40-hour placeholder stub with the full 98-hour curriculum definition containing all 56 topics, 4 resources, and is_recommended_next: true on Module 1 Topic 1.
- **Embedded Architecture Dashboard UI (src/components/curriculum/CurriculumView.jsx)**:
  - Created specialized Embedded Systems Architecture dashboard featuring a 4 Competency Pillars card (Pillars 1 to 4 with hours and descriptions).
  - Added Curated Repositories grid with 1-click external navigation to GitHub repos and live notes.
  - Implemented real-time 8-Module Pill Filter (All (56), M1: C Mastery, M2: Low-Level, etc.) dynamically slicing the topic cards without page reload.
  - Strictly enforced dark void theme with amber accents (#f59e0b / text-amber-400), solid borders, zero CSS gradients, and zero em/en dashes.

## [2026-10-30] Sprint A: Day Guide Fixes, Status Constraint Expansion, Position Backfill (v1.2.60)
- **Status Constraint & Ghost Task Archival (supabase/migrations/20261030194500_sprint_a_day_guide_fixes.sql)**:
  - Extended PostgreSQL tasks_status_check constraint to include 'archived' status alongside inbox, active, in_progress, scheduled, done.
  - Safely archived IELTS ghost subtasks ([redacted-uuid] and [redacted-uuid]), leaving completed parent task and sibling tasks untouched.
  - Backfilled tasks.position (1 to 12) for child subtasks of Agri Solar Energy Survey Paper in canonical sequence.
  - Synchronized estimated_minutes from time_estimate_minutes where null.
- **Recurring Task Expiry Guard (src/hooks/useRecurringTasks.js)**:
  - Added end_date column to recurring_task_templates and set IELTS template cutoff to milestone deadline (2026-10-03) with is_active = false.
  - Enforced guard skipping templates where is_active is false or end_date < today (null end_date preserves indefinite recurrence).
- **Shared Task State Helper (src/lib/taskState.js)**:
  - Created isOpenTask(t) helper checking neither completed nor archived.
  - Replaced ad-hoc status filters across useWSJFScore, useTodaysTasks, matrixNodeFilter, MatrixCanvasView, TaskMatrix, TodaysTasksShuffle, PomodoroTimer, and task_triage.
- **Day Guide & Widget Fixes**:
  - Excluded archived children from useTodaysTasks subtaskStats denominator, preventing inflated n/N count.
  - Removed circular completion button from TodayAgendaWidget Primaries, retaining master left square checkbox.
  - Sorted child subtasks in TodayAgendaWidget by position ASC, created_at ASC, id ASC with completed subtasks remaining in place.
  - Removed system nudges from RemindersPanel Needs Attention candidate items, eliminating duplicate renders.
  - Removed dead dailyGoals state and query from DayBriefView.
  - Added WSJF overdue urgency decay (drops from 4 to 2 with isStale: true when overdue > 3 days) and excluded tasks linked to completed milestones.

## [2026-10-30] Scout Pipeline Hardening & Idempotency Lock (v1.2.59)
- **Scout Opportunities Hardening (supabase/functions/scout-opportunities/index.ts)**:
  - Added strict daily idempotency lock checking today's date against morning_briefs and hardware_opportunities records.
  - Required admin_override or force_admin flag to bypass daily run check, preventing repeated executions even if force: true is passed.
  - Optimized Firecrawl search payload by removing scrapeOptions markdown parsing, retaining query, limit: 8, and tbs: qdr:m.
  - Added graceful 402 and payment or quota error handling to fall back directly to RSS feeds without failing or retrying.
  - Enhanced candidate pool snippet resolution to support description, snippet, content, and markdown fields.
- **Local Scout Execution Lock (scripts/run_cloud_scouts.js)**:
  - Added scripts/.last_scout_date tracking to prevent repeated cloud scout runs on the same day unless --force-admin or --admin-override is passed.
  - Updated payload for scout-opportunities to pass force: false by default.
  - Added scripts/.last_scout_date to .gitignore.
- **Windows Task Scheduler & Wrapper Safety (scripts/setup_triage_task.ps1 & scripts/run_triage_wrapper.ps1)**:
  - Removed SessionUnlock trigger from Task Scheduler configuration, restricting automatic runs exclusively to user logon.
  - Added robust string trimming to .last_run_date check in run_triage_wrapper.ps1.

## [2026-10-27] Linear Focus Runway Agenda & App Launch Refresh Reliability (v1.2.58)
- **App Launch & Sync Initialization Fix**:
  - Fixed silent sync flaw in src/lib/syncManager.js: dispatched polaris-tasks-changed and polaris-sync-complete events upon completion of initSyncManager and table pullData calls so UI components automatically re-render when remote data loads without requiring manual page refreshes.
  - Resolved service worker precache lock in src/sw.js: added self.skipWaiting() on install and self.clients.claim() on activate so updated builds activate immediately without trapping stale code chunks in waiting state.
  - Added ChunkErrorBoundary in src/pages/Dashboard.jsx and GlobalChunkErrorBoundary in src/App.jsx to catch stale chunk loading exceptions and provide one-tap recovery instead of crashing or hanging on loading fallback.
- **Linear Focus Runway (TodayAgendaWidget.jsx)**:
  - Rebuilt daily agenda UI modeled after analog notebook journal and clinical ADHD executive function principles (Dr. Russell Barkley).
  - Conversational header: *"what would I like to do today?"* in sky blue (	ext-sky-400 font-bold) with formatted date and Today's Agenda badge.
  - Large square master checkboxes on the left edge (order-purple-400/80) to mark entire primary tasks complete.
  - Tactile 15m/1-count segmented tally box grid ([ ][ ][ ]): tapping toggles orange checkmark (✓), logs 15m focus directly into pomodoro_logs, awards 10 XP, plays success chime, and tallies daily focus minutes. Tapping again unchecks and decrements minutes.
  - Multi-track micro-stream support: split complex tasks into distinct tracks (e.g., draft and sche for cold emails), with "+ add micro-stream" control.
  - Quick Subtask Search & Intake Popover: added + Subtask button on parent cards to instantly search backlog tasks or create a new subtask attached directly to the parent project.
  - Bottom legend: [each box is 15min or 1 count] in soft amber.
  - Collapsible Quick Wins drawer for low-load tasks.
- **Quality Gates & Testing**:
  - 35 test files and 380 unit tests passing (100% pass rate; 20/20 in TodayAgendaWidget.test.jsx).
  - Clean Vite production PWA build in 7.07s (precache 37 entries / 1563.39 KiB).
  - Zero em dashes, zero en dashes, zero CSS gradients.

## [2026-10-26] Day Completion Progress Bar, Subtask Bar & Daily Task Audit Alignment (v1.2.57)
- **Architecture Deepening (agendaPrioritizer.js)**:
  - Extracted pure task prioritization and alignment domain logic from `TodayAgendaWidget.jsx` into dedicated module `src/lib/agendaPrioritizer.js`.
  - Exported `DEFAULT_AUDIT_PRIMARIES`, `getAuditRank`, `getStoredAuditList`, `sortCandidatePrimaries`, and `buildAlignedOrder`.
  - Re-exported legacy symbols from `TodayAgendaWidget.jsx` for 100% backward compatibility.
  - Reduced `TodayAgendaWidget.jsx` length from 866 lines to 743 lines (-123 lines).
  - Added unit test suite `src/lib/agendaPrioritizer.test.js` (14 unit tests).
- **Day Completion Progress Bar (TodayAgendaWidget.jsx)**:
  - Added visual horizontal day completion progress bar displaying completion ratio and percentage (e.g., "1 of 3 Primaries Cleared • 33%").
  - Solid void track with border-pulsar/40 and filled with solid amber-400 (or emerald-400 at 100% completion). Zero gradients.
  - Added secondary summary displaying total agenda items completed (e.g., "X/Y total agenda items done") and logged focus minutes.
- **Visual Subtask Progress Bar ("task sub bar thingy")**:
  - Added dedicated visual progress bar directly on parent task cards (task.subtasks_total > 0), 28px wide with solid amber-400 fill (or emerald-400 when 100% complete) reflecting subtasks_completed / subtasks_total ratio.
  - Maintained parent badge with exact completion ratio and subtask progress bar.
- **Daily Task Audit Alignment**:
  - Implemented default auto-alignment prioritizing Daily Task Audit P0 primaries: "Portfolio: Replace AI Product Sketches with Real ID Sketches", "Agri Solar Survey Paper: Phase 2 (Reading & Synthesis)", and "DAB Converter & Power Electronics EMC Research (faculty advisor)" over random routine tasks due today.
  - Recognized overdue P0/critical tasks so they are not displaced by tasks due today.
  - Added "Align Audit" button with Target icon in widget header to match and prioritize Daily Task Audit primaries and persist order to localStorage (polaris_today_order_<date>).
  - Supported custom directives loaded from localStorage under polaris_audit_directives_<date>.
- **Quality Gates & Testing**:
  - 34 test files, 362 unit tests passing with 100% success rate (16/16 in TodayAgendaWidget.test.jsx).
  - Clean Vite production PWA build with service worker precache generated (1551.82 KiB).
  - Strict compliance: 0 em dashes, 0 en dashes, 0 CSS gradients.

## [2026-10-26] Restore GitHub Pages Auto-Deploy on Main (v1.2.56)
- **GitHub Actions Auto-Deploy**: Restored `push: branches: [main]` trigger in `.github/workflows/deploy.yml` alongside `workflow_dispatch`, enabling automatic build and deployment to GitHub Pages on every push to `main`.

## [2026-10-25] Today's Agenda Widget, Day Slicing, Habit Decoupling & Reading Habit Restoration (v1.2.55)
- **Today's Agenda Widget (TodayAgendaWidget.jsx)**:
  - Built interactive glassmorphic widget mounted at the top of Day Brief view (DayBriefView.jsx), replacing the legacy empty "Today's Agenda" container.
  - Enforced daily cap discipline with maximum 3 primary tasks for today, derived from deadline, Q1 urgency, and parent task structure.
  - Added drag-and-drop priority reordering via ramer-motion (Reorder.Group, Reorder.Item), persisting sequence to 	asks.sort_order and localStorage.
  - Implemented cosmetic Day Slice renaming for tasks: single click allows day-specific phrasing (e.g., "Just read 2 pages") persisted locally to localStorage under polaris_day_alias_<date>_<taskId> without touching canonical database titles.
  - Added parent/subtask badges displaying completion ratios (Parent (X/Y done)) or parent task links.
  - Implemented passive time-block focus chips (15m/30m toggleable modes): clicking a chip marks it complete for today, logs duration directly to pomodoro_logs without an active timer, awards 10 XP via 	rackXP, plays success chime, and tallies daily focus minutes.
  - Added secondary collapsible Quick Wins section for tasks under 15 minutes or low mental load.
  - Added Quick Add input bar to inject ephemeral daily tasks.
- **Habit Stack Matrix Decoupling & Monthly Habit Restoration**:
  - Excluded habit tasks from the 2D Matrix Canvas plane via matrixNodeFilter.js (if (t.category === 'habits') return false).
  - Excluded habit tasks from the Brain Dump tray in MatrixCanvasView.jsx.
  - Decoupled habits from Eisenhower quadrants in useRecurringTasks.js and Journal.jsx by assigning quadrant: null.
  - Reactivated 'Read 10 pages a day' template in Supabase (is_active: true, quadrant: null) and restored active task (status: 'active', deadline: today, quadrant: null, category: 'habits', notes cleared).
  - Harmonized 'Exercise/Stretch Out/Walk' template and tasks to quadrant: null.
- **Hook Enhancements (useTodaysTasks.js)**:
  - Exposed sort_order, parent_task_id, deadline, mental_load, subtasks_total, subtasks_completed, and parent_title on mapped matrix task items.
  - Sorted active matrix tasks primarily by sort_order ASC (when set), falling back to created_at ASC.
  - Added updateSortOrder(taskId, newOrder) callback using offlineUpdate.
  - Added event listener for polaris-tasks-changed to automatically sync today's task list across tabs and components.
- **Script Alignment (	ask_triage.js)**:
  - Updated polaris dev tasks export path from docs/_FEATURE_PROPOSALS.md to docs/plannedfeatures.md.
- **Testing & Quality Gates**:
  - 34 test files, 355 unit tests passing with 100% success rate (zero regressions).
  - Clean Vite production PWA build with service worker precache generated.
  - 0 em dashes, 0 en dashes, 0 CSS gradients.
## [2026-10-20] Hard Programmatic Day-to-Day Anti-Repeat, Animal Anti-Clustering & Source Hardening (v1.2.54)
- **Hard Anti-Repeat Rotation Across Days**:
  - Fixed selection algorithm defect where yesterday's covered pillars were ignored during LLM candidate evaluation, permitting repeated coverage across consecutive days.
  - In `selectDiverseNewsItems` (`src/lib/newsDiversity.js` and `supabase/functions/generate-morning-brief/index.ts`), enforced hard programmatic constraint limiting items from yesterday's covered pillars to at most 1 rotating repeat when fresh pillars are available in the candidate pool.
  - Guaranteed that at least 2 fresh canonical pillars are selected every day, ensuring steady cross-day rotation across all 5 canonical pillars.
- **Animal & Biodiversity Anti-Clustering Enforcement**:
  - Implemented `isAnimalOrWildlifeStory` regex classifier with context-aware exceptions for human medicine, clinical devices, and crop agriculture.
  - Enforced strict programmatic cap: at most 1 animal/wildlife story permitted across the entire brief, preventing multi-pillar fauna clustering (e.g., cave fish under Community and rays under Marine).
  - Added explicit anti-clustering mandate to `newsPrompt` in `supabase/functions/_shared/personal_prompts.ts`.
- **Robust Candidate Match-Back & Summary Cleaning**:
  - Extended LLM pick matcher to parse string integer IDs (`id: "0"`) and normalize titles with fuzzy punctuation and case matching, preventing dropped LLM summaries.
  - Implemented `cleanSummary` to strip truncated RSS ellipses (`...`) and guarantee clean sentence endings for backfilled items.
- **Live Feed Curation & Defunct Source Cleanup**:
  - Deactivated defunct feeds in Supabase `brief_sources` table across user accounts: Hakai Magazine (defunct Dec 2024), Innovation Origins (defunct Nov 2024), and Wildlabs (returns HTML instead of RSS).
  - Added verified active feed `Phys.org Engineering` (`https://phys.org/rss-feed/technology-news/engineering/`) for Pillar E (Tech & field implementation).
  - Deployed updated `generate-morning-brief` Edge Function to Supabase Cloud and verified live regeneration of Oct 20 brief with 0 duplicate pillars, 0 duplicate sources, and exactly 1 wildlife story.
- **Verification & Quality Gates**:
  - Unit tests expanded from 5 to 10 in `src/lib/newsDiversity.test.js` (10/10 passing). Total test suite: 32 test files and 338 tests passing with 100% success rate in `vitest`.
  - Clean Vite production PWA build with service worker precache generated.
  - 0 em dashes, 0 en dashes, 0 CSS gradients.

## [2026-10-20] Canonical Pillars News Pooling, Hard Diversity Enforcement & Day-to-Day Anti-Repeat Rotation (v1.2.53)
- **Canonical Pillars Ingestion & Source Quotas**:
  - Mapped all candidate feeds to 5 canonical pillars: Pillar A (Biotechnology & genetic engineering), Pillar B (Health & medicine), Pillar C (Marine & ocean conservation), Pillar D (Community & grassroots ecology), and Pillar E (Tech & field implementation).
  - Enforced per-pillar candidate quotas (max 2 items per pillar in pool), preventing any single publication domain (e.g., Mongabay biodiversity/animals) from dominating the candidate pool sent to the LLM.
  - Added verified active feeds to `brief_sources` and fallback configurations: Ocean Conservancy and Phys.org Oceanography for marine conservation; AgFunderNews for agriculture and field robotics tech.
  - Added automated fallback querying for starved pillars if user configured feeds are inactive or defunct.
- **Hard Programmatic Diversity Enforcement**:
  - Built `selectDiverseNewsItems` in `src/lib/newsDiversity.js` and in `supabase/functions/generate-morning-brief/index.ts`.
  - Enforced post-generation validation: matches LLM output back to authentic candidate pool items and rejects any duplicate canonical pillar or duplicate source.
  - Guaranteed that the 3 selected items always span 3 distinct canonical pillars and 3 distinct sources every day.
  - If LLM generation fails or times out, Tier 3 fallback utilizes the same deterministic diversity and anti-repeat selection algorithm.
- **Consecutive-Day Anti-Repeat Rotation**:
  - Identified yesterday's covered canonical pillars from `morning_briefs` history.
  - Calculated unrepresented fresh pillars for today and prioritized them in both the LLM prompt and the programmatic backfill passes.
- **Quality Gates & Verification**:
  - Added unit test suite in `src/lib/newsDiversity.test.js` covering source normalization, duplicate dropping, animal clustering prevention, Tier 3 fallback, and empty pool safety (5/5 tests passing).
  - Total test suite: 32 test files and 333 tests passing with 100% success rate in `vitest`.
  - Production Vite PWA build clean in 18.10s (service worker precache 37 entries / 1527.58 KiB).
  - Deployed updated `generate-morning-brief` Edge Function to Supabase Cloud and verified live regeneration of Oct 20 brief: exactly 3 items spanning Tech & field implementation (AgFunderNews), Community & grassroots ecology (Mongabay India), and Biotechnology & genetic engineering (Phys.org Biotechnology).
  - 0 em dashes, 0 en dashes, 0 CSS gradients.

## [2026-10-19] Opportunity Scout Structured Breakdown & Zero-Leak News Bookmarking (v1.2.52)
- **Opportunity Description Breakdown & UI Structure**:
  - Implemented `parseOpportunityBreakdown` and `formatTwoSentenceSummary` in `src/lib/opportunityUtils.js` to parse opportunity descriptions into three structured components: Program Overview, Strategic Fit & Eligibility, and What is Offered.
  - Added unit test suite in `src/lib/opportunityUtils.test.js` covering multi-sentence parsing, header-based formats, empty/null safety, and two-sentence truncation (4/4 tests passing).
  - Updated `HardwareScoutPanel.jsx` with an expandable "View Strategic Details" drawer rendering delineated sections with visual icons and constraint badges.
  - Updated `DayBriefView.jsx` to support expanding strategic details directly within the Day Brief view.
- **Candidate ID Indexing & Zero-URL Token Optimization**:
  - Minified candidate payloads in `generate-morning-brief`, `scout-opportunities`, and `scripts/scout_opportunities.js` by indexing candidates by integer ID and omitting URLs from LLM prompts.
  - Match-back logic resolves source URLs and titles in code by ID, reducing prompt and completion token consumption by >50%.
- **Stale Record Cleanup & Safeguards**:
  - Purged legacy 80/60 "Travel and project funding" records across historical `morning_briefs` entries.
  - Added filter in `appendPreviousOpps` to exclude stale fallback opportunities from ever being recycled into active briefs.
  - Verified news items are never auto-saved into `media_log` or `tasks` without explicit user bookmarking.

## [2026-10-19] News Multi-Domain Ingestion, Consecutive-Day Anti-Repeat & Scout Model Overhaul (v1.2.51)
- **Multi-Domain Ingestion & Verified RSS Feeds**:
  - Replaced legacy US-centric EV feeds (Electrek, CleanTechnica, Canary Media) in Supabase `brief_sources` table and fallback configs with 7 verified high-signal feeds: Hakai Magazine (marine & ocean conservation), Mongabay India (South Asia biodiversity), Mongabay Global (community-led & global conservation), Phys.org Biotechnology (biotech & genetics), The Conversation Health (inclusive health research), Wildlabs (conservation tech & telemetry), and Innovation Origins (sustainable innovation & European tech).
- **Consecutive-Day Anti-Repeat News Logic**:
  - In `generate-morning-brief/index.ts`, added inspection of recent briefs to detect yesterday's news titles, sources, and categories.
  - Updated `newsPrompt` in `personal_prompts.ts` with explicit domain targets (Biotech & genetics, Health & medicine, Marine conservation, Community-led conservation, Conservation tech, Sustainable agriculture) and an Anti-Repeat rule instructing the LLM to avoid yesterday's domains and enforce cross-day variety.
  - Hardened Tier 3 heuristic fallback to group candidates by source and rotate across distinct domains rather than pulling multiple items from a single source.
  - Added explicit `category` tagging to morning brief news records.
- **Aggressive Token Optimization**:
  - Stripped HTML, boilerplate markdown, and excessive whitespace from all candidate payloads before sending to LLM.
  - Truncated news candidate snippets to 180 characters max and limited feed ingestion to 2 fresh items per feed.
  - In `scout-opportunities/index.ts` and `scripts/scout_opportunities.js`, stripped link/image markdown syntax and truncated candidate descriptions to 350 characters max (down from 1,500 characters).
  - Capped LLM `maxTokens` to 512 for morning brief news and 768 for opportunity evaluations.
- **Opportunity Scout Model Cascade & Evaluation Calibration**:
  - Diagnosed that previous runs were falling into default 80 60 scores and "Travel and project funding" because Groq `llama-3.3-70b-versatile` / `llama-3.1-8b-instant` and Gemini `gemini-2.5-flash` were failing with 404 / 503.
  - Updated Groq candidate model cascade in `supabase/functions/_shared/llm_utils.ts`, `scripts/lib/llm_utils.js`, and `src/lib/llm.js` to active available models (`qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`).
  - Updated Gemini fallback cascade to active models `gemini-3.8-flash` and `gemini-3.5-flash`.
  - Fixed service role JWT authentication check in `scout-opportunities/index.ts` by inspecting JWT payload role (`role === 'service_role'`).
  - Overhauled `opportunitiesPrompt` in `personal_prompts.ts` and `scout_opportunities.js` to eliminate misleading 85/60 schema examples, ban generic funding placeholders, and enforce realistic calibrated scoring (0-100) and structured 2-3 sentence `project_fit` summaries.
  - Enriched IBCI Fellowship record and dismissed 7 noisy aggregator listicles from `hardware_opportunities`.
  - Deployed updated Edge Functions to Supabase Cloud and verified live execution.
- **Database Curation & Media Log Cleanup**:
  - Cleaned up 4 untagged morning-brief news articles that had been auto-migrated into `media_log`.
  - Added `brief_sources` to `ALLOWED_TABLES` in `scripts/lib/safe_supabase.js`.

## [2026-10-15] Morning Spark & Day Brief Synchronization Alignment (v1.2.50)
- **News Item Filtering in SparkPopup**:
  - Filtered items passed to `SparkPopup` in `Dashboard.jsx` and inside `SparkPopup.jsx` so it strictly shows news items, matching `DayBriefView`'s news filter logic (`item.type === 'news' || (!item.type && !item.hardware_opportunity_id)`).
  - Opportunity items (`type === 'opportunity'` or having `hardware_opportunity_id`) are cleanly excluded from the popup to prevent mix-ups with news.
  - Hardened source badge fallback in `SparkPopup.jsx` to render `item.source_name || item.source || 'News'`, matching `DayBriefView.jsx`.
  - Added URL validation using `safeExternalUrl` from `src/lib/urlUtils.js`.
- **Morning Brief Dexie Persistence & Opportunity-Aware Check**:
  - In `useMorningBrief.js`, replaced naive `items.length > 0` checks with predicate `hasNewsItem(items)` (`item.type === 'news' || (!item.type && !item.hardware_opportunity_id)`). If an existing brief only contains opportunities (e.g. from Opportunity Scout), generation is not skipped.
  - When `generate-morning-brief` edge function returns generated items, the canonical record is retrieved and persisted into Dexie via `db.morning_briefs.put(record)` and `offlineUpsert('morning_briefs', record)`.
  - Fallback logic preserves existing brief ID and merges existing non-news items so opportunities are never erased from Dexie.
  - Dispatches `polaris-morning-brief-updated` on success and `polaris-morning-brief-failed` on error.
- **Reactive Sequence Updating in useMorningSequence**:
  - Added window event listeners for `polaris-morning-brief-updated`, `polaris-tasks-changed` (for `morning_briefs` table), and `polaris-morning-brief-failed` in `useMorningSequence.js`.
  - Stays in `loading` stage if brief exists but lacks news signals, preventing premature empty popup modals while news generation is in flight.
  - Automatically updates `stage` and `briefItems` state immediately when a new brief is generated.
  - Falls back to Supabase to fetch news if Dexie brief lacks news items.
  - Added safety timeout to ensure progression to `brief` if news generation encounters network timeouts.
- **DayBriefView & DayGuideView Synchronization**:
  - In `DayBriefView.jsx`, added Supabase fallback check when local brief lacks news items, and added `polaris-tasks-changed` listener for `morning_briefs`.
  - In `DayGuideView.jsx` and `Dashboard.jsx`, added `sessionStorage.getItem('polaris_pending_day_guide_tab')` intent check to eliminate 50ms race condition with lazy-loaded bundle when dismissing Spark popup.
- **Test Bench & Quality Gates**:
  - Added 3 new test suites (`SparkPopup.test.jsx`, `useMorningBrief.test.js`, `useMorningSequence.test.js`) with 22 comprehensive unit tests covering news filtering, badge fallback, reactive event dispatch, Dexie persistence, Supabase fallback, and edge function error handling.
  - All 30 test files (324 tests) passing with 100% success rate in `vitest`.
  - Production Vite build verified clean (`npm run build`). 0 CSS gradients, 0 em dashes, 0 en dashes.

## [2026-10-14] Upkeep Category, Collapsible Filter Toolbar & Needs Attention Direct Navigation (v1.2.49)
- **Upkeep Category in Task Matrix**:
  - Added native `'upkeep'` category (`tasks.category`) representing chores, health, housekeeping, and daily errands.
  - Added Upkeep option to Category select dropdown menu in Task Details drawer.
  - Display subtle green Wrench icon (`text-emerald-400`) on 2D quadrant cards and free-floating canvas nodes for upkeep tasks.
  - Added `hideUpkeep` state with localStorage persistence (`polaris_matrix_hide_upkeep`).
  - Added upkeep category suppression rule in pure filter engine `filterMatrixNodes.js`.
  - Updated Brain Dump tray ordering to place upkeep directly after polaris (`{ polaris: 1, upkeep: 2, normal: 3, reminders: 4 }`).
- **Collapsible Filter Toolbar with Framer Motion**:
  - Replaced static filter buttons with animated collapsible toolbar in top-right of Matrix Canvas.
  - Added `filtersExpanded` state initialized from localStorage (`polaris_matrix_filters_expanded`).
  - Compact collapsed state displays `<Filter />` icon with `<ChevronLeft />` and active indicator dot when any category filter is engaged.
  - Expanded state features `<ChevronRight />` collapse trigger and 4 filter pills: Upkeep (`<Wrench />`), Polaris (`<Bot />`), Reminders (`<Bell />`), and Overlook Horizon (`1D` / `7D` / `14D` / `Eye`).
- **Direct Navigation from Needs Attention to Task View**:
  - Made task and habit rows in Needs Attention container in `RemindersPanel.jsx` clickable with hover feedback.
  - Clicking item dispatches `nav-task-details` custom event with `taskId` and opens Day Guide. Complete checkmark retains stop propagation.
  - `Dashboard.jsx` handles `nav-task-details` by switching to `day_guide` and closing active mobile drawer.
  - `DayGuideView.jsx` handles `nav-task-details` by activating the `spatial` (Matrix) tab.
  - `MatrixCanvasView.jsx` handles `nav-task-details` by selecting the task, expanding Details drawer, and smoothly centering canvas viewport on the task.
- **Cross-View Session Navigation & Deferred Centering**: Hardened navigation between unmounted views using `polaris_pending_nav_task_id` in `sessionStorage` and deferred canvas centering in `MatrixCanvasView.jsx`. Auto-expands parent cards when navigating to subtasks and provides glowing amber highlights on active subtasks.
- **Test Bench & Quality Gates**: All 27 test files (302 tests) passing with 100% success rate. 0 CSS gradients, 0 em dashes, 0 en dashes.

## [2026-10-13] Opportunity Scout Overhaul, Database Curation & Pipeline Healing (v1.2.48)
- **Expandable Structured Summaries in Scout UI**: Replaced the sparse 3-word "Offered" text with rich, structured summaries in `HardwareScoutPanel.jsx`. Displays a 2-line teaser by default, expanding via chevron toggle into four dedicated sections: (1) Program Overview and Scope, (2) Strategic Fit & Eligibility (explicitly confirming international applicant and visa constraints), (3) What's Offered (funding, stipend, perks), and (4) Application Draft with a one-click clipboard copy button.
- **Enhanced Edit Form for All 9 Fields**: Added complete edit mode support in `HardwareScoutPanel.jsx` for `title`, `url`, `deadline`, `effort`, `project_fit`, `what_offered`, `profile_match`, `acceptance_chance`, and `application_draft`, with atomic `offlineUpdate` synchronization.
- **High-Information Compact Day Brief Cards**: Overhauled opportunity rendering in `DayBriefView.jsx` with an auto-extracted 2-sentence summary, 6 metadata badges (Source, Effort, Deadline, Match %, Selection Probability, Archived), and fast action buttons (Star toggle, Flag to Apply task creation, and Dismiss feedback modal).
- **Automated Scout Stagnation Root Cause Remediation**:
  - Unblocked `opportunitydesk.org` and `fundsforngos.org` in `URL_BLOCKLIST_PATTERNS` within `supabase/functions/scout-opportunities/index.ts`.
  - Replaced non-existent Gemini model IDs (`gemini-3.7-flash` and `gemini-3.5-flash`) with active models (`gemini-2.5-flash` and `gemini-1.5-flash`) across `scripts/lib/llm_utils.js` and `supabase/functions/_shared/llm_utils.ts`.
  - Hardened edge function service role authentication by checking `token === serviceRoleKey` directly and verifying user caller tokens via `auth.getUser()`, removing unverified base64 role parsing.
  - Secured API key transmission by sending `x-goog-api-key` in HTTP headers instead of exposing keys in URL query parameters.
- **Database Curation & Side Quest Seeding**: Executed `scripts/curate_opportunities.js` against Supabase. Purged 13 noisy aggregator listicles, enriched 8 active opportunities with structured summaries and fit rationales, and seeded 5 top vetted opportunities from Side Quests and Master Strategy (Fellowship MSc STEPS Full-Ride, Knight Center Data Investigation Certifications, Target MSc Scholarship, Target MSc Institute Merit Scholarship, EarthRanger Conservation Tech Award). Database now maintains 14 high-signal `new` opportunities and 1 `applied` opportunity.
- **Scheduled GitHub Actions Workflow**: Created `.github/workflows/scout_opportunities.yml` with daily cron execution at 01:00 UTC (06:30 IST) and manual `workflow_dispatch` trigger.
- **Test Bench & Quality Gates**: All 27 test files (292 tests) passing with 100% success rate. Verified clean Vite production build with service worker precache updated (38 entries / 1514.72 KiB). 0 CSS gradients, 0 em dashes, 0 en dashes.

## [2026-10-12] E-Summit '26 target institute Reminder & Calendar Integration (v1.2.47)
- **E-Summit '26 Milestone**: Added milestone "E-Summit '26 (target institute)" scheduled for 2026-12-12 (XP: 100) covering the annual entrepreneurship summit hosted by E-Cell target institute on December 12-13, 2026.
- **Preparatory & Attendance Tasks**: Created 2 scheduled tasks linked to the milestone with matrix protection compliance: a registration and pass logistics check on 2026-11-28 (2 weeks prior), and summit attendance on 2026-12-12.
- **Calendar Event & ICS Sync**: Added confirmed event to `calendar_events` table in Supabase and synchronized the `VEVENT` entry in `docs/Masters_Timeline_Sync.ics` for Google Calendar and device integration.
- **Security Allowlist Extension**: Added `calendar_events` to `ALLOWED_TABLES` in `scripts/lib/safe_supabase.js`.

## [2026-10-12] UN Environmental Track & YPP Roadmap Integration (v1.2.46)
- **UN Environmental Track Backburner Entry**: Added "UN Environmental Track & YPP Roadmap" to `DEFAULT_BACKBURNER` in `src/data/defaults.js`, scheduled for revisit on 2027-02-15 (Spring semester kickoff following European MSc applications).
- **Spring 2027 Milestones & Tasks Deployment**: Executed `scripts/add_un_ypp_items.js` deploying 1 milestone ("UN Environmental Track & YPP Roadmap Launch" due 2027-02-15) and 4 scheduled tasks covering UNITAR UN CC:Learn certification, openLCA lifecycle carbon modeling, GHG Protocol corporate standard study, and annual YPP eligibility monitoring.
- **Production Build Verification**: Verified clean Vite production build (2823 modules transformed, service worker precache updated).

## [2026-10-11] Polaris Fit Nutrition AI Engine Overhaul & Dynamic Gemini Latest Architecture (v1.2.5)
- **Dynamic Latest Gemini Resolution**: Transitioned `supabase/functions/groq-proxy/index.ts` from hardcoded static strings to Google Gemini's hot-swapped `gemini-flash-latest` alias, backed by an active fallback list (`gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`) and a 6-hour cached runtime discovery mechanism against `v1beta/models`, eliminating manual model bumps when old model IDs deprecate.
- **Thinking Latency Elimination**: Configured `thinkingConfig: { thinkingBudget: 0 }` with automatic retry fallback, removing 2 to 3 seconds of unwanted silent reasoning token generation and cutting lookup latency down to sub-1s.
- **Local-First Fast-Path & Cache**: Added localStorage LRU cache (`polaris_ai_food_cache`, capped at 150 items) and instant 0ms fast-path parsing (`resolveFoodFastPath`) handling calibrated egg counts (1 to 24 eggs, singular/plural, whites) and verified catalog matches against custom `FOODS` and `DEFAULT_FOODS`.
- **Full Micronutrient Suite**: Preserved 100% of nutritional fields across macros, all 14 micronutrients (fiber, iron, calcium, vitamin C, vitamin D, vitamin B12), health tags, INR cost estimations, and dietary grades. Enriched all 23 default foods in `DEFAULT_FOODS` with complete micronutrient profiles.
- **Deployment & Verification**: Tested with 15/15 unit tests passing in `test_runner.js`, staged deployment scripts executed to `polaris-fit`, and verified clean Polaris test bench (27 test files, 292 tests passing) and Vite production build.

## [2026-10-11] Ground-Truth Reality Blueprint Sub-Tab & Milestone Countdown Deck (v1.2.45)
- **Ground-Truth Reality Blueprint**: Implemented a dedicated `BLUEPRINT` sub-tab inside `DayGuideView.jsx` displaying the 12-day Ground-Truth Reality schedule (Oct 11 to Oct 22, 2026) in an interactive glassmorphic UI. Features real-life reality context, single primary focus, and secondary support tasks per day.
- **Milestone Countdown Deck**: Added milestone countdown indicators for Course CT1 (Oct 13), Course CT2 (Oct 15), Sweden Portal & Durga Puja (Oct 16), NPTEL IoT Exam (Oct 17), and Course CT3 (Oct 22).
- **Task Cap Discipline**: Enforces the 1-primary-task-per-day scheduling cap with interactive completion checkboxes persisted in localStorage (`polaris_blueprint_done_${id}`).
- **Filters & Highlights**: Integrated "All Days" and "Exams Only" filter pills, with prominent amber highlight and status beacon on today's card (Sun Oct 11).
- **Test Bench & Quality Gates**: Added `src/components/views/BlueprintView.test.jsx`. Verified all 27 test files (292 unit tests) passing with 100% success rate and clean production build with PWA service worker precache updated (38 entries).

## [2026-10-11] Dedicated Outreach Tab & Task Pipeline Realignment (v1.2.44)
- **Dedicated Outreach Navigation Tab**: Promoted the academic and faculty outreach console (`ReachOutView.jsx`) to a first-class navigation view (`Outreach`) across `src/components/layout/BottomNav.jsx` and `src/components/layout/HUD.jsx`, lazy-loaded in `src/pages/Dashboard.jsx`. Outfitted with full-height responsive scroll containment (`h-full overflow-y-auto p-4 sm:p-6`) for mobile and desktop viewports.
- **Reading Habit Deferral**: Deactivated recurring task template `[redacted-uuid]` (`Read 10 pages a day`) and deferred active task `[redacted-uuid]` with null deadline and null quadrant to reflect consistent reading of Substack articles without cluttering active planning queues.
- **Cold Email Batch Activation**: Rescheduled and activated task `[redacted-uuid]` (`Send Weekly Cold Email Batch`) for immediate execution on 2026-10-11 with target drafts prepared for review.
- **Service Worker Version Bump**: Bumped application release to `v1.2.44` in `package.json` for seamless client PWA service worker refresh.
- **Quality Gates & Tests**: Verified 26 test suites (286 unit tests) passing cleanly with zero build errors in Vite production bundle.

## [2026-10-10] Matrix Canvas & Drawer Next Action Alignment, Subtask Reordering, Unicode Nudge Deduplication & Pruning (v1.2.43)
- **Matrix Canvas and Drawer Next Action Alignment**: Standardized subtask sorting and active next action calculation across `MatrixCanvasView.jsx`. Added `sortSubtasks` helper sorting deterministically by position ascending, created_at ascending, and id. Refactored `computeActiveSubtask` to sort all subtasks with `sortSubtasks`, filter out completed subtasks defensively, prioritize `status: 'in_progress'` within Tier 1 (deadlines within 48h) and Tier 2 (before `priority: 'high'`). Updated `handleMoveSubtask` to rely on `sortSubtasks` for subtask reordering. This eliminates the mismatch where canvas cards and the Left Details drawer disagreed on active subtasks.
- **Nudge Unicode Normalization & Database Pruning**: Implemented `normalizeNudgeTitle` in `useNudgeScheduler.js` to strip zero-width characters, normalize unicode whitespace (including non-breaking space `\u00A0`), trim, lowercase, collapse whitespace, and strip trailing punctuation. Refactored `fetchNudges` to group all nudges by `normalizeNudgeTitle`, prefer active records when duplicates exist, and prune redundant duplicate records via background `offlineDelete`.
- **Dismissal Timestamp Resolution**: Hardened dismissal timestamp calculation in `useNudgeScheduler.js` to evaluate `Math.max(idDismissed, titleDismissed)`. This guarantees that dismissing a nudge via either ID or title immediately silences all duplicate copies and prevents stale ID dismissals from reviving nudges prematurely.
- **Needs Attention & Reminders Panel Deduplication**: Updated `RemindersPanel.jsx` to deduplicate system habit nudges in `candidateItems` using `normalizeNudgeTitle`, eliminating duplicate nudges in Needs Attention. Memoized `uniqueActiveSystemNudges` for the Nudges collapsible section count and card list, eliminating runaway `NUDGES (9)` counts. Hardened `saveNudge`, `deleteNudge`, and `toggleNudgeActive` to synchronize across normalized titles. Preserved inactive habit nudges in state so users can manage them in settings without unexpected disappearance.
- **Test Bench & Verification**: Added comprehensive unit tests in `MatrixCanvasView.test.jsx`, `useNudgeScheduler.test.js`, and `RemindersPanel.test.jsx` covering subtask sort ordering, priority vs Next Action precedence, Tier 1 urgent in-progress selection, unicode space normalization, dismissal timestamp resolution via Math.max, inactive nudge state preservation, and duplicate pruning. All test suites passing with clean Vite PWA production build.

## [2026-10-09] Matrix Canvas Subtask Inline Expansion, Details Configuration Drill-Down & Horizon Inheritance (v1.2.41)
- **Subtask Inline Expansion in Quadrant Cards**: Enhanced `MatrixCanvasView.jsx` to support full inline subtask expansion directly on quadrant cards. When a parent task is expanded, clicking the queued subtasks indicator reveals all remaining child subtasks inline, complete with title, mental load, duration estimate, individual deadline badge, and dedicated configuration button.
- **Subtask Configuration Drill-Down in Details Drawer**: Updated the Details Drawer subtask list in `MatrixCanvasView.jsx`. Clicking any subtask title or clicking its `FileText` configure button selects that subtask directly into the Details Drawer editing form. Users can modify the subtask's deadline, mental load, notes, duration estimate, and quadrant. Added an interactive "Back to Parent" breadcrumb button at the top of the drawer to navigate back up to the parent project instantly.
- **Overlook Horizon Subtask Inheritance**: Updated `src/lib/matrixNodeFilter.js` (Invariant 7) so parent projects with far-future scheduled deadlines inherit overlook horizon eligibility if any of their incomplete child subtasks has a deadline within the active horizon window (or is overdue). Scoped scheduled deadline filtering to `status === 'scheduled'`, ensuring active in-flight projects remain visible on canvas.
- **Test Bench & Verification**: Added dedicated unit tests in `MatrixCanvasView.test.jsx` covering inline subtask expansion, subtask configuration drill-down, and breadcrumb parent navigation. All 26 test suites (274 tests) passing with 100% success rate and clean Vite PWA production build.

## [2026-10-09] Needs Attention Nudge Duplication Fix, Event-Loop Elimination & Security Scoping (v1.2.40)
- **Priority-First Needs Attention Pipeline**: Refactored `RemindersPanel.jsx` to collect candidate items across system nudges, tasks, habits, and contacts with their native scores, sort all candidates strictly by score descending first, and deduplicate by normalized title. This eliminates priority inversion where low-priority nudges were blocking higher-priority tasks with identical titles.
- **Event-Loop & Cascade Elimination**: Fixed `useNudgeScheduler.js` and `RemindersPanel.jsx` where background duplicate deletion (`offlineDelete('nudges')`) fired `polaris-tasks-changed` and triggered infinite cascading database queries. Added `isPruningRef` mutex to `useNudgeScheduler.js` and filtered `handleTasksChanged` in `RemindersPanel.jsx` to ignore non-task/non-nudge events.
- **Persistent Seed Guard**: Added `polaris_nudges_seeded_${user.id}` localStorage flag in `useNudgeScheduler.js` to prevent reseeding default nudges across page refreshes or when a user deliberately deletes all default nudges.
- **Security & Multi-Tenant Scoping**: Fixed multiple `offlineUpdate('tasks')` calls in `RemindersPanel.jsx` (`startTaskLaunch`, `markTaskDone`, `completeHabitForToday`) that were missing `{ user_id: user.id }` scoping filters.
- **Safe Interval & Title Dismissal Resilience**: Hardened `useNudgeScheduler.js` to sanitize interval minutes (`Math.max(1, parseInt(...) || 60)`), eliminating permanent due bugs from 0/null intervals. Added normalized title dismissal persistence so dismissals survive remote sync UUID replacements.
- **Service Worker & Concurrency Hardening**: Deduplicated nudges passed to `navigator.serviceWorker` by normalized title to prevent duplicate Web Push alarms, and guarded `saveNudge` with `isSavingNudge` against rapid double-clicks.
- **Test Bench**: Added unit tests in `useNudgeScheduler.test.js` and `RemindersPanel.test.jsx` covering persistent seed guards, Service Worker title deduplication, and priority inversion prevention. All 26 test suites (271 unit tests) passing with clean production build.

## [2026-10-08] Task Intake Engine, Matrix Overlook Hardening & Local Qwen 3B (v1.2.38)
- **Today's Scheduled Tasks Fix**: Updated `useWSJFScore.js` to score and surface all non-done tasks (`status !== 'done'`), ensuring tasks with `status: 'scheduled'` and `'in_progress'` appear in Today's Tasks Shuffle and Day Guide instead of showing an empty queue.
- **GitHub Actions Autorun Decommission**: Switched `.github/workflows/deploy.yml` and `health_check.yml` to `on: workflow_dispatch` only, eliminating automated cloud runs and failure notification emails on git push.
- **Milestone Realignment & Biweekly Re-anchoring**: Purged the obsolete SISGP milestone (blocked by 3,000-hr experience requirement), inserted faculty advisor's DAB Converter & EMC research milestone in Supabase, and scheduled a biweekly life-strategy re-anchoring task for Oct 18.
- **ADHD-Friendly Assistant Persona**: Updated `task_intake_engine.js` with an ADHD-friendly persona prioritizing low activation energy micro-steps, strictly 1-2 next physical actions per milestone, and anti-corporate practical DIY engineering focus.
- **Local LLM Model Upgrade**: Upgraded local Ollama execution in `scripts/task_triage.js` and `scripts/lib/llm_utils.js` from `qwen2.5:1.5b` to `qwen2.5:3b`, fitting 100% within the dedicated 4 GB VRAM of the NVIDIA RTX 3050 Laptop GPU for enhanced JSON schema adherence.
- **Deep Task Intake Engine**: Built `scripts/lib/task_intake_engine.js` (`runTaskIntake`) to query upcoming milestones alongside active parent sprint projects, enforce required `parent_task_id` and `milestone_id` schema properties, and atomically insert child subtasks without stripping foreign keys.
- **Weekly Cadence & Pipeline Ordering**: Updated `scripts/weekly_audit.js` to delegate milestone task generation to `TaskIntakeEngine`. Updated `scripts/run_triage_wrapper.ps1` to gate weekly audit task generation to run only on Mondays before `task_triage.js`, preventing daily runaway task duplication.
- **Matrix Canvas Overlook Hardening**: Extracted canvas node filtering from `MatrixCanvasView.jsx` into pure module `src/lib/matrixNodeFilter.js`. Enforced strict invariant where unparented inbox tasks with no deadline cannot render on the 2D constellation plane, keeping them strictly inside the Brain Dump drawer.
- **Canonical Parent Nesting**: Reparented all pending October 7 tasks under their canonical project parents (`Agri Solar Energy Survey Paper`, `Concrete Speaker Portfolio Project`, `Master's Portfolio & Application Strategy`).
- **Test Bench**: Added unit tests in `src/lib/matrixNodeFilter.test.js`. Verified all 26 test suites (264 tests) passing with 100% success and clean Vite PWA production bundle.

## [2026-10-05] LLM Hallucination Fix in Weekly Audit (v1.2.34)
- **Prompt Constriction**: Updated weekly_audit.js prompt to explicitly forbid LLMs from hallucinating corporate marketing tasks (like brand guidelines) for personal DIY hardware projects.
- **Actionable Notes**: Updated JSON schema in weekly_audit.js to prompt the LLM to output actionable instructions and convenience links within the task 
otes field.
- **Cleanup**: Purged old unused scripts from tracking.

## [2026-09-27] Supabase Schema Cache Resilience & Pomodoro Table Alignment (v1.2.33)
- **Pomodoro Table Mapping**: Fixed `PomodoroTimer.jsx` to write focus timer completion records to the canonical `pomodoro_logs` table (`user_id`, `task_id`, `duration_minutes`, `completed_at`, `xp_earned`) instead of the non-existent `focus_sessions` table.
- **PGRST205 Schema Cache Resilience**: Updated `pullData` in `syncManager.js` to gracefully suppress console errors when encountering `PGRST205` / `42P01` / `schema cache` errors for un-migrated tables (such as `practice_scores`).
- **DLQ Mutation Protection**: Configured `flushQueue` in `syncManager.js` to divert un-migrated remote table mutations directly to the Dead Letter Queue (`sync_errors`) with diagnostic reasons, preventing sync queue stalls.
- **Dexie Schema Cleanup**: Removed `focus_sessions` from Dexie v8 schema and `initSyncManager`.
- **Quality Gates & Tests**: Verified all 25 test suites (257 unit tests) passing with 100% reliability and clean production build.

## [2026-09-27] Slide-and-Tap Bottom Navigation & Panel Sub-Menu Architecture (v1.2.32)
- **Slide-and-Tap Bottom Navigation**: Restored the horizontal scrollable slide-and-tap bottom navigation bar in `BottomNav.jsx` with smooth auto-centering on tap, amber active highlight, safe-area inset padding, and direct 1-tap access to all 11 views and utility tools (Day Guide, Constellation, Focus, Goals, Timeline, Journal, Calendar, Curriculum, Orbit, Anchor, Reminders).
- **Sub-Panel Mobile Popup Menus**: Replaced crowded horizontal pill sub-nav strips in multi-view panels (`DayGuideView.jsx` and `FitnessBridge.jsx`) with sleek, dedicated mobile popup menus triggered by a compact active-badge menu button, preserving full desktop horizontal pills.
- **Dashboard Direct Route Integration**: Connected Anchor and Reminders sheet triggers directly to bottom navigation items in `Dashboard.jsx`.
- **Quality Gates & Tests**: Verified 25 test files (255 unit tests) passing with 100% reliability and clean production build.

## [2026-09-27] Mobile Interface Overhaul & Responsive Architecture (v1.2.31)
- **Global CSS Button Override Removed**: Eliminated the destructive blanket media query forcing 44px min-dimensions on all button elements in `global.css`, resolving table blowouts and distortion across MonthlyHabitGrid, YearInPixels, and inline badges.
- **Dynamic Viewport Height & Safe Areas**: Upgraded root layout containers (`App.jsx`, `Dashboard.jsx`, `global.css`) to `100dvh` dynamic viewport height and integrated `env(safe-area-inset-bottom)` / `env(safe-area-inset-top)` for native mobile browser toolbar compatibility.
- **4-Tab Mobile Navigation & Quick Hub**: Redesigned `BottomNav.jsx` with 4 core views (Day Guide, Constellation, Focus, Goals) and a dedicated "More" slide-up drawer hub providing 1-tap access to secondary views (Timeline, Journal, Calendar, Curriculum, Orbit) and tools (Clarity Anchor, Reminders, Focus Timer).
- **Floating Triggers Clutter Removed**: Eliminated raw overlapping floating buttons (`top-20` and `top-32`) from `Dashboard.jsx`, moving Clarity Anchor and Reminders into clean slide-up bottom sheets.
- **Layout & Touch Accessibility Fixes**: Repaired malformed drag handle in `BottomSheet.jsx`, made `AnchorPanel.jsx` fluid (`w-full max-w-full sm:min-w-[384px]`), removed mobile canvas offset in `ConstellationGraph.jsx`, enabled touchscreen-visible action controls in `Timeline.jsx`, and added horizontal scroll safety to `FitnessBridge.jsx`, `DayGuideView.jsx`, and `CurriculumShelf.jsx`.
- **Quality Gates & Build Verification**: Verified 25 test suites (255 unit tests) passing cleanly and verified zero build errors in Vite bundle creation.

## [2026-09-27] Complete Offline Store Coverage, Schema Drift Prevention and Universal offlineApi Migration (v1.2.30)
- **Universal offlineApi Migration**: Completed migration of all remaining features, panels, hooks, and widgets (PomodoroTimer, FitnessBridge, RelationshipsView, BatchImportModal, PlayView, useMorningSequence, useMorningBrief, DayGuideView, useGoogleCalendarSync) to use offlineApi (offlineSelect, offlineInsert, offlineUpdate, offlineDelete).
- **Dexie v8 Schema Expansion**: Added focus_sessions store to Dexie schema v8 and updated initSyncManager with pullData for focus_sessions, workout_logs, meal_logs, weight_logs, and contacts.
- **5-Round Vitest Verification**: Added comprehensive test coverage in src/lib/syncResilience.test.js for focus_sessions, contacts, and offlineSelect filtering. Verified 5 consecutive rounds of 25 test files and 255 tests passing with 100% reliability.
- **Production Build**: Verified clean Vite production bundle and PWA service worker precache generation.

## [2026-09-27] Data Loss Prevention, Universal Offline Mutation Routing and Multi-Round Test Bench (v1.2.29)
- **Universal Offline Migration**: Refactored Timeline.jsx, NodePanel.jsx, DayBriefView.jsx, GoalsPanel.jsx, Journal.jsx, DailyTasks.jsx, PomodoroTimer.jsx, and useGoalCompletion.js to route all database reads and writes through offlineApi (offlineSelect, offlineInsert, offlineUpdate, offlineDelete). Eliminated split-brain mutations where direct Supabase writes bypassed local Dexie state and were overwritten by background sync.
- **IELTS Defaults Seeding**: Added seeded IELTS writing and speaking mock tests (ielts-mock-write-1, ielts-mock-write-2, ielts-mock-speak-1) into DEFAULT_IELTS_PRACTICE_SCORES in curriculumDefaults.js. Updated mergeScoresWithDefaults to match speaking and writing tests without duplications.
- **Sync Resilience and Non-Destructive Ingestion**: Verified non-destructive differential bulkPut in pullData (preventing remote empty responses from wiping local records), added RFC4122 v4 UUID validation across all offline mutations, and expanded initSyncManager to cover all offline tables.
- **Automated Test Bench and 5-Round Verification**: Implemented src/lib/syncResilience.test.js with 15 test suites covering sync lifecycle, poison pill DLQ routing, UUID enforcement, task deduplication history preservation, and parent task quadrant evaluation. Successfully executed 5 consecutive rounds of the full 25-suite / 252-test test suite with 100% pass rate.

## [2026-09-26] Sync Architecture Hardening, Dead Letter Queue, and IELTS Lockdown (v1.2.28)
- **Dead Letter Queue (DLQ)**: Implemented a \sync_errors\ table in IndexedDB (Dexie v6). The syncManager now safely intercepts unrecoverable poison pills and moves them to the DLQ instead of permanently deleting them, preserving your data while unblocking the queue.
- **Sync Architecture Hardening**: Introduced a concurrency mutex (\isFlushing\) to \lushQueue\ to prevent double-inserts during rapid online events, and refactored \clearSynced\ to only target specific successfully processed payloads to eliminate race conditions.
- **Component Offline Migration**: Deeply refactored \TopicCard\, \PlayView\, \CurriculumView\, \useGoogleCalendarSync\, and \useAuth\ to route all database mutations through the \offlineApi\ instead of direct Supabase calls, closing multiple critical offline data-loss vectors.
- **PracticeScoreTracker Integrity Fix**: Removed the string-based ID from offline payloads (letting Supabase generate the UUID) to prevent queue-blocking type mismatch errors. Rewrote default data seeding and legacy migrations to utilize \offlineInsert\ and query the remote backend directly to prevent unbounded duplicate defaults across new devices.
- **IELTS Script Lockdown**: Surgically dismantled the aggressive loose-task deletion and title-clobbering logic in \
est_ielts_tasks.js\. The script now respects user-customized child task titles and leaves all other 'IELTS' tasks strictly alone. Additionally implemented a date-gate so the script gracefully retires after test date.
- **AI Duplicate Generation Fixed**: Added IELTS exclusion filters to \weekly_audit.js\ and \side_quests.js\ so they stop feeding generic AI-generated IELTS tasks into the inbox, successfully terminating the endless creation/destruction cycle between the background scripts.

## [2026-09-26] Gated AI Task Refinement and Offline Practice Score Sync (v1.2.27)
- **Gated Task Refinement**: Added an 'AI Task Auto-Refinement' toggle in SettingsPanel and updated 	ask_triage.js prompt to strictly obey this boolean, preventing the LLM from mutating user task titles unless explicitly permitted.
- **Offline Practice Score Tracker Integration**: Refactored PracticeScoreTracker.jsx to utilize offlineInsert and offlineDelete from offlineApi.js, bridging IELTS scores into the IndexedDB offline sync queue (Dexie v5). Resolved critical bug where network drops erased optimistic cache state upon refresh.
- **Zombie IELTS Task Fix**: Modified 
est_ielts_tasks.js to omit the 'active' status flag for canonical parent and child tasks that already exist, permanently stopping them from being resurrected after the user marked them 'done'.
- **Backup Support**: Added practice_scores to the manual JSON backup export scope in SettingsPanel.

## [2026-09-23] Automated Self-Healing Find and Patch System for Edge Functions (v1.2.24)
- **Edge Function Auto-Patcher**: Created `scripts/auto_patcher.js` to automatically invoke and test `generate-morning-brief` and `scout-opportunities` Edge Functions. If an error is detected, the script utilizes a Gemini Pro LLM subagent to diagnose the error trace, and a Gemini Flash LLM subagent to write a patched TypeScript file, before automatically redeploying and retesting the function.
- **LLM Subagent Architecture**: Upgraded `scripts/lib/llm_utils.js` to accept a `{ preferredModel }` parameter, allowing the auto-patcher to seamlessly route complex logic diagnostic tasks to `gemini-1.5-pro` and fast code-generation rewrites to `gemini-1.5-flash` while retaining fallback resilience.

## [2026-09-22] Synchronous Practice Score Cache Resolution & Architecture Refinement (v1.2.23)
- **Synchronous Initial State Resolution**: Refactored `scores` state in `PracticeScoreTracker.jsx` to resolve synchronously during initial component render via lazy state initializer function. Seamlessly cross-references and merges `DEFAULT_IELTS_PRACTICE_SCORES` with any existing cached scores on frame 0, instantly populating Listening (2 tests) and Reading (4 tests) without flashing or requiring manual user interaction.
- **Removed UI Shortcuts**: Completely removed the manual "Sync Recovered Scores" button and restored the clean original full-width header toggle button layout.
- **Immediate State & Local Storage Mutation**: Updated `handleAdd` and `handleDelete` handlers to immediately update local state and `localStorage` cache for instant UI feedback before dispatching non-blocking background Supabase mutations.
- **Test Suite Updates**: Updated `PracticeScoreTracker.test.jsx` to verify synchronous initial state loading from empty and pre-existing cache on frame 0, immediate state and `localStorage` mutations on add/delete, and removed legacy manual sync button tests.

## [2026-09-22] IELTS Practice Score Default Merging & Manual Recovery Sync (v1.2.22)
- **Practice Score Default Merging**: Exported helper function `mergeScoresWithDefaults` in `PracticeScoreTracker.jsx` that cross-references existing user scores against `DEFAULT_IELTS_PRACTICE_SCORES` using unique ID, normalized title, and keyword substring matching (`january listening test 1`, `listening practice test 201`, `reading practice test 310-313`), seamlessly appending missing default test records and sorting descending by test date.
- **Cache & Supabase Lifecycle Integration**: Upgraded `loadData()` to automatically execute `mergeScoresWithDefaults` on local cache hits and remote Supabase queries, ensuring all 6 baseline IELTS practice tests (2 Listening and 4 Reading tests) immediately populate module statistics, progression timeline, and score history without duplicating records.
- **Header Manual Sync Action**: Added a subtle "Sync Recovered Scores" button with `RefreshCw` icon to the tracker header, allowing instant one-click re-merging of default mock tests with local and cache persistence.
- **Test Suite Verification**: Added comprehensive unit tests for `mergeScoresWithDefaults` and component tests verifying initial localStorage score merging and header sync action. All 23 test suites passing (227/227 tests) and clean production build verified.

## [2026-09-21] IELTS Curriculum Live Topic Sync, Score Badges & External Link Extraction (v1.2.21)
- **Live Supabase Curriculum Synchronization**: Synchronized all 6 recovered mock test entries (Listening Test 201, Jan 2026 Listening Test 1, Reading Tests 310, 311, 312, 313) with completed status, completion dates, official score notes, and resource report links directly into the user's active IELTS curriculum in Supabase (`curriculum_topics` and `curriculum_resources`).
- **TopicCard Score Badges & External Link Extraction**: Enhanced `TopicCard.jsx` with automatic band score and fractional score parsing (`extractScoreInfo`) rendering prominent emerald/gold score badges (`Band 8.5`, `38/40`). Integrated `extractUrlFromNotes` with `safeExternalUrl` sanitization to render direct, clickable external links (`Score Report ->`, `Practice Link ->`) with `target="_blank"` and `rel="noopener noreferrer"`.
- **Dedicated Recovered Mock Tests Overview in CurriculumView**: Added a dedicated "Recovered IELTS Mock Practice Tests & Score Reports" overview section to `CurriculumView.jsx` displaying all 6 mock tests with verification badges, official question banks, and direct score report links.
- **Quality Verification**: Added unit tests in `TopicCard.test.jsx` and `CurriculumView.test.jsx`. All 23 test suites passing (220/220 tests), clean production build (7.3s), ImplementationAuditor 100% YES verification, and SecurityAuditor CLEAN status.

## [2026-09-20] IELTS Practice Mock Test Score Recovery & Interactive Report Links (v1.2.20)
- **IELTS Practice Mock Tests Default Seeding**: Exported `DEFAULT_IELTS_PRACTICE_SCORES` with all 6 authentic mock test scores (2 Listening mock tests up to Band 8.5 and 4 Reading practice tests up to Band 8.0) in `src/data/curriculumDefaults.js`.
- **Mock Question Banks & Report Resources**: Updated `SEED_CURRICULA` under IELTS 2026 Preparation Sprint to include authentic IELTS score report links and Cambridge IELTS Books 16-20 practice test links.
- **PracticeScoreTracker Automated Seeding & Persistence**: Enhanced `PracticeScoreTracker.jsx` to initialize and seed default mock scores into state, cache in `localStorage`, and safely persist to Supabase `practice_scores` when both local cache and remote database are empty.
- **Optional Report URL & External Link Chips**: Added optional score report URL input in the test logger form and sleek clickable external link chips with `ExternalLink` icon in both the chronological progression strip and score log cards.
- **Database Schema & Test Suite**: Added `url` column migration `20260920205000_add_url_to_practice_scores.sql` and updated `docs/DATABASE_SCHEMA.md`. All 21 test suites passing (216/216 tests) and production build verified cleanly.

## [2026-09-20] Weekly Audit Meal Cost Deprecation, Polaris Category Tagging & Parser Security Hardening (v1.2.19)
- **Hostel Mess Dining & Meal Cost Check Deprecation**: Removed the meal cost anomaly check from both heuristic and AI routines in `scripts/weekly_audit.js`. Meals logged without individual prices (e.g., student hostel mess covered by semester fees) no longer trigger false-alarm audit tasks.
- **Polaris Dev Category Tagging**: Configured all audit-generated tasks and milestone reviews in `scripts/weekly_audit.js` to automatically assign `category: 'polaris'`, isolating app maintenance tasks from personal and academic inbox items.
- **AI Task Parser Security Hardening**: Upgraded `parseAITasks` and `insertTasks` in `scripts/weekly_audit.js` to handle both direct arrays and `{ tasks: [...] }` objects, strictly validate task title strings, coerce `estimated_minutes` integers with safe fallbacks, guard insertion calls against non-array inputs, and truncate error log previews to 200 characters to prevent log pollution.
- **Stale Audit Task Cleanup**: Archived the stale "Audit Nutrition Logs" task (`[redacted-uuid]`) in Supabase.
- **Test Suite & Build Verification**: Expanded `scripts/weekly_audit.test.js` with 9 test cases covering cost exclusion, egg anomalies, category forwarding, object parsing, type coercion, and error truncation. All 213 unit tests passing across 21 files and production build verified cleanly.

## [2026-09-19] Complete Universal safeMutate Hardening & Multi-Tenant Isolation (v1.2.18)
- **Universal safeMutate Rollout across 24 Files**: Fully hardened all remaining unhandled, unchecked, and silent try/catch Supabase mutations across the Polaris codebase by routing them through `safeMutate(queryPromise, { throwOnError, context })`.
- **Multi-Tenant User Isolation Scoping**: Fixed missing `user_id` query scoping in `NodePanel.jsx` (nodes, goals, milestones), `TopicCard.jsx` (curriculum_topics), `MonthlyHabitGrid.jsx` (tasks, recurring templates), `StatsModal.jsx` (io_logs), and `CurriculumView.jsx` (curriculum_resources, curriculum_topics), ensuring airtight multi-tenant tenant isolation and RLS compliance.
- **Side Effect and Gamification Guarding**: Guarded all XP awards (`addXP`, `trackXP`), celebratory animations (`celebrate()`), Google Task/Calendar syncing, and form state resets to trigger strictly after confirmed, successful database mutations.
- **Quality Gates & Security Verification**: 21 test suites passing (207/207 tests), clean production build (7.1s), ImplementationAuditor 100% YES verification across all 24 files, and SecurityAuditor CLEAN status with zero vulnerabilities.

## [2026-09-19] Supabase Error-Handling Hardening & safeMutate Architecture (v1.2.17)
- **Tier 1 False-Success & Silent Mutation Protection**: Hardened `generate-morning-brief` edge function to unpack `{ data, error }` across all queries/mutations and throw on error rather than returning false HTTP 200. Replaced fire-and-forget inserts in `PomodoroTimer.jsx` with structured async handling that grants XP only upon verified database persistence. Added explicit `user_id` scoping and error validation to `DailyTasks.jsx` (`toggleTask`, `addTask`, `toggleRecurring`, `deleteTask`) and `useUserSettings.js` (`fetchRemoteSettings`, `insert`, `upsert`).
- **Independent Recurring Subtask Daily Reset**: Enhanced `useRecurringTasks.js` to automatically reset completed child subtasks (`parent_task_id === openTask.id`) from `done` to `active` and update deadlines when a parent sprint remains open and `template.last_generated_date < today`.
- **Universal safeMutate Architecture**: Built `src/lib/safeMutate.js` with comprehensive unit test coverage (`safeMutate.test.js`). Standardizes mutation results (`{ data, error, isSuccess }`), provides contextual error prefixes, and supports `throwOnError` and success/error hooks.
- **Tier 2 Silent Error Swallowing Elimination**: Routed silent try/catch blocks across 7 core frontend files through `safeMutate(..., { throwOnError: true, context: '...' })`, including `DayBriefView.jsx` (`media_log.insert`, `morning_briefs.update`), `DayGuideView.jsx` (`daily_tasks` bridge lookup and insert), `RemindersPanel.jsx` (`tasks.update`), `CurriculumShelf.jsx` (8 seed & autoSeed mutations across categories, curricula, topics, resources, and media log), `PlayView.jsx` (`mini_games.insert`), `useGoogleTasks.js` (`goals.insert`), and `useGoogleCalendarSync.js` (`calendar_events.upsert`).
- **Quality Verification**: All 21 test suites passing (207/207 tests), clean production build (7.3s), ImplementationAuditor 100% YES, SecurityAuditor CLEAN.

## [2026-09-19] Fast AI Multi-Model Routing, Opportunity Scout RSS Recovery & Impeccable Media Log Redesign (v1.2.16)
- **Standardized Fast AI Routing & Timeout Controls**: Standardized Gemini fallback to `gemini-3.7-flash` (primary) and `gemini-3.5-flash` (secondary) with an 8s timeout controller. Streamlined Groq routing across client (`src/lib/llm.js`), edge functions (`supabase/functions/_shared/llm_utils.ts`), and scripts (`scripts/lib/llm_utils.js`) to a 2-model candidate list (`llama-3.3-70b-versatile` -> `llama-3.1-8b-instant`) with a strict 6s AbortController timeout and removed invalid reasoning parameter fields.
- **Opportunity Scout Multi-Source RSS Fallback**: Upgraded `supabase/functions/scout-opportunities/index.ts` and created `scripts/scout_opportunities.js` with direct RSS parsing for Opportunity Desk and FundsForNGOs, enabling opportunity discovery even when external crawler keys are unconfigured. Added strict `user_id` scoping to deduplication queries and insertions.
- **Research Prompt Canonicalization**: Updated `supabase/functions/_shared/personal_prompts.ts` to replace legacy SiC references with current Dual Active Bridge (DAB) converter and power electronics EMC research under faculty advisor.
- **Impeccable Media & Literature UI & In-Place Editing**: Overhauled `AddMediaModal.jsx` and `MediaLog.jsx` with full dual-mode support for creating and editing existing literature and media cards. Enhanced dark void glassmorphic styling, category-colored badges, direct reading URLs, interactive tag chips, 5-star rating controls, and automated metadata scraping via DOI/arXiv/ResearchGate.
- **Test Suite Hardening & Production Build**: Updated unit tests across `llm.test.js` and `MediaLog.test.jsx`. All 19 test suites passing (192/192 tests), production build validated with 0 errors.

## [2026-09-18] Secure Server-Side LLM Proxy, Heuristic Schema Alignment & Triage Hierarchy (v1.2.15)
- **Secure Server-Side LLM Proxy**: Implemented `supabase/functions/llm-proxy/index.ts` with JWT authentication validation (`supabase.auth.getUser()`) and server-side secret access for Groq and Gemini API keys.
- **Client Key Sanitization**: Removed all occurrences of `VITE_GROQ_API_KEY` and `VITE_GEMINI_API_KEY` from `src/lib/llm.js`. Client key resolvers strictly read from `localStorage` for BYOK users and route through the authenticated Supabase `llm-proxy` function when BYOK keys are absent, throwing clean errors for deterministic Tier 3 heuristic fallback.
- **Heuristic Schema Alignment**: Updated `estimateDurationHeuristic` across `DayGuideView.jsx`, `MatrixCanvasView.jsx`, and `TaskMatrix.jsx` to return `{ minutes, mentalLoad, taskType }` across Low (20-25m), Medium (30-40m), and High (45-60m) cognitive loads. Database updates now uniformly write `estimated_minutes`, `time_estimate_minutes`, `mental_load`, and `estimate_source: 'heuristic'`.
- **Triage vs Urgency Inheritance Precedence**: Updated `scripts/task_triage.js` to compute `parentTaskIdsWithChildren` and exclude parent tasks with subtasks from general LLM / heuristic quadrant triage. Urgency inheritance (`triageParentTasksUrgency`) is now the sole authority for assigning quadrants to parent tasks with active child subtasks.
- **Canonical Application Subtask Fallback**: Standardized 5 canonical application subtasks in `generate-application-subtasks` edge function with exact `time_estimate_minutes`, `mental_load`, and `estimate_source: 'heuristic'` metadata.
- **Test Suite and Build Verification**: Added unit tests in `src/lib/llm.test.js` and `scripts/task_triage.test.js`. Verified clean production bundle build with zero client key leaks in `dist/`. All 19 test suites passing (191/191 tests).

## [2026-09-18] AI Fallback Resilience, Multi-Model Router & Test Suite Hardening (v1.2.14)
- **Sanitized Groq Model Router**: Updated `getBestGroqModel` across client, edge functions, and CLI scripts with strict regex exclusions (`/whisper|guard|prompt-guard|safeguard|embed|bge|vision|rerank|orpheus|allam|compound/i`) and prioritized candidate fallbacks (`llama-3.3-70b-versatile`, `llama-3.1-70b-versatile`, `qwen/qwen3.8-27b`, `qwen-2.5-32b`, `llama-3.1-8b-instant`, `llama3-70b-8192`, `mixtral-8x7b-32768`).
- **Multi-Model Candidate Retries & Gemini Cascade**: Implemented automated retry across candidate models in Groq if error codes 400/404/429/500/503 occur, cascading seamlessly into Gemini models (`gemini-2.5-flash`, `gemini-2.0-flash`, `gemini-1.5-flash`) with automatic `<think>` tag stripping and markdown fence normalization.
- **Non-Blocking Key Resolvers**: Updated `getGroqKey` and `getGeminiKey` in `src/lib/llm.js` to read from localStorage and Vite environment variables without blocking automated threads with browser prompts.
- **Edge Functions Tier 3 Fallbacks**: Added user JWT and service role fallback resolution to `generate-morning-brief`, `scout-opportunities`, and `generate-application-subtasks`. When AI providers are unavailable, functions fall back to direct RSS pool synthesis, keyword scoring, or canonical application checklists so requests never fail or return empty states.
- **In-App Component Heuristic Fallbacks**: Removed hard `getGroqKey()` gating across `DayGuideView`, `MatrixCanvasView`, `TaskMatrix`, `GoalsPanel`, `FitnessBridge`, and `Timeline`. Added deterministic keyword and regex heuristics so duration estimation, goal audits, workout reviews, and micro-step breakdowns work instantly offline.
- **Task Triage Resilience**: Updated `scripts/task_triage.js` to try Ollama, then Groq/Gemini, and fall back deterministically to Eisenhower quadrant heuristics based on deadlines, strategic keywords, and task duration.
- **Test Suite Repairs**: Fixed dangling code in `RemindersPanel.test.jsx`, converted static date in `useRecurringTasks.test.js` to dynamic relative offset, and updated model assertions in `llm.test.js`. All 19 test suites passing (186/186 tests).

## [2026-09-17] Gemini LLM Fallbacks & Data Persistence Fix (v1.2.13)
- **Data Persistence**: Fixed a bug in the nest_project_tasks script that was indiscriminately resetting manual user edits (like deadlines and titles) for canonical project parent tasks.
- **Pervasive Gemini Fallback**: Refactored 6 React frontend components and 2 Node cron scripts to uniformly use the new gemini-3.7-flash fallback utility logic. This drastically improves the reliability of all AI features during Groq outages.

## [2026-09-17] Redundant Buttons Cleanup & UI Polish (v1.2.11)
- **Unified Actions**: Removed the redundant LogOut icon from HUD.jsx, as it is already accessible at the bottom of the main Settings drawer.
- **Settings Deduplication**: Removed the redundant Sliders settings icon button from the Reminders panel header. Notification preferences are already accessible via the main Settings drawer in the HUD.

## [2026-09-16] Self-Healing LLM Router & UI Polish (v1.2.10)
- **Self-Healing LLM Resolver**: Built a dynamic getBestGroqModel utility to actively poll the Groq API (GET /openai/v1/models) for available models, preventing hard crashes when models are deprecated (like qwen3.6-27b or llama3-8b-8192).
- **Backend & Script Integration**: Injected dynamic resolution into Supabase Edge Functions (morning brief, scout) and local Node cron scripts (side quests, weekly audit).
- **Frontend Fallback**: Added robust API querying logic into src/lib/llm.js for all client-side Groq requests.
- **Task Triage Optimization**: Implemented autoHealOrphanTemplates in task_triage.js to clean up orphaned subtasks spawned by deleted recurring templates.
- **Task Picker UI Streamline**: Completely removed the big 'Start Focus' button from TaskPickerModal.jsx. Converted it into a subtle hover-action Play icon, and added flex-wrap to ensure metadata (time, mental load, deadline) wraps cleanly without squishing on mobile.
- **Header Fixes**: Fixed the HUD overlapping bug by truncating the user XP title and protecting the Settings/Logout icons with shrink-0 bounds.
- **Reminders Tag Fix**: Removed the redundant 'OVERDUE' text string badge from neglected tasks in the Reminders panel, leaving only the red border and pulse animation for cleaner UI.
- **Task Details Layout**: Reorganized 'Time Estimated', 'Deadline', and 'Category' in the matrix details drawer into a streamlined single-row 3-column grid for better horizontal space efficiency.
- **Cloud Crons Deleted**: Removed legacy GitHub actions (.github/workflows) that were failing because Polaris relies on a local offline architecture.

# Changelog

## [2026-09-16] Header Overlap Fix, Overdue Tag Removal & Matrix Drawer Streamlining (v1.2.9)
- **Header Overlap & Action Grouping**:
  - Restored `LogOut` icon button alongside `Settings` in the HUD top-right action group wrapped in a `shrink-0` flex container.
  - Added text truncation (`truncate max-w-[110px] xl:max-w-[160px]`) and tooltip title to the XP level rank display, preventing text overflow and overlap on compact or high-DPI displays.
- **Redundant Overdue Tag Removal**:
  - Removed redundant text badge `OVERDUE` from focus task cards in `RemindersPanel.jsx`.
  - Retained red border, red glassmorphic background highlight, and shimmer alert animation on overdue cards, maintaining strong visual urgency without superfluous label clutter.
- **Task Drawer Field Consolidation**:
  - Consolidated `Time Estimate`, `Deadline`, and `Category` fields in `MatrixCanvasView.jsx` from 3 stacked rows into a compact single 3-column grid row (`grid grid-cols-3 gap-2`), matching the upper Quadrant / Load / Status row layout.
- **Subtle Integrated Start Focus Button**:
  - Replaced the bulky full-width bright orange `Start Focus Now` button with a clean, glassmorphic amber action chip (`bg-gold/15 text-gold border border-gold/30 hover:border-gold/50`) neatly integrated in the top badge strip.

## [2026-09-16] Cloud Workflow Removal & Local Script Hardening
- **Decommissioned Cloud Cron Workflows**: Removed `.github/workflows/side_quests.yml` and `.github/workflows/weekly_audit.yml`. Scheduled cloud runs failed because GitHub repository secrets were missing and storing admin service keys in the cloud violates local-first offline architecture.
- **Local Automation Alignment**: Reaffirmed Windows Task Scheduler (`PolarisTaskTriage`) and local scripts as the canonical automation runner for offline/local-first task processing.
- **Script Hardening for Local Execution**:
  - `scripts/side_quests.js`: Added fallback for `VITE_GROQ_API_KEY` and updated decommissioned Groq model `llama3-8b-8192` to active model `qwen/qwen3.8-27b`. Verified `--dry-run` execution.
  - `scripts/weekly_audit.js`: Added `dotenv/config` loading, fallback for `VITE_GROQ_API_KEY`, and updated Groq model to `qwen/qwen3.8-27b`. All 3 unit tests passing.
- **Retained Core GitHub Workflows**: GitHub Pages deployment (`deploy.yml`) and schema drift checking (`health_check.yml`) remain active.

## [2026-09-14] Subtask Matrix Reflection, Recurring Task Subtask Reset & Impeccable UI Redesign (v1.2.8)
- **Recurring Task Daily Subtask Reset**: Fixed recurring routine state machine in `useRecurringTasks.js` so that when a recurring parent task is recycled on a new day, all associated child subtasks are automatically reset to `status: 'active'` and `deadline: today`, waking up each morning with a fresh checklist instead of carrying over completed subtasks from yesterday.
- **Subtask Completion Cascades & Matrix Reflection**:
  - In `MatrixCanvasView.jsx` and `TaskMatrix.jsx`: when all subtasks of a parent task are completed, the parent task is automatically marked `status: 'done'`.
  - When unchecking a subtask from `done`, it correctly reverts to `status: 'active'` and restores any completed parent task back to `status: 'active'`.
  - When completing a parent task directly on the Matrix canvas, `status: 'done'` automatically cascades to all open child subtasks.
- **Cross-Component Real-Time Event Sync**: Added window event listener for `polaris-tasks-changed` in `MatrixCanvasView.jsx` to automatically refresh task nodes when tasks or subtasks are updated anywhere in Polaris.
- **Strict ID Matching in Today's Tasks**: Updated `useTodaysTasks.js` to match task toggles strictly by `id: item.id`.
- **Impeccable Subtasks Drawer & Canvas UI Redesign**:
  - **Full Title Readability**: Removed aggressive truncation from subtask titles in the Details drawer, allowing natural text wrapping with high clarity.
  - **Legible Completed Items**: Replaced dim, low-contrast text with crisp `text-slate-400 line-through` styling and clear `✓` markers.
  - **Hover-Revealed Action Controls**: Reordering arrows (`ChevronUp`, `ChevronDown`) and delete actions (`Trash2`) now smoothly reveal on card hover (`opacity-0 group-hover:opacity-100`), reclaiming 50% horizontal card space for text.
  - **Sleek Single-Row Next Action**: Eliminated the bulky 2nd row and oversized yellow banner. Replaced with an amber accent card border, an inline `Next Action` badge, and a direct `Play` focus launch button.
  - **Expanded Canvas Pill Breathing Room**: Increased max width of active subtask pills on the 2D canvas to `500px`.
- **Test Suite Verification**: Added unit tests in `useRecurringTasks.test.js` and `MatrixCanvasView.test.jsx`. All 18 test files passing (181 / 181 tests).

## [2026-09-14] IELTS Module Average Bands, Sub-3-Test Floors & Supabase Persistence (v1.2.7)
- **Supabase Canonical Persistence & Local Fallback**: Created `practice_scores` database table with RLS policies, multi-tenant `user_id` scoping, and cascading curriculum delete. Integrated into `PracticeScoreTracker.jsx` with automatic migration of legacy `localStorage` entries and offline cache fallbacks.
- **Official IELTS Raw-to-Band Matrix**: Implemented exact Liz conversion matrices for Listening (out of 40) and Academic Reading (out of 40), with direct band inputs for Writing, Speaking, and custom modules.
- **Official IELTS Overall Band Rounding**: Implemented official arithmetic mean calculations with rounding (.25 -> .5, .75 -> next whole band), active module count indicators, and 7.5+ target comparisons.
- **Sub-3-Test Floor Trend Logic**: Implemented deterministic trend badge states preventing misleading 0.0 or premature delta indicators:
  - 0 tests: `No data yet` (neutral)
  - 1 test: `Baseline (1 test)` (neutral)
  - 2 tests: Direct comparison (`+X.X vs Test 1`, `-X.X vs Test 1`, or `Stable (2 tests)`)
  - 3+ tests: Rolling recent 3 tests average vs baseline average (`+X.X vs baseline`, `-X.X vs baseline`, or `Stable (±0.0)`).
- **Module Filter Tabs & Chronological Progression Strip**: Added interactive skill filter tabs (`All`, `Listening`, `Reading`, `Writing`, `Speaking`) and a horizontal progression timeline strip tracking chronological band improvements.
- **Matrix Canvas UI Decluttering**: Removed the written duration chip (`~min left`) on parent task cards leaving only the clean subtask counter button (`0/5`). Replaced the standard bullet dot (`●`) directly with the amber `Sparkles` star icon (`✨`) when an urgent subtask is due within 48h, eliminating visual redundancy and duplicate markers.
- **Database Schema & Safe Client Registry**: Updated `docs/DATABASE_SCHEMA.md` and added `practice_scores` to `ALLOWED_TABLES` in `scripts/lib/safe_supabase.js`.
- **Test Suite Verification**: Added comprehensive unit and component test suite in `PracticeScoreTracker.test.jsx` with 15 tests covering band calculation, rounding, trend floors, filtering, migration, and CRUD persistence.

## [2026-09-14] Media & Lit Auto-Fetch Link Metadata, Research Paper Citations & Page View State Persistence (v1.2.7)
- **Universal Link Metadata Fetcher**: Built `src/lib/linkMetadataFetcher.js` with multi-tier automatic extraction for dropped URLs:
  - **Academic Papers & Preprints**: Direct CORS-friendly querying of OpenAlex and Crossref APIs for ResearchGate URLs (via title slug), DOIs (`10.xxxx/...`), and arXiv preprints (`arxiv.org/abs/...`), pulling exact paper titles, full author lists, journal/venue citations, publication dates, and abstracts without API keys or CORS issues.
  - **General Web Articles & Media**: Automated OpenGraph and metadata extraction via Microlink API for Substack, Medium, news, tech blogs, YouTube, and podcasts with graceful rate-limit handling and resilient URL slug fallbacks.
- **Top Quick-Drop Link Bar**: Added a fast URL paste bar directly at the top of `MediaLog.jsx` (`[ 🔗 Paste link... ] [ ⚡ Auto-Fetch & Add ]`) and in `AddMediaModal.jsx`, allowing 1-click auto-population and saving.
- **Dedicated Sub-View Category Filters**: Added clean category sub-views inside `MediaLog.jsx` (`All Items`, `📄 Research Papers`, `📰 Articles & News`, `📚 Books`, `🎙️ Audio & Video`) keeping Media & Lit unified on the shelf while offering dedicated academic reading focus.
- **First-Class Research Paper Styling**: Added `'paper'` to canonical `MEDIA_TYPES` with distinct sky/cyan accent badges, full citation metadata (authors, venue, year), expandable abstract drawers, and direct `Read Paper ->` external links.
- **Page View & Tab State Persistence on Refresh**:
  - `Dashboard.jsx`: Initialized `activeView` from `localStorage` (`polaris_active_view`) so that hard browser reloads and POLARIS logo clicks restore the user's exact active view instead of resetting to Constellation.
  - `CurriculumShelf.jsx`: Initialized `activeTab` from `localStorage` (`polaris_curriculum_tab`) preserving the selected curriculum shelf tab.
- **Security & Quality Verification**: Enforced multi-tenant `user_id` query scoping, safe external URL sanitization, zero CSS gradients, zero em/en dashes, and 100% test coverage across 17 test suites (161 tests passing).

## [2026-09-14] Settings Consolidation, Task System Overhaul & UI Decluttering (v1.2.6)
- **Task Hierarchy Unification & Split-Brain Resolution**: Unified task hierarchy strictly under `tasks.parent_task_id`, deprecating the legacy polymorphic `subtasks` table. Migrated legacy subtasks to `tasks` and established canonical parent sprints for IELTS and core portfolio/research projects.
- **Single-Row Recurring State Machine**: Hardened `useRecurringTasks.js` to strictly target root tasks, enforce open-task guards (never clone active tasks), and recycle only completed canonical rows on scheduled days.
- **Matrix Canvas UI Decluttering**: Replaced bulky `~X min left` text with compact duration chips rendered in amber (`text-amber-400 border-amber-500/30 bg-amber-950/40`) when indicating remaining subtask duration. Replaced text `Urgent Step Due` banners with subtle star icons (`Sparkles`) next to task bullets when subtasks are due within 48h.
- **Unified Navigation & Logout**: Removed the standalone Logout button from the top HUD bar and unified Sign Out into `SettingsPanel.jsx` (with a prominent direct Sign Out action in the modal header and in the Data & Account section).
- **Reminders Panel Quick Access**: Kept the header settings button in `RemindersPanel.jsx` directly opening the unified `SettingsPanel` scrolled to the Reminders section (`initialSection="reminders"`).
- **Interactive Task Picker Modal**: Created `TaskPickerModal.jsx` allowing users to search and filter active tasks by quadrant (`All`, `Q1`, `Q2`, `Q3`, `Q4`, `Backlog`) and launch any task into active focus with 1 click.
- **Matrix Canvas & Details Focus Launcher**: Added a prominent "Start Focus Now" button in the Matrix Details drawer and a quick-start `Play` button on individual subtasks, keeping the Launch Pad timer and Matrix active-next-action state fully synchronized via the global `polaris-start-task` event.
- **Surprise Task Modal Focus Action**: Added a direct "Start Focus" button (`Play` icon) to `SurpriseTaskModal.jsx` to immediately start randomized tasks in the Launch Pad timer.
- **Domain Context Sanitization**: Purged all inaccurate SiC references across documentation and scripts, aligning with canonical Dual Active Bridge (DAB) Converter & Power Electronics EMC research under faculty advisor at home university.
- **Quality Gates & Test Coverage**: Added comprehensive test suites in `TaskPickerModal.test.jsx` and `SurpriseTaskModal.test.jsx`, updated `SettingsPanel.test.jsx`, `MatrixCanvasView.test.jsx`, and `RemindersPanel.test.jsx`, verified 151 unit tests across 16 test suites, and completed full `ImplementationAuditor` and `SecurityAuditor` quality gates.

## [2026-09-14] RemindersPanel Section Collapsing Fix (v1.2.5)
- **Persistent Section Headers**: Fixed issue in `RemindersPanel.jsx` where collapsed sections disappeared if their item count was zero, preventing users from re-expanding the sections without refreshing the page. Extracted `CollapsibleSection` to a top-level component with consistent state binding for `Nudges`, `Task Reminders`, `Habits`, and `Reach Out`.
- **Test Coverage**: Added test in `RemindersPanel.test.jsx` verifying that collapsing and re-expanding sections functions as intended regardless of item counts.

## [2026-09-14] Morning Brief Curriculum Media Log Routing & External Reading Links (v1.2.4)
- **Decoupled Morning Brief Reading Items from Tasks**: Bookmarking news and tech breakthrough articles in `DayBriefView.jsx` now inserts records directly into the Personal Curriculum (`media_log` table) under `media_type: 'article'`, `tags: ['morning-brief', 'article']`, `status: 'want_to'`, and `recommended_by: 'Morning Brief'` instead of generating task clutter in the active matrix.
- **Direct Web Article Reading Links**: Enhanced `MediaLog.jsx` to automatically extract article URLs from review notes or summaries and render clean, direct `Read Article ->` external links (`ExternalLink` with `safeExternalUrl` in a secure `_blank` window).
- **Tag Filtering in Curriculum**: Added active tag filter dropdown and clickable `#tag` badges across media cards in `MediaLog.jsx`, enabling instant 1-click filtering by `#morning-brief` or topic tags.
- **Safe Supabase Allowlist & Data Migration**: Added `media_log` to `ALLOWED_TABLES` in `safe_supabase.js` and executed `scripts/migrate_reading_tasks_to_media_log.js` to migrate existing reading tasks (including `Read: Dense-Fluid Pumped Hydro Works. Scaling It Is The Problem.`) out of `tasks` and into `media_log`.
- **Test Suite & Build Verification**: Added comprehensive unit test suite in `MediaLog.test.jsx` (all 138 tests passing across 14 test suites, clean build verified).

## [2026-09-13] Focused Next-Action Canvas Presentation, Dynamic Urgency Migration & SiC EMI Research Isolation (v1.2.3)
- **Focused Next-Action Selection Algorithm**: Implemented pure deterministic 3-tier algorithm `computeActiveSubtask`: Tier 1 (subtask due within 48h with lowest estimate), Tier 2 (`in_progress` / `priority: high` flag), and Tier 3 (sequential position with low-friction warm-up nudge when first subtask >60m and high load).
- **Single Next-Action Canvas Rendering**: Expanding a project parent card on the 2D Matrix Canvas renders ONLY the single active next-action subtask pill beneath the parent card, accompanied by a compact button `+ {X} queued in Project Drawer`. Checking off the active subtask immediately promotes the next subtask in place without a page reload.
- **Dynamic Urgency Migration**: Gated behind `auto_quadrant_suggest`:
  - When OFF: renders a subtle `Urgent Step Due` indicator on parent cards when an active subtask is due within 48h, without changing quadrants.
  - When ON: elevates parent task to Q1 when an active subtask is due within 48h, and displays a `"Move back to Q2?"` chip when urgent subtasks are completed (never settles back silently).
- **Details Drawer Pipeline Manager**: Added `ACTIVE NEXT ACTION` badge and `Set as Next Action` override action directly on subtask items in the Details drawer, with up/down reordering controls.
- **SiC EMI & DAB Converter Research Isolation**: Created canonical project parent `SiC EMI & DAB Converter Research (faculty advisor)` linked to milestone `SiC EMI / Power Converter Research Placement`, reparented all 8 DAB converter subtasks, and updated `nest_project_tasks.js`.
- **Triage & Test Verification**: Added parent task urgency evaluation in `scripts/task_triage.js` and expanded unit tests in `MatrixCanvasView.test.jsx` and `task_triage.test.js` (all 134 tests passing across 13 test suites).

## [2026-09-13] Canonical Project Task Nesting, 2D Matrix Canvas Streamlining & Per-Task Recurring Controls (v1.2.2)
- **Canonical Project Sprint Nesting**: Executed `scripts/nest_project_tasks.js` to nest 38+ loose child tasks under 4 canonical sprint parents: `CHAARG Hardware & PCB Documentation`, `Agri Solar Energy Survey Paper (MDPI Energies)`, `Master's Portfolio & Application Strategy`, and `Concrete Speaker Portfolio Project`. Archived completed non-P0 REEF internship tasks.
- **2D Matrix Canvas Streamlining**: Removed `mental_load` badges from 2D canvas card pills to eliminate visual noise (kept in the Details drawer). Consolidated duplicate duration markers: parent cards with subtasks display only remaining time (`~X min left`), while standalone tasks show `{estimate}m`.
- **Per-Task Recurring Controls**: Added direct "Repeat Daily / Recurring" toggle switch in the task Details drawer (`MatrixCanvasView.jsx`) with live synchronization to `recurring_task_templates` and `tasks.source_template_id`. Added recurring status indicator (`RefreshCw`) on active recurring task cards.
- **Subtask Quadrant Omission**: Hardened `MatrixCanvasView.jsx` and `TaskMatrix.jsx` to strictly exclude child subtasks (`parent_task_id != null`) from root quadrant slots and backlog queues, ensuring clean 2D quadrant views.
- **Unified Recurring Task Management**: Added active template manager in `SettingsPanel.jsx` with instant on/off toggles.

## [2026-09-13] IELTS Task Nesting & Task Triage Subtask Hardening (v1.2.1)
- **Safe Supabase Allowlist & Task Update Scope**: Added `recurring_task_templates`, `task_estimate_calibration`, and `user_settings` to `ALLOWED_TABLES` in `safe_supabase.js`, and expanded `allowedKeys` for `tasks` updates to include time estimates, mental load, canvas coordinates, notes, deadline, and estimate source.
- **Subtask Deduplication Isolation**: Scoped active task title indexing in `deduplicateActiveTasks` and `identifyDuplicatesAndMerge` by `sub:parent_task_id:title` vs `root:title`, guaranteeing child subtasks across different parent tasks are never merged or deduplicated against each other.
- **Root-Only Triage Classification**: Added `is('parent_task_id', null)` constraint to `unsortedTasks` query in `task_triage.js` and updated `deduplicateTasks` to only consider root tasks when checking against active tasks.
- **Quadrant Propagation**: Implemented automatic quadrant propagation to all child subtasks whenever a parent task's quadrant is updated during triage.
- **Recurring Task Hierarchy Safety**: Hardened `useRecurringTasks.js` to strictly match and recycle root tasks (`!parent_task_id`), protecting subtasks from being misidentified as recurring template instances.
- **IELTS Canonical Parent Sprint**: Created and executed `scripts/nest_ielts_tasks.js` to link the IELTS milestone, establish the canonical parent sprint task ("IELTS Preparation Sprint (Oct 3 Exam)"), nest all 4 skill practice subtasks (Writing, Speaking, Reading, Listening), and consolidate loose duplicates.
- **Automated Test Suite**: Added test coverage in `scripts/task_triage.test.js` and `src/hooks/useRecurringTasks.test.js` verifying subtask deduplication isolation, child subtask omission during triage, and dry-run execution safety (all 117 tests passing).

## [2026-09-13] Matrix & Triage Overhaul (v1.2.0)
- **Phase 0 (Security Hardening, Crash Prevention & Decomposition)**:
  - Enforced strict `user_id` query scoping across all Supabase mutations in `Journal.jsx`, `GoalsPanel.jsx`, `MediaLog.jsx`, `RelationshipsView.jsx`, `useGoogleCalendarSync.js`, `useContactReminders.js`, and `CurriculumView.jsx`.
  - Added null guards and defensive fallbacks across `MatrixCanvasView.jsx`, `FitnessBridge.jsx`, `CalendarView.jsx`, `DayChunker.jsx`, and `TaskMatrix.jsx`.
  - Removed invalid `scheduled_day` SQL updates in `TodaysTasksShuffle.jsx` and persisted daily schedule in `localStorage`.
  - Decomposed the 1,743-line `ReachOutView.jsx` into modular components (`ReachOutTargetCard`, `ReachOutFilterBar`, `TargetFormModal`, `BatchImportModal`, `reachOutConstants`).
  - Purged all CSS/Tailwind gradients (`IOBalanceBar`, `Starfield`, `CurriculumShelf`, `global.css`) and replaced all legacy em dashes in `curriculumDefaults.js` and `xpRewards.js`.
- **Phase 1 (Recurring Task Deduplication)**:
  - Upgraded `useRecurringTasks.js` to inspect active/scheduled tasks before creating or recycling, preventing duplicate active rows for recurring templates.
  - Implemented `deduplicateActiveTasks` clustering in `scripts/task_triage.js` to deduplicate active tasks across all categories.
- **Phase 2 (Unified Task Hierarchy Migration)**:
  - Added `milestone_id` to `tasks` table with foreign key to `milestones`.
  - Migrated legacy `subtasks` table rows directly into the unified `tasks` table with `milestone_id` and `parent_task_id`.
  - Refactored `Timeline.jsx`, `FocusBoard.jsx`, `NodePanel.jsx`, and `MatrixCanvasView.jsx` to query and mutate `tasks` directly.
- **Phase 3 (AI Time Estimates & Mental Load in Triage)**:
  - Added `time_estimate_minutes` and `mental_load` ('low', 'medium', 'high') to `tasks` and Groq subtask generator prompts.
  - Implemented automatic remaining time calculation (`~X min left`) on parent task cards in `MatrixCanvasView.jsx`.
  - Created `task_estimate_calibration` table to log estimate adjustments when edited by the user.
  - Added stale parent task detection in `task_triage.js` to flag inactive subtask trees after 3 days.
- **Phase 4 (Unified Settings Panel)**:
  - Created `user_settings` table and `useUserSettings.js` hook with dual `localStorage` and Supabase sync.
  - Built unified `SettingsPanel.jsx` covering Triage & Matrix, Reminders & Nudges, Focus & Audio, and Data & Account.
  - Added `auto_quadrant_suggest` toggle with clickable suggestion chips (`Move to Q2`) that require explicit user confirmation.
- **Verification**: All 111 unit tests across 13 test suites passing cleanly. Build verified with zero errors.

## [2026-09-13] Google OAuth Compliant Privacy Policy, Terms of Service & Legal Infrastructure (v1.1.8)
- **Standalone Static Legal Pages**: Created `public/privacy.html` and `public/terms.html` with Polaris dark void theme (#030712), glass card surfaces (#0f172a / rgba(15,23,42,0.7)), and gold/amber accents (#f59e0b, #d97706), with zero gradients.
- **Google Limited Use Disclosure**: Explicitly stated adherence to the Google API Services User Data Policy and Limited Use requirements, confirming zero advertising, no market research, human access restrictions, and strict non-transferability of Google user data.
- **In-App React Legal Components**: Implemented `src/pages/PrivacyPolicy.jsx` and `src/pages/TermsOfService.jsx` with full glassmorphic styling and back navigation.
- **Unauthenticated Legal Routing**: Updated `src/App.jsx` to dynamically route pathnames (`/privacy`, `/privacy.html`, `/terms`, `/terms.html`) and URL hashes (`#/privacy`, `#/terms`) directly to legal documentation without requiring active user authentication.
- **Login & Settings Legal Access**: Added Terms of Service and Privacy Policy consent links to `Login.jsx` footer and integrated a dedicated "Legal & Privacy Policies" section into `SettingsPanel.jsx` with Google API disclosures and data backup references.
- **Automated Test Suite**: Added `src/pages/LegalPages.test.jsx` (9 tests covering Privacy Policy headers, mandatory Google Limited Use text, data restrictions, Terms of Service sections, and hash routing in App). All 87 tests passing.
- **App Version Bump (v1.1.8)**: Bumped version in `package.json` to v1.1.8.

## [2026-09-13] Task Card Selection Crash Fix & App-Wide Stability Hardening
- **Task Card Click Crash Resolution**: Fixed a fatal runtime `ReferenceError: statusDropdownOpen is not defined` in `MatrixCanvasView.jsx`. Declared `statusDropdownOpen` state with `useState(false)` and attached automatic cleanup effects on tab transitions and task deletions.
- **Defensive Null-Safety & Fallbacks**: Added fallback guards across all task attribute inputs in the Matrix Details drawer (`title`, `notes`, `quadrant`, `estimated_minutes`, `status`, `deadline`, `category`).
- **Security Hardening on Timeline**: Enforced explicit `user_id` query scoping across all `milestones` and `subtasks` updates and deletions in `Timeline.jsx`, and guarded `fetchMilestones` against initial null `user` states.
- **MatrixCanvasView Unit Test Suite**: Created `src/components/views/MatrixCanvasView.test.jsx` (6 tests covering canvas card clicks, backlog clicks, status dropdown opening and updates, field edits, and task deletion). All 78 tests across 9 test suites passing.
- **App Version Bump (v1.1.7)**: Bumped version in `package.json` to trigger PWA service worker refresh.

- **In-App Notification Settings Panel**: Created `NotificationSettingsModal.jsx` and `useNotificationSettings.js`, providing an intuitive configuration panel accessible from the Reminders panel header.
- **Configurable Task Notification Modes**: Added 4 distinct reminder modes:
  - `focus_only`: Alerts only for the primary active/ongoing focus task, stopping notification spam from backlog tasks.
  - `consolidated`: Combines overdue tasks into a single summary notification.
  - `all`: Alerts for all overdue tasks and reminders.
  - `off`: Keeps all tasks visual-only in the UI with zero push/sound notifications.
- **Granular Toggles & Frequency**: Added toggles for System Habit Nudges (Water, Posture, Break), Pomodoro timer completion alerts, Master Mute (Do Not Disturb), and a task reminder interval selector (30m, 60m, 120m, 240m).
- **Dynamic Scheduler Integration**: Updated `useNudgeScheduler.js` and `src/sw.js` to dynamically filter task and habit notifications in real time based on active user preferences.
- **Eisenhower Matrix Filter Preference Memory**: Added automatic `localStorage` persistence in `MatrixCanvasView.jsx` for all canvas filter toggles (`Hide Polaris Edit`, `Hide Reminders`, `Hide Scheduled Tasks`) so user preferences are remembered across navigation and sessions.
- **Test Suite Expansion**: Added unit tests in `useNudgeScheduler.test.js` and `RemindersPanel.test.jsx` (all 71 tests passing).

## [2026-09-12] Focus Board Bugfix, Ghost Item Purge & Backburner Restoration
- **Root Cause Resolution**: Resolved an accidental paste error from commit `c5b7ea4` where `addFocus` replaced the body of `fetchBackburner`, causing `addFocus` to be undefined, wiping out `backburner` state, and triggering blank focus item insertions on every mount.
- **Ghost Record Cleanup**: Added automatic detection and deletion of empty/blank focus records (`offlineDelete`) during `fetchFocus` to clean up corrupted Dexie/Supabase entries.
- **Resilient Seeding**: Added auto-seeding of `DEFAULT_FOCUS_ITEMS` if zero focus records exist for the user, ensuring active slots are immediately populated.
- **Full Action Restoration**: Restored `addFocus`, `fetchBackburner`, `completeFocus`, `sendToBackburner`, `promoteToFocus`, and `deleteBackburner`.
- **Focus Item Direct Delete**: Added `deleteFocus` function and a `Trash2` icon button to focus item cards.
- **Cross-View Synchronization**: Connected `FocusBoard.jsx` to the `polaris-tasks-changed` window event listener for seamless background synchronization.
- **Comprehensive Test Suite**: Added `src/components/panels/FocusBoard.test.jsx` (8 unit tests covering rendering, seeding, ghost cleanup, adding, backburner flows, and event listeners).
- **App Version Bump (v1.1.6)**: Bumped version in `package.json`.

## [2026-09-12] Reminders Panel Live Synchronization & Focus Neglect Illumination
- **Live Cross-View Reactivity**: Added local `polaris-tasks-changed` window event dispatching across all `offlineApi.js` mutations (`offlineInsert`, `offlineUpdate`, `offlineUpsert`, `offlineDelete`) and connected `RemindersPanel.jsx` to both local window events and Supabase Postgres Realtime. Crossing off or modifying tasks in the Matrix, Brain Dump, or Day Guide now immediately reflects in the Reminders Panel.
- **Focus Task Direct Illumination & Shimmer**: Neglected or overdue focus tasks (`deadline <= today` or `skip_count >= 3`) are illuminated directly within their Focus Task cards with red accent styling, randomized shimmer pulse animation (`shimmerDuration`, `shimmerDelay`), and status badges (`OVERDUE`, `DUE TODAY`, `NEGLECTED`), preventing visual habituation.
- **Zero Duplication in Needs Attention**: Strictly excluded `ongoingTask` and `nextTask` from the Needs Attention candidate pool, eliminating redundant multi-card display.
- **Needs Attention Curation**: Prioritized non-focus quick-win tasks (`estimated_minutes <= 15` or same-day deadline), due system nudges, incomplete daily habits, and overdue contacts, capped at the top 2 visible items with a remaining count indicator.
- **Security Hardening**: Enforced explicit `user_id` query scoping across all nudge update and delete operations in `RemindersPanel.jsx`.
- **App Version Bump (v1.1.5)**: Bumped version in `package.json` to trigger PWA service worker refresh.

## [2026-09-12] Master's Strategy & Tracker Deadlines Synchronization
- **Comprehensive Master's Strategy Update**: Updated `MASTERS_APP_STRATEGY.md` with verified hard deadlines, scholarship windows, and exhaustive required documents checklists across Dutch, Italian, Scandinavian, Irish, and Fellowship MSc programs.
- **Excel Tracker Refresh**: Synchronized `Masters_Tracker.xlsx` across all 5 sheets (Application Tracker, Scholarships, Timeline & Milestones, Portfolio Checklist, Cold Mail Pipeline) with zero em dashes and up-to-date admission and funding details.
- **IELTS Retake & Admin Status**: Formally reflected IELTS Academic booking for test date, confirmed official CGPA percentage conversion certificate (verified GPA) from home university registrar, and updated working time allocations.
- **Research Placements Attribution**: Solidified canonical truth for power conversion research: Dual Active Bridge converter under faculty advisor at home university (weekdays) vs 12-pulse converter hardware under summer research mentor at summer research institute (undergraduate summer internship).

## [2026-09-12] Reach Out: In-App Mail Editing, Profile Links, Dual Mail Client & Test Suite
- **In-App Email & Brief Editor**: Added direct in-card editing for draft emails and strategic fit briefs with live textareas, immediate Supabase saves, and cancel controls.
- **Institution Profile Quick Links**: Added `profile_url` column migration and live links on target cards to lab profiles (with Google Scholar search fallback).
- **Dual Mail Launching Fix**: Solved mailto protocol issues by stripping `target="_blank"`, providing dedicated "Open in Gmail" web compose links (`https://mail.google.com/mail/?view=cm...`) and direct OS mail client triggers.
- **Automated Test Suite**: Added `src/lib/urlUtils.test.js` with 13 unit tests verifying `safeExternalUrl`, `createMailtoUrl`, `createGmailComposeUrl`, and `createAcademicSearchUrl`.
- **Background Script Guard**: Patched `scripts/agent_outreach_insert.js` to prevent TTY blocking and killed orphan tasks.


- **Needs Attention Card Simplification**: Removed raw WSJF score badges from the Needs Attention item cards to maximize title readability and reduce visual noise, switching to single-letter category badges (`T` for Task, `R` for Reminder, `N` for Nudge, `H` for Habit, `C` for Reach Out).
- **Randomized Shimmer Pulse Animation**: Added randomized duration (3.5s to 7.0s) and delay memoization to the Needs Attention red box in `RemindersPanel.jsx` to create an organic, subtle attention pulse without render jumping.
- **System Habit Nudges vs Tasks Isolation**: Separated user-configurable system habit nudges (`nudges` table) from tasks in `useNudgeScheduler.js` and `RemindersPanel.jsx`. Tasks are no longer mistakenly listed in the Nudges collapsible list or "Manage Nudges" settings modal.
- **Service Worker Notification Dispatch**: Background push notification scheduling retains full alerts for both system habit nudges and overdue tasks, while exposing strictly system nudges to UI management dialogs.
- **Unified Needs Attention WSJF Prioritization**: Refactored `RemindersPanel.jsx` to unify overdue candidates across all categories (system nudges, overdue tasks/reminders, incomplete habits, and overdue contacts) into a single WSJF-ranked queue.
- **Cognitive Load & Max-2 Rule**: Strictly capped the visible Needs Attention container to the top 2 highest-priority items with a subtle remaining items indicator (`(+X more in sections below)`), eliminating task initiation paralysis.
- **App Version Bump (v1.1.4)**: Bumped version in `package.json` to trigger PWA service worker refresh for installed applications.
- **Recurrent Task Recycling**: Refactored `useRecurringTasks.js` to recycle completed task rows (`status === 'done'`) back to `active`, increment `completion_count`, append `completion_dates`, and reset `skip_count: 0`.
- **Offline Dexie Store Integration**: Integrated `useRecurringTasks.js` with Dexie IndexedDB via `offlineSelect`, `offlineInsert`, and `offlineUpdate` with full table scope.
- **Safe Client Whitelist**: Expanded `safe_supabase.js` read-mostly allowed update keys for `tasks` to permit `skip_count`, `status`, `completion_count`, `completion_dates`, and `source_template_id`.
- **Triage Crash Prevention**: Replaced `.delete()` calls in `task_triage.js` with safe status archiving (`status = 'done'`) when removing duplicate inbox items.
- **Database Cleanup**: Executed `scripts/cleanup_duplicates.js` to merge existing duplicate IELTS and routine tasks in the database into single canonical rows with merged completion histories.
- **Triage Vitest Suite**: Added `scripts/task_triage.test.js` covering duplicate detection, inbox unique item resolution, skip count incrementation, and duplicate merging.
- **Ingestion Deduplication**: Added pre-insert active task duplicate filtering in `side_quests.js` and `weekly_audit.js`.

## [2026-09-12] Phase 2: Task Triage Ecosystem Offline Migration
- **Dexie v2 Schema Expansion**: Upgraded local IndexedDB schema to version 2, adding `focus_items`, `backburner`, `subtasks`, `recurring_task_templates`, `hardware_opportunities`, and `eulogies`.
- **Sync Manager Orchestration**: Added all 6 triage tables to `syncManager.js` background pull and online queue replaying.
- **Task Matrix & Spatial Canvas**: Migrated `TaskMatrix.jsx` and `MatrixCanvasView.jsx` from direct Supabase network calls to `offlineApi` (offline drag & drop, task creation, quadrant assignment, deletion, and WSJF duration persistence).
- **Focus Board & Backburner**: Migrated `FocusBoard.jsx` to `offlineApi` for active focus slots, subtasks, backburner deferrals, and local drag-and-drop position management with auth state null guards.
- **Recurring Task Generation**: Converted `useRecurringTasks.js` to run against local IndexedDB templates, enabling task generation and recycling while offline.
- **Anchor & Eulogies**: Migrated `AnchorPanel.jsx` eulogy queries and inserts to `offlineApi`.
- **Pre-Flight Workspace Cleanliness**: Moved untracked scratch scripts and payload backups to `private_backups/`.

- **Reach Out Panel**: Added a new "Reach Out" subtab inside the existing Orbit panel (`FitnessBridge.jsx`), complete with status-ordered list view, color-coded solid status badges, follow-up date tracking, and add/edit target modal.
- **Batch JSON Importer**: Built a collapsible batch import tool at the top of the Reach Out panel with JSON validation, importing outreach candidates with `status = 'drafted'`.
- **Database Schema & RLS**: Created `outreach_targets` table with RLS enabled via migration `20260911130000_create_outreach_targets.sql`, updated `docs/DATABASE_SCHEMA.md` and `dev guides/database_sup.md`.
- **Automation & Scripts**: Added `'outreach_targets'` to `ALLOWED_TABLES` in `safe_supabase.js` and built `scripts/agent_outreach_insert.js` for automated ingestion during weekly cold email cron routines.

- **D3 Physics Optimization**: Removed infinite alphaTarget loop in `ConstellationGraph.jsx` to allow the force simulation to naturally settle; added `isActive` prop so physics simulation is completely paused when navigating to other views (eliminating background 60fps CPU churn).
- **Code Splitting & Bundling**: Implemented `React.lazy` and `Suspense` across root routes (`App.jsx`), all 8 dashboard panel views (`Dashboard.jsx`), and day guide subtabs (`DayGuideView.jsx`). Added Vite `manualChunks` splitting large vendor libraries (`vendor-react`, `vendor-supabase`, `vendor-d3`, `vendor-motion`, `vendor-icons`).
- **Brief News Flagging**: Added a "Save to Tasks" bookmark action for news items in `DayBriefView.jsx`, saving them to the Strategic quadrant and marking them as saved in `morning_briefs`.
- **Query & Network Optimization**: Removed 2-second background polling loop in `useMorningSequence.js`. Added missing `user_id` filters and enforced `.limit()` bounds across `DayGuideView.jsx`, `HardwareScoutPanel.jsx`, and `useRecurringTasks.js`.
- **Auth & State Optimization**: Memoized `useAuth` context value and callbacks to prevent cascading re-renders. Disabled redundant `seedUserData` DB checks for existing authenticated users. Reduced `Starfield.jsx` GPU blur compositing nebulae from 5 to 3.
- **Security Hardening**: Created `safeExternalUrl` sanitizer for all outgoing links and ensured 100% `user_id` query scoping across all client mutations.

## [2026-09-10] Self-Correcting Opportunity Scout & Dismiss with Feedback
- **Scout Precision**: Updated `opportunitiesPrompt` in `_shared/personal_prompts.ts` with strict positive/negative whitelist checks on nationality and regional eligibility (specifically verifying Bangladesh is explicitly on targeted region lists).
- **Adaptive Feedback Engine**: Scout edge function now queries the user's latest rejection feedback from `hardware_opportunities` and injects learned negative constraints into the prompt to prevent recurring bad suggestions.
- **Dismiss with Feedback UI**: Created `DismissFeedbackModal.jsx` and integrated it across both `HardwareScoutPanel.jsx` and `DayBriefView.jsx`, enabling one-click dismiss reasons with optional custom notes.
- **Database Schema**: Added `rejection_reason` and `rejected_at` columns to `hardware_opportunities` table via migration `20260910141500_add_rejection_feedback.sql`.

## [2026-09-10] Morning Brief Crash Fix & Daily Cron Setup
- **Bugfix**: Added `reasoning_format: 'hidden'` to all three Groq API calls (`generate-morning-brief`, `scout-opportunities`, `generate-application-subtasks`). Groq now requires this parameter when using `json_object` response mode with Qwen 3.6, otherwise the API returns a 400 error.
- **Cron**: Created `pg_cron` migration (`20260910073000_add_daily_cron_jobs.sql`) to schedule daily automated runs: morning brief at 06:00 IST and opportunity scout at 06:15 IST. Previously, neither function had any automated trigger.

## [2026-09-09] Offline-First Architecture & Timeline Tidying
- **Architecture**: Designed Phase 1 of Offline-First architecture using Dexie.js (IndexedDB). Will cache the 6 critical daily-driver tables (tasks, daily_tasks, goals, milestones, day_plan_blocks, profiles) locally, with a sync queue for offline mutations and last-write-wins conflict resolution.
- **Timeline Management**: Tidied up the timeline context. Archived the REEF Marine Conservation Internship task (doesn't fit P0 Master's strategy) and rolled forward deadlines for overdue P0/P1 tasks (Agri Solar Survey Paper phases and CHAARG PCB documentation) to appropriate dates in September.

- **Duplicate Tasks Bug**: Fixed `useRecurringTasks.js` to correctly identify and prevent the creation of duplicate recurring tasks when an active task from a previous day is still pending.
- **Task Reminders UI**: Updated `RemindersPanel.jsx` to explicitly show tasks tagged with the `reminders` category in a dedicated "Task Reminders" section.
- **Matrix Polaris Filter**: Added a toggle to `MatrixCanvasView.jsx` to quickly hide "Polaris Edit / Building" tasks from the canvas view.

## [2026-09-07] Task Categories & Security Hotfixes
- **Task Category Sorting**: Added a 'Category' dropdown to the Task Details modal with options for 'Polaris Edit / Building', 'Reminders', and 'Normal Task' (which saves as null to keep the DB clean). Backlog tasks are now sorted by these categories.
- **Hide Reminders Toggle**: Added a toggle button in the Matrix Canvas to instantly hide all tasks categorized as 'reminders' from the board.
- **Security Audit Hotfix**: Added explicit .eq('user_id', currentUser) checks across all MatrixCanvasView.jsx Supabase queries to prevent IDOR and data leakage, and sanitized 	ask.title in the AI Auditor prompt to mitigate prompt injection.
- **Task Triage Script Updates**: Updated scripts/task_triage.js to correctly classify polaris tags to 'polaris' and chained .is('parent_task_id', null) to strictly ignore subtasks (preventing them from being converted into top-level feature proposals).
# Changelog
## [2026-09-07]
### Added
- **Opportunity Scout V2**: Added percentage scoring (`profile_match` and `acceptance_chance`) for hardware opportunities.
- **Subtask Generation**: Implemented a new Edge Function to generate specific application steps via Groq API.
- **Matrix Canvas Subtasks**: Parent tasks in the Matrix Canvas now display a toggleable UI to show or hide their subtasks.
- **Task Triage Upgrades**: Triage script now automatically scopes application parent tasks into the prompt with their opportunity match scores to properly place them into quadrants, and inherently skips triaging subtasks.

### Changed
- Made the Polaris logo in the top navigation clickable to trigger a hard refresh (`window.location.reload()`), making it easier to restart the app on mobile devices.
- Created the 'Polaris Dev Pipeline' allowing AI-driven execution of app features directly from the Eisenhower Matrix.
- Added #polaris hashtag detection to triage script to automatically flag dev tasks.
- Added category column to 	asks table.
- Implemented auto-generation of docs/_FEATURE_PROPOSALS.md for AI context sharing.
- Added helper script  g_review_flag.mjs for marking features ready for manual review.

## [2026-09-07]
### Fixed
- **Scout Fallback**: Updated the `scout-opportunities` edge function to append up to 3 previously discovered highly-recommended opportunities to the morning brief if no new opportunities are found by Firecrawl or Groq today.

### Added
- Added skip_count tracking to the 	asks table to monitor neglected tasks.
- Injected current date awareness into the 	ask_triage.js prompt.
- Integrated Service Worker notifications to escalate nudges for overdue tasks.
- Added Pomodoro hook to clear active nudges and reset skip_count when starting a session.

All notable changes to Polaris will be documented in this file.

## [2026-09-01] Sprint: Triage & Morning Brief
### Changed
- **Thermonuclear Security Update**: Fixed 12 tables that were exposed by weak RLS policies (`auth only` or `Allow all for authenticated`). Added missing `user_id` columns to `workout_goals`, `workout_performance`, and `plan_exercises` to ensure cross-tenant data isolation.
- **Hardware Scout Tag System Fixes**: Replaced raw text spans with pill-styled UI badges for tags (`Deadline`, `Effort`, `Fit`) in `HardwareScoutPanel.jsx`. Added optimistic UI updates for dismissing and activating opportunities.
- **Local Triage Pipeline Fix**: Fixed bug where `task_triage.js` failed to parse the local LLM output when exactly one unsorted task was found (handling object vs array responses).

- **Eisenhower Matrix Coordinates Fix**: Added a Supabase migration to create missing canvas_x and canvas_y columns in the 	asks table, resolving the bug where untethered tasks would snap back or disappear when dragged across the spatial canvas.
- **Backlog Obliteration Fix**: Removed the hover-state trash icon from the Brain Dump Backlog list to prevent accidental deletions while attempting to drag. Task deletion is now safely located inside the Task Details pane with a confirmation prompt.
- **Hide Far Scheduled Tasks**: Added a toggle control to the Eisenhower Canvas to hide tasks scheduled more than 7 days in the future, keeping the matrix clean while preserving visibility for upcoming week deliverables.

- **Day Guide View Scrolling Fix**: Resolved layout height and scroll truncation across all four sub-tabs (`Matrix`, `Picks`, `Auditor`, `Brief`). Replaced conflicting `min-h-screen` and `md:h-screen` classes with `h-full` and added `min-h-0` flex constraints on parent wrappers, allowing content to scroll smoothly to the bottom without getting clipped by Dashboard overflow boundaries. Added `pb-32` spacing to ensure buttons and lists clear the viewport.
- **Morning Brief Edge Function**: Migrated Morning Brief generation logic to a Supabase Edge Function (`generate-morning-brief`). RSS fetching and parsing for fixed feeds, manual summary processing for curated feeds, Groq API calling, reasoning suppression, and JSON extraction now run entirely server-side. Removed `VITE_GROQ_API_KEY` from the client `.env` and rewired `useMorningBrief` and `DayBriefView` to invoke the Edge Function directly via `supabase.functions.invoke`.
- **Day Brief Redesign**: Refactored `DayBriefView` to use the `useTodaysTasks` hook as its data source, matching the task scope used elsewhere in the app. Replaced the "...and X more" pattern with full lists, and added a dynamic summary paragraph at the top detailing the count of urgent/strategic tasks and the title of the current highest-priority weekly campaign goal.
- **Goal Scopes Updated**: The 5-year goal scope (`5yr`) was renamed to "Decade" (`decade`) across the UI, components, and database schema.
- **Anchor Panel Layout Shift**: Restored the Anchor Panel's toggle button to its clean `absolute` positioning to eliminate the empty glass bar on the left side of the screen when collapsed. When expanded, the panel now acts as a `w-96` flex container that correctly shifts adjacent content to the right (like the Brain Dump panel and Day Guide header) instead of blocking it.
- **Brain Dump Layout Impeccable Alignment**: Fixed horrendous vertical misalignment down the left axis of the Brain Dump panel by standardizing all internal container paddings to `px-4 py-3`. Unlocked perfect horizontal alignment and rhythm between the header, quick capture input, search bar, and task cards. Also centered the collapse chevron when the panel is closed to eliminate the squished "no padding" bug, and made the tabs (`flex-1`) distribute evenly to fix the awkward empty gap.
- **Form Input Consistency**: Replaced mismatched `rounded-xl` corners on the "DUMP" button and input field with `rounded-lg` to match the search bar and project design guidelines ("somewhat rounded rectangles").
- **Brain Dump Text Wrap**: Refined the "Notes" section wrapping to use `break-words` instead of `break-all`. This ensures that normal words are no longer split aggressively in the middle of characters, while long unbroken URLs still wrap properly.
- **Brain Dump Tabs Overflow**: Replaced the text labels (`BACKLOG`, `COMPLETED`, `DETAILS`) with vector icons (`List`, `CheckCircle2`, `FileText`) and numeric counters. This completely eliminates the horizontal cramming issue and guarantees all tabs and the collapse chevron fit comfortably without scrolling.
- **Matrix Canvas Controls**: Removed the floating controls bar (zoom, completed toggle, AI audit trigger) from the Spatial Matrix canvas to declutter the interface, as these functions are redundant or accessible elsewhere.
- **Matrix Sidebar Layout Shift**: Moved the "Brain Dump" sidebar in the Day Guide's Matrix Canvas view to the left side of the screen. This prevents it from getting cut off by the global Reminders Panel that sits on the right.
- **Brain Dump Nav Styling**: Fixed the Brain Dump sub-navigation tabs to follow the "somewhat rounded rectangles" design system (`rounded-lg`), added `whitespace-nowrap` to prevent awkward text wrapping, and improved padding for better legibility.
- **Day Guide Tab Order**: Reordered the Day Guide sub-tabs to push "DAY BRIEF" to the 4th position as it's considered non-essential for now. The default view upon opening Day Guide is now the "CONSTELLATION MATRIX" (Spatial).

### Added
- **Pomodoro Pop-Out Timer**: Implemented a Picture-in-Picture (PiP) mode for the Pomodoro Timer using the experimental Document PiP API. Clicking the pop-out icon opens a dedicated, floating window for the timer that persists on top of other applications, keeping it fully visible without needing multiple tabs open.

- **Morning Brief Read More Links**: Added "Read more ->" links to each Morning Brief item card across `SparkPopup` and `DayBriefView`, opening the original article source in a new tab with security attributes (`target="_blank" rel="noopener noreferrer"`).
- **Morning Brief UI**: Wired up the `useMorningSequence` hook to the UI. Created `SparkPopup` to display the day's positive climate signals. It automatically pops up during the "spark" stage on initialization and includes a dismiss button that marks the brief as seen, navigating straight to the Day Brief view. The day's climate signals are also rendered statically at the top of the Day Brief view so they can be revisited at any time.
- **Morning Brief Generation**: Implemented the `useMorningBrief` hook that triggers on app load. It asks Groq (bypassing the manual opt-in rule as an intentional exception) to generate 3 recent, positive climate-tech/renewable-energy developments based on the user's active `brief_sources` and saves them to `morning_briefs`.
- **Task Details Sub-Nav**: Added a "DETAILS" sub-tab to the Brain Dump side panel in the Day Guide's spatial matrix (`MatrixCanvasView`). Clicking any task pill (in the matrix, backlog, or completed list) now loads the full task details (title, notes, estimate, status) in the side panel without truncation.
- **Surprise Me Task Randomizer**: Built `SurpriseTaskModal.jsx` and added the dice-roll icon to `RemindersPanel` and `FocusBoard` to randomly pick incomplete daily tasks.
- **Unified Tasks Hook**: Created `useTodaysTasks.js` to combine `daily_tasks` and `goals` (where `scope='daily'`) into a unified array.
- **Play View**: Added a mini-games hub under the Orbit tab for zero-tracking, relaxing web games.
- **Hover Lift Animations**: Standardized `glass-hover hover:-translate-y-1 transition-transform` on all clickable card components (Goals, Curriculum, Media, Play, Timeline, Reminders).

### Changed
- **Nudge Formatting**: Refactored overdue nudges to display relative time (e.g., `Due X min ago`, `Due Xh ago`, `Due Xd ago`, capping at `Overdue` past 7 days).
- **Reminders Panel Layout**: Reordered sections to prioritize "Today's Tasks" at the top, followed by "Nudges", and then "Reach Out".

### Fixed
- **Eisenhower Matrix Auto-Tether Restored**: Restored the auto-tethering logic so untethered tasks cleanly snap back into matrix lists when dropped.
- **Task Details Panel UX Improvements**: 
  - Restructured the grid layout to place Quadrant, Estimate, and Status on a single compact line to prevent horizontal overflow in the side panel.
  - Shortened Quadrant dropdown options to 2-letter indicators (Q1, Q2, Q3, Q4) for faster selection.
  - Fixed the Date Picker visual bug (rogue comma appearing) by swapping to the standard system sans-serif font which correctly handles the native date formatter's spacing.


- **Pomodoro Pop-Out Timer Fix**: Completely removed the experimental Document Picture-in-Picture (PiP) API in favor of a standard `window.open` popup. The Document PiP API was found to consume the browser's single global PiP slot, which forcefully kicked out other video PiP sessions (like study lectures) on other tabs. The timer now opens in a safe, isolated window that won't interfere with media playback elsewhere.

- **Pomodoro Pop-Out Timer Fix**: Added robust fallback to traditional `window.open` popup if the experimental Document PiP API fails or is unavailable on localhost. Added a "Bring Back" button and fixed window focus management to prevent the button from becoming unresponsive if the popup is closed forcefully.

- **Mobile Styling**: Fixed tab pill wrapping in `BottomNav.jsx` and padded the `ConstellationGraph` container to prevent nodes from clipping on small screens.
- **Service Worker Message Parsing**: Updated `sw-notifications.js` to correctly handle `Array.isArray(event.data)` vs `{ type: 'UPDATE_NUDGES', nudges: [...] }` to fix the Nudge notification bug.

- **Auth Bug Fix**: Fixed a bug where the Google Calendar provider token was not persisted in localStorage across page reloads, causing the app to erroneously request re-authentication every time.


## [2026-06-09] Database Schema Audit & Fixes
- **Bug Fix (Goals Panel):** Identified and resolved a constraint issue where the `goals` table's `goals_scope_check` blocked `daily` and `side_quest` goal scopes.
- **Bug Fix (Goals Panel):** Added missing `description` and `deadline` columns to the `goals` table to ensure the GoalsPanel functions without silently dropping data.
- **Bug Fix (Fitness Bridge):** Added rigorous `user_id` filtering to the `workout_logs`, `meal_logs`, and `weight_logs` queries in `FitnessBridge.jsx` to prevent data leaking across users if Row Level Security (RLS) is disabled or misconfigured.
- **Bug Fix (Pomodoro Data):** Corrected a silent failure in `CurriculumView.jsx` where it attempted to read a non-existent `duration` column from `pomodoro_logs` instead of the correct `duration_minutes` column.

## [2026-05-24] Curriculum UI/UX Visual Overhaul
- **Aesthetic Update:** Implemented a single-row horizontal scrolling bookshelf, replacing the older grid layout, giving a highly premium "library" feel.
- **Interactive Books:** Upgraded `BookSpine.jsx` to feature 3D interactions. Books now lift outward `translateY(-16px) scale(1.06)` on hover, and execute a fully animated `rotateY` 3D "page flip" when opening.
- **Layout Alignment:** Matched the padding across the `CurriculumView` to mirror the `Timeline` panel (`max-w-2xl mx-auto`), dropping edge-to-edge layouts for a more contained, readable experience.
- **Resources Restructure:** Moved Curriculum Resources from a rigid side-column into an elegant, collapsible dropdown menu nested directly beneath the syllabus.
- **Scrollbar Suppression:** Injected `.scrollbar-hide` CSS utilities into `global.css` to permanently hide ugly browser scrollbars while retaining full horizontal scroll capabilities.

## [2026-05-23] Curriculum Architecture Complete Rewrite (v2)
- **Database Schema Overhaul:** Scrapped the flat curriculum design in favor of a 5-table relational structure: `curriculum_categories`, `curricula`, `curriculum_topics`, `curriculum_resources`, and `media_log`.
- **Database Seeding (`seed_complete.sql`):** Created a monolithic SQL transaction that purges old legacy curriculum data and cleanly seeds 4 master categories, 16 comprehensive subjects (Career, Academic, Self, Media & Lit), and 15 media log watchlist items.
- **Media Log / Watchlist:** Implemented a dedicated tracking system for Books, Movies, and Shows, allowing the user to mark items as "In Progress" or "Want to Read", add 5-star ratings, and tag them by genre.

## [2026-05-08] Leveling & XP Engine Integration
# Changelog

All notable changes to Polaris will be documented in this file.

## [2026-09-06] Scout Opportunities Upgrade
- **Scout Precision Upgrade**: Modified the `scout-opportunities` edge function to request full `markdown` content from the Firecrawl search API instead of just relying on the short HTML meta descriptions. The LLM is now fed up to 2000 characters of the actual opportunity page, allowing it to correctly verify strict eligibility requirements (like international citizenship or no-fee applications) rather than guessing from a 160-character snippet.
- **Aggregator Rejection**: Updated the scout LLM prompt to explicitly reject generic aggregator links, newsletters, and "Top 10" lists (like Substack) to ensure only direct, actionable applications make it to the dashboard.
- **Overdue Task Triage (Stages 1 & 2)**: Added `skip_count` column to the `tasks` table and injected current system date into the `task_triage.js` LLM prompt to enable date-aware deadline evaluation.

## [2026-09-01] Sprint: Triage & Morning Brief
### Changed
- **Thermonuclear Security Update**: Fixed 12 tables that were exposed by weak RLS policies (`auth only` or `Allow all for authenticated`). Added missing `user_id` columns to `workout_goals`, `workout_performance`, and `plan_exercises` to ensure cross-tenant data isolation.
- **Hardware Scout Tag System Fixes**: Replaced raw text spans with pill-styled UI badges for tags (`Deadline`, `Effort`, `Fit`) in `HardwareScoutPanel.jsx`. Added optimistic UI updates for dismissing and activating opportunities.
- **Local Triage Pipeline Fix**: Fixed bug where `task_triage.js` failed to parse the local LLM output when exactly one unsorted task was found (handling object vs array responses).

- **Eisenhower Matrix Coordinates Fix**: Added a Supabase migration to create missing canvas_x and canvas_y columns in the 	asks table, resolving the bug where untethered tasks would snap back or disappear when dragged across the spatial canvas.
- **Backlog Obliteration Fix**: Removed the hover-state trash icon from the Brain Dump Backlog list to prevent accidental deletions while attempting to drag. Task deletion is now safely located inside the Task Details pane with a confirmation prompt.
- **Hide Far Scheduled Tasks**: Added a toggle control to the Eisenhower Canvas to hide tasks scheduled more than 7 days in the future, keeping the matrix clean while preserving visibility for upcoming week deliverables.

- **Day Guide View Scrolling Fix**: Resolved layout height and scroll truncation across all four sub-tabs (`Matrix`, `Picks`, `Auditor`, `Brief`). Replaced conflicting `min-h-screen` and `md:h-screen` classes with `h-full` and added `min-h-0` flex constraints on parent wrappers, allowing content to scroll smoothly to the bottom without getting clipped by Dashboard overflow boundaries. Added `pb-32` spacing to ensure buttons and lists clear the viewport.
- **Morning Brief Edge Function**: Migrated Morning Brief generation logic to a Supabase Edge Function (`generate-morning-brief`). RSS fetching and parsing for fixed feeds, manual summary processing for curated feeds, Groq API calling, reasoning suppression, and JSON extraction now run entirely server-side. Removed `VITE_GROQ_API_KEY` from the client `.env` and rewired `useMorningBrief` and `DayBriefView` to invoke the Edge Function directly via `supabase.functions.invoke`.
- **Day Brief Redesign**: Refactored `DayBriefView` to use the `useTodaysTasks` hook as its data source, matching the task scope used elsewhere in the app. Replaced the "...and X more" pattern with full lists, and added a dynamic summary paragraph at the top detailing the count of urgent/strategic tasks and the title of the current highest-priority weekly campaign goal.
- **Goal Scopes Updated**: The 5-year goal scope (`5yr`) was renamed to "Decade" (`decade`) across the UI, components, and database schema.
- **Anchor Panel Layout Shift**: Restored the Anchor Panel's toggle button to its clean `absolute` positioning to eliminate the empty glass bar on the left side of the screen when collapsed. When expanded, the panel now acts as a `w-96` flex container that correctly shifts adjacent content to the right (like the Brain Dump panel and Day Guide header) instead of blocking it.
- **Brain Dump Layout Impeccable Alignment**: Fixed horrendous vertical misalignment down the left axis of the Brain Dump panel by standardizing all internal container paddings to `px-4 py-3`. Unlocked perfect horizontal alignment and rhythm between the header, quick capture input, search bar, and task cards. Also centered the collapse chevron when the panel is closed to eliminate the squished "no padding" bug, and made the tabs (`flex-1`) distribute evenly to fix the awkward empty gap.
- **Form Input Consistency**: Replaced mismatched `rounded-xl` corners on the "DUMP" button and input field with `rounded-lg` to match the search bar and project design guidelines ("somewhat rounded rectangles").
- **Brain Dump Text Wrap**: Refined the "Notes" section wrapping to use `break-words` instead of `break-all`. This ensures that normal words are no longer split aggressively in the middle of characters, while long unbroken URLs still wrap properly.
- **Brain Dump Tabs Overflow**: Replaced the text labels (`BACKLOG`, `COMPLETED`, `DETAILS`) with vector icons (`List`, `CheckCircle2`, `FileText`) and numeric counters. This completely eliminates the horizontal cramming issue and guarantees all tabs and the collapse chevron fit comfortably without scrolling.
- **Matrix Canvas Controls**: Removed the floating controls bar (zoom, completed toggle, AI audit trigger) from the Spatial Matrix canvas to declutter the interface, as these functions are redundant or accessible elsewhere.
- **Matrix Sidebar Layout Shift**: Moved the "Brain Dump" sidebar in the Day Guide's Matrix Canvas view to the left side of the screen. This prevents it from getting cut off by the global Reminders Panel that sits on the right.
- **Brain Dump Nav Styling**: Fixed the Brain Dump sub-navigation tabs to follow the "somewhat rounded rectangles" design system (`rounded-lg`), added `whitespace-nowrap` to prevent awkward text wrapping, and improved padding for better legibility.
- **Day Guide Tab Order**: Reordered the Day Guide sub-tabs to push "DAY BRIEF" to the 4th position as it's considered non-essential for now. The default view upon opening Day Guide is now the "CONSTELLATION MATRIX" (Spatial).

### Added
- **Pomodoro Pop-Out Timer**: Implemented a Picture-in-Picture (PiP) mode for the Pomodoro Timer using the experimental Document PiP API. Clicking the pop-out icon opens a dedicated, floating window for the timer that persists on top of other applications, keeping it fully visible without needing multiple tabs open.

- **Morning Brief Read More Links**: Added "Read more ->" links to each Morning Brief item card across `SparkPopup` and `DayBriefView`, opening the original article source in a new tab with security attributes (`target="_blank" rel="noopener noreferrer"`).
- **Morning Brief UI**: Wired up the `useMorningSequence` hook to the UI. Created `SparkPopup` to display the day's positive climate signals. It automatically pops up during the "spark" stage on initialization and includes a dismiss button that marks the brief as seen, navigating straight to the Day Brief view. The day's climate signals are also rendered statically at the top of the Day Brief view so they can be revisited at any time.
- **Morning Brief Generation**: Implemented the `useMorningBrief` hook that triggers on app load. It asks Groq (bypassing the manual opt-in rule as an intentional exception) to generate 3 recent, positive climate-tech/renewable-energy developments based on the user's active `brief_sources` and saves them to `morning_briefs`.
- **Task Details Sub-Nav**: Added a "DETAILS" sub-tab to the Brain Dump side panel in the Day Guide's spatial matrix (`MatrixCanvasView`). Clicking any task pill (in the matrix, backlog, or completed list) now loads the full task details (title, notes, estimate, status) in the side panel without truncation.
- **Surprise Me Task Randomizer**: Built `SurpriseTaskModal.jsx` and added the dice-roll icon to `RemindersPanel` and `FocusBoard` to randomly pick incomplete daily tasks.
- **Unified Tasks Hook**: Created `useTodaysTasks.js` to combine `daily_tasks` and `goals` (where `scope='daily'`) into a unified array.
- **Play View**: Added a mini-games hub under the Orbit tab for zero-tracking, relaxing web games.
- **Hover Lift Animations**: Standardized `glass-hover hover:-translate-y-1 transition-transform` on all clickable card components (Goals, Curriculum, Media, Play, Timeline, Reminders).

### Changed
- **Nudge Formatting**: Refactored overdue nudges to display relative time (e.g., `Due X min ago`, `Due Xh ago`, `Due Xd ago`, capping at `Overdue` past 7 days).
- **Reminders Panel Layout**: Reordered sections to prioritize "Today's Tasks" at the top, followed by "Nudges", and then "Reach Out".

### Fixed
- **Eisenhower Matrix Auto-Tether Restored**: Restored the auto-tethering logic so untethered tasks cleanly snap back into matrix lists when dropped.
- **Task Details Panel UX Improvements**: 
  - Restructured the grid layout to place Quadrant, Estimate, and Status on a single compact line to prevent horizontal overflow in the side panel.
  - Shortened Quadrant dropdown options to 2-letter indicators (Q1, Q2, Q3, Q4) for faster selection.
  - Fixed the Date Picker visual bug (rogue comma appearing) by swapping to the standard system sans-serif font which correctly handles the native date formatter's spacing.


- **Pomodoro Pop-Out Timer Fix**: Completely removed the experimental Document Picture-in-Picture (PiP) API in favor of a standard `window.open` popup. The Document PiP API was found to consume the browser's single global PiP slot, which forcefully kicked out other video PiP sessions (like study lectures) on other tabs. The timer now opens in a safe, isolated window that won't interfere with media playback elsewhere.

- **Pomodoro Pop-Out Timer Fix**: Added robust fallback to traditional `window.open` popup if the experimental Document PiP API fails or is unavailable on localhost. Added a "Bring Back" button and fixed window focus management to prevent the button from becoming unresponsive if the popup is closed forcefully.

- **Mobile Styling**: Fixed tab pill wrapping in `BottomNav.jsx` and padded the `ConstellationGraph` container to prevent nodes from clipping on small screens.
- **Service Worker Message Parsing**: Updated `sw-notifications.js` to correctly handle `Array.isArray(event.data)` vs `{ type: 'UPDATE_NUDGES', nudges: [...] }` to fix the Nudge notification bug.

## [2026-06-09] Database Schema Audit & Fixes
- **Bug Fix (Goals Panel):** Identified and resolved a constraint issue where the `goals` table's `goals_scope_check` blocked `daily` and `side_quest` goal scopes.
- **Bug Fix (Goals Panel):** Added missing `description` and `deadline` columns to the `goals` table to ensure the GoalsPanel functions without silently dropping data.
- **Bug Fix (Fitness Bridge):** Added rigorous `user_id` filtering to the `workout_logs`, `meal_logs`, and `weight_logs` queries in `FitnessBridge.jsx` to prevent data leaking across users if Row Level Security (RLS) is disabled or misconfigured.
- **Bug Fix (Pomodoro Data):** Corrected a silent failure in `CurriculumView.jsx` where it attempted to read a non-existent `duration` column from `pomodoro_logs` instead of the correct `duration_minutes` column.

## [2026-05-24] Curriculum UI/UX Visual Overhaul
- **Aesthetic Update:** Implemented a single-row horizontal scrolling bookshelf, replacing the older grid layout, giving a highly premium "library" feel.
- **Interactive Books:** Upgraded `BookSpine.jsx` to feature 3D interactions. Books now lift outward `translateY(-16px) scale(1.06)` on hover, and execute a fully animated `rotateY` 3D "page flip" when opening.
- **Layout Alignment:** Matched the padding across the `CurriculumView` to mirror the `Timeline` panel (`max-w-2xl mx-auto`), dropping edge-to-edge layouts for a more contained, readable experience.
- **Resources Restructure:** Moved Curriculum Resources from a rigid side-column into an elegant, collapsible dropdown menu nested directly beneath the syllabus.
- **Scrollbar Suppression:** Injected `.scrollbar-hide` CSS utilities into `global.css` to permanently hide ugly browser scrollbars while retaining full horizontal scroll capabilities.

## [2026-05-23] Curriculum Architecture Complete Rewrite (v2)
- **Database Schema Overhaul:** Scrapped the flat curriculum design in favor of a 5-table relational structure: `curriculum_categories`, `curricula`, `curriculum_topics`, `curriculum_resources`, and `media_log`.
- **Database Seeding (`seed_complete.sql`):** Created a monolithic SQL transaction that purges old legacy curriculum data and cleanly seeds 4 master categories, 16 comprehensive subjects (Career, Academic, Self, Media & Lit), and 15 media log watchlist items.
- **Media Log / Watchlist:** Implemented a dedicated tracking system for Books, Movies, and Shows, allowing the user to mark items as "In Progress" or "Want to Read", add 5-star ratings, and tag them by genre.

## [2026-05-08] Leveling & XP Engine Integration
- **Centralized Logic:** Deployed `src/data/xpRewards.js` as the single source of truth for all XP values across the entire application (Pomodoros, Curriculum topics, Goals, I/O Balance).
- **Punishment Removal:** Stripped out the negative (-300 XP) punitive buttons, favoring a purely positive-reinforcement structure based on the user's ADHD-friendly requirements.
- **Global Font Swap:** Set `DM Serif Display` as the global header font to achieve the desired "Dark Academia" aesthetic.

---
*(End of current logs)*
- 2026-09-02: Tweaked DayBriefView to show past opportunities if scouts find none, added System Alerts card to StatsModal and indicator dot to HUD for monitoring background tasks, and improved mobile canvas touch experience in MatrixCanvasView by disabling hover actions.
- 2026-09-02 (Hotfix): Fixed MatrixCanvasView database update crashes caused by unmigrated canvas_x/canvas_y columns, which broke the 'Return to Brain Dump', 'Untether', and 'Retether' task actions.

## [2026-09-04] Scout Opportunities Update
- **Scout Config Updated**: Updated `scout-opportunities` edge function query and LLM prompt to actively look for fully-funded global travel, international internships, and field research expeditions. 
- **Groq Rate Limit Fix**: Fixed an issue where the Scout would fail silently due to requesting 1024 max_tokens (Groq free tier limit is 1000). Reduced `max_tokens` to 800.- **Bug Fix (HUD):** Added missing \user_id\ filters to the \morning_briefs\ and \	asks\ queries in \HUD.jsx\ to fix schema drift warnings and prevent potential data leaks.









### [Unreleased]
- Fixed missing IELTS writing/speaking default topics by updating `SEED_CURRICULA`.
- Fixed auto-seeding bug in `PracticeScoreTracker.jsx` by inserting missing default mock tests individually rather than relying on an empty length check.
- Resolved IDOR vulnerability by adding `user_id` filters to all `offlineSelect` calls in `CurriculumShelf.jsx`.

## [1.2.35] - 2026-09-28
### Added
- Rewrote the Edge Function scout-opportunities to prioritize grants/jobs over academic programs and heavily filter for impact hardware.
- Upgraded the Matrix hide far scheduled button into a dynamic 3-way toggle (7 Days / 14 Days / Show All). This gives finer control over the Overlook Mechanic horizon to reduce backlog visual clutter.

## [1.2.36] - 
### Added
- Created database migration (20260928204500_optimize_disk_io_indexes.sql) to add missing user_id and composite indexes to all tables, fixing severe Disk IO sequential scans.
- Created database migration (20260928204600_create_sync_rpc.sql) for a server-side data aggregation RPC.

### Changed
- Refactored \src/lib/syncManager.js\ to batch 36 table sync queries into chunks of 10 via the new \get_user_data\ RPC, preventing client-side HTTP blast and DB connection pool exhaustion on load.



## [1.2.36] - 2026-09-28
### Added
- Created database migration (20260928204500_optimize_disk_io_indexes.sql) to add missing user_id and composite indexes to all tables, fixing severe Disk IO sequential scans.
- Created database migration (20260928204600_create_sync_rpc.sql) for a server-side data aggregation RPC.

### Changed
- Refactored \src/lib/syncManager.js\ to batch 36 table sync queries into chunks of 10 via the new \get_user_data\ RPC, preventing client-side HTTP blast and DB connection pool exhaustion on load.




## [1.2.36] - 2026-09-29
### Added
- Created database migration (20260928204500_optimize_disk_io_indexes.sql) to add missing user_id and composite indexes to all tables, fixing severe Disk IO sequential scans.
- Created database migration (20260928204600_create_sync_rpc.sql) for a server-side data aggregation RPC.
- Upgraded the Matrix Overlook Mechanic toggle into a 4-way cycle (1 Day / 7 Days / 14 Days / Show All) to support daily task views.

### Changed
- Refactored src/lib/syncManager.js to batch 36 table sync queries into chunks of 10 via the new get_user_data RPC, preventing client-side HTTP blast and DB connection pool exhaustion on load.
- Updated DayBriefView.jsx to show Today's Agenda rather than Do First/Strategic splits.
- Cleaned up obsolete ML curricula from the database.


