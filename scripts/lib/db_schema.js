/**
 * Canonical Schema Registry, .user_id_lock Enforcement, and Validation Helpers
 *
 * Synced with docs/DATABASE_SCHEMA.md.
 * Enforces fail-closed user_id resolution, strict column/table allowlists,
 * and zero em/en dash text safety across Antigravity DB CLI tools.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

export const SCHEMA_TABLES = Object.freeze({
  meal_logs: [
    'id', 'logged_at', 'log_date', 'food_id', 'food_name', 'protein', 'carbs',
    'fat', 'kcal', 'meal_tag', 'fiber', 'iron', 'calcium', 'vitamin_c',
    'vitamin_d', 'vitamin_b12', 'cost', 'ai_grade', 'health_tags', 'user_id'
  ],
  workout_logs: [
    'id', 'logged_at', 'log_date', 'day_type', 'done', 'plan_exercise_id', 'user_id'
  ],
  weight_logs: [
    'id', 'logged_at', 'log_date', 'weight_kg', 'user_id'
  ],
  profiles: [
    'id', 'clarity_anchor', 'current_chapter', 'xp', 'level', 'created_at'
  ],
  nodes: [
    'id', 'user_id', 'parent_id', 'type', 'title', 'description',
    'x_pos', 'y_pos', 'status', 'created_at'
  ],
  goals: [
    'id', 'user_id', 'node_id', 'scope', 'title', 'target', 'current', 'unit',
    'xp_reward', 'completed', 'created_at', 'parent_goal_id', 'reminder_time',
    'google_event_id', 'description', 'deadline'
  ],
  focus_items: [
    'id', 'user_id', 'title', 'category', 'why_now', 'status', 'created_at', 'position'
  ],
  backburner: [
    'id', 'user_id', 'title', 'why_deferred', 'context_snapshot', 'revisit_after', 'created_at'
  ],
  milestones: [
    'id', 'user_id', 'title', 'deadline', 'status', 'note', 'xp_reward', 'created_at'
  ],
  highlights: [
    'id', 'user_id', 'date', 'text', 'photo_url', 'created_at'
  ],
  habits: [
    'id', 'user_id', 'title', 'frequency', 'xp_reward', 'created_at'
  ],
  habit_logs: [
    'id', 'user_id', 'habit_id', 'date', 'completed'
  ],
  eulogies: [
    'id', 'user_id', 'content', 'version_label', 'written_date', 'created_at'
  ],
  pomodoro_logs: [
    'id', 'user_id', 'date', 'duration_minutes', 'node_id', 'label', 'plan_id', 'created_at'
  ],
  subtasks: [
    'id', 'user_id', 'parent_id', 'parent_type', 'title', 'completed', 'position', 'created_at'
  ],
  mood_logs: [
    'id', 'logged_at', 'log_date', 'mood', 'energy', 'anxiety', 'menstruating',
    'mood_score', 'energy_score', 'stress_score', 'user_id'
  ],
  supplements: [
    'id', 'name', 'dose', 'timing', 'active', 'sort_order', 'protein', 'carbs',
    'fat', 'kcal', 'fiber', 'iron', 'calcium', 'vitamin_c', 'user_id', 'cost'
  ],
  supplement_logs: [
    'id', 'logged_at', 'log_date', 'supplement_id', 'taken', 'user_id', 'cost'
  ],
  workout_goals: [
    'id', 'user_id', 'day_type', 'exercise_name', 'target_sets', 'target_reps',
    'personal_best', 'updated_at'
  ],
  workout_performance: [
    'id', 'user_id', 'logged_at', 'log_date', 'day_type', 'exercise_name',
    'sets_done', 'reps_done', 'notes'
  ],
  io_logs: [
    'id', 'user_id', 'type', 'category', 'minutes', 'date', 'plan_id', 'created_at'
  ],
  curriculum_chapters: [
    'id', 'user_id', 'title', 'description', 'node_title', 'position', 'created_at'
  ],
  curriculum_topics: [
    'id', 'user_id', 'chapter_id', 'title', 'description', 'status', 'position',
    'created_at', 'curriculum_id', 'estimated_hours', 'is_recommended_next',
    'date_started', 'date_completed', 'notes'
  ],
  ritual_items: [
    'id', 'user_id', 'title', 'time_of_day', 'position', 'created_at'
  ],
  ritual_logs: [
    'id', 'user_id', 'item_id', 'date', 'completed_at'
  ],
  daily_tasks: [
    'id', 'user_id', 'title', 'completed', 'date', 'created_at'
  ],
  curriculum_categories: [
    'id', 'user_id', 'title', 'accent_color', 'position', 'created_at'
  ],
  curricula: [
    'id', 'user_id', 'category_id', 'title', 'description', 'cover_url',
    'banner_url', 'estimated_hours', 'position', 'created_at'
  ],
  curriculum_resources: [
    'id', 'user_id', 'curriculum_id', 'title', 'author', 'resource_type',
    'url', 'recommended_by', 'notes', 'created_at'
  ],
  media_log: [
    'id', 'user_id', 'title', 'author_or_creator', 'media_type', 'status',
    'date_started', 'date_finished', 'recommended_by', 'rating',
    'one_line_takeaway', 'full_review', 'tags', 'cover_url', 'created_at'
  ],
  custom_foods: [
    'id', 'name', 'portion', 'protein', 'carbs', 'fat', 'kcal', 'cost',
    'is_homemade', 'sort_order', 'active', 'created_at', 'ai_grade',
    'health_tags', 'user_id', 'fiber', 'iron', 'calcium', 'vitamin_c',
    'vitamin_d', 'vitamin_b12'
  ],
  workout_plans: [
    'id', 'name', 'description', 'days', 'sort_order', 'active', 'created_at', 'user_id'
  ],
  plan_exercises: [
    'id', 'user_id', 'plan_id', 'name', 'sets', 'target', 'badge', 'sort_order', 'created_at'
  ],
  weekly_reports: [
    'id', 'week_start', 'week_end', 'report_json', 'generated_at', 'user_id'
  ],
  custom_recipes: [
    'id', 'name', 'ingredients', 'instructions', 'protein', 'carbs', 'fat',
    'kcal', 'cost', 'active', 'created_at', 'user_id'
  ],
  sleep_logs: [
    'id', 'log_date', 'hours', 'created_at', 'user_id'
  ],
  water_logs: [
    'id', 'log_date', 'amount_ml', 'created_at', 'user_id'
  ],
  user_settings: [
    'id', 'health_profile', 'birth_year', 'gender', 'weight', 'height',
    'activity_level', 'sync_cycle', 'goals', 'conditions', 'restrictions',
    'allergens', 'dislikes', 'likes', 'ai_report', 'ai_report_days', 'name',
    'user_id', 'feature_flags', 'updated_at'
  ],
  hardware_opportunities: [
    'id', 'user_id', 'title', 'url', 'deadline', 'effort', 'project_fit',
    'what_offered', 'application_draft', 'status', 'task_id', 'profile_match',
    'acceptance_chance', 'rejection_reason', 'rejected_at', 'is_previous', 'created_at'
  ],
  day_plan_blocks: [
    'id', 'user_id', 'log_date', 'start_time', 'duration_minutes', 'title',
    'type', 'source_type', 'source_id', 'done', 'created_at'
  ],
  tasks: [
    'id', 'user_id', 'title', 'category', 'notes', 'quadrant', 'canvas_x',
    'canvas_y', 'deadline', 'deadline_source', 'estimated_minutes',
    'time_estimate_minutes', 'mental_load', 'estimate_source', 'status',
    'position', 'box_unit', 'target_count', 'source_template_id', 'skip_count',
    'completion_count', 'completion_dates', 'parent_task_id', 'milestone_id',
    'created_at'
  ],
  wins: [
    'id', 'user_id', 'text', 'size', 'node_id', 'log_date', 'created_at'
  ],
  contacts: [
    'id', 'user_id', 'name', 'tier', 'frequency_days', 'category',
    'contact_number', 'social_handle', 'notes', 'active', 'last_contacted_at',
    'created_at'
  ],
  nudges: [
    'id', 'user_id', 'title', 'interval_minutes', 'active', 'created_at'
  ],
  focus_sessions: [
    'id', 'user_id', 'duration_minutes', 'mode', 'io_type', 'comment',
    'node_title', 'goal_id', 'created_at'
  ],
  calendar_events: [
    'id', 'user_id', 'gcal_event_id', 'summary', 'description', 'start_time',
    'end_time', 'is_all_day', 'color_id', 'location', 'source', 'status',
    'raw_payload', 'created_at', 'updated_at'
  ],
  calendar_backups: [
    'id', 'user_id', 'snapshot_name', 'event_count', 'raw_ics_content', 'created_at'
  ],
  mini_games: [
    'id', 'user_id', 'title', 'url', 'type', 'icon', 'category',
    'sort_order', 'active', 'created_at'
  ],
  recurring_task_templates: [
    'id', 'user_id', 'title', 'notes', 'quadrant', 'estimated_minutes',
    'frequency', 'is_habit', 'last_generated_date', 'is_active', 'end_date',
    'created_at'
  ],
  morning_briefs: [
    'id', 'user_id', 'date', 'items', 'seen', 'created_at'
  ],
  outreach_targets: [
    'id', 'user_id', 'name', 'institution', 'email', 'status', 'fit_brief',
    'draft_text', 'source_papers', 'sent_date', 'follow_up_due', 'profile_url',
    'created_at'
  ],
  task_estimate_calibration: [
    'id', 'user_id', 'task_id', 'estimated_minutes', 'actual_minutes', 'created_at'
  ],
  practice_scores: [
    'id', 'user_id', 'curriculum_id', 'title', 'category', 'score', 'total',
    'band', 'url', 'date', 'created_at'
  ],
  daily_plan: [
    'id', 'user_id', 'plan_date', 'slot', 'task_id', 'unit', 'target_boxes',
    'done_boxes', 'manual_boxes', 'source', 'locked', 'status', 'energy_tier',
    'swapped_from', 'xp_awarded', 'auto_completed', 'target_overridden',
    'created_at', 'updated_at'
  ],
  daily_plan_streams: [
    'id', 'user_id', 'plan_id', 'label', 'unit', 'target_boxes',
    'done_boxes', 'position', 'created_at'
  ],
  day_state: [
    'id', 'user_id', 'day', 'energy_tier', 'unwell', 'created_at', 'updated_at'
  ],
  exam_dates: [
    'id', 'user_id', 'name', 'exam_date', 'confirmed', 'created_at'
  ],
  daily_plan_items: [
    'id', 'user_id', 'plan_id', 'task_id', 'position', 'completed_by_slot', 'created_at'
  ],
  brief_sources: [
    'id', 'user_id', 'name', 'url', 'active', 'created_at'
  ],
  scout_category_tracker: [
    'id', 'user_id', 'category', 'fetch_count', 'window_start_date',
    'last_fetched_at', 'created_at', 'updated_at'
  ],
  workload_snapshots: [
    'id', 'user_id', 'snapshot_date', 'day_mode', 'burst_streak',
    'available_focus_minutes', 'scheduled_load_minutes', 'pressure_ratio',
    'rubric_scores', 'active_flags', 'days_14', 'pillar_balance',
    'calendar_summary', 'created_at', 'updated_at'
  ],
  push_subscriptions: [
    'id', 'user_id', 'endpoint', 'p256dh', 'auth', 'created_at'
  ]
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ALL_DOWNLOADABLE_TABLES = Object.freeze(Object.keys(SCHEMA_TABLES));

export function resolveLockedUserId(projectRoot = PROJECT_ROOT) {
  const lockPath = path.join(projectRoot, '.user_id_lock');
  if (!fs.existsSync(lockPath)) {
    throw new Error('Missing .user_id_lock file. Refusing to resolve user_id without a lock (fail closed).');
  }
  const lockId = fs.readFileSync(lockPath, 'utf8').trim();
  if (!lockId) {
    throw new Error('Empty .user_id_lock file. Refusing to proceed without a valid locked user_id (fail closed).');
  }
  if (!UUID_REGEX.test(lockId)) {
    throw new Error('Invalid .user_id_lock UUID format. Refusing to proceed (fail closed).');
  }
  return lockId;
}

export function resolveEffectiveUserId(supabaseClient = null, projectRoot = PROJECT_ROOT) {
  const clientUid = typeof supabaseClient?._uid === 'string' ? supabaseClient._uid.trim() : '';
  if (clientUid) {
    return clientUid;
  }
  return resolveLockedUserId(projectRoot);
}

export function validateTableName(table) {
  if (!table || typeof table !== 'string' || !Object.prototype.hasOwnProperty.call(SCHEMA_TABLES, table)) {
    throw new Error(`SCHEMA EXCEPTION: Table '${table}' is not in docs/DATABASE_SCHEMA.md allowlist.`);
  }
  return table;
}

export function tableHasColumn(table, columnName) {
  validateTableName(table);
  return SCHEMA_TABLES[table].includes(columnName);
}

export function validateTableFields(table, record, allowedDirectives = []) {
  validateTableName(table);
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`SCHEMA EXCEPTION: Record for '${table}' must be a plain object.`);
  }
  const validColumns = new Set(SCHEMA_TABLES[table]);
  const directiveSet = new Set(allowedDirectives);
  for (const key of Object.keys(record)) {
    if (!validColumns.has(key) && !directiveSet.has(key)) {
      throw new Error(`SCHEMA EXCEPTION: Column '${key}' does not exist on table '${table}' in docs/DATABASE_SCHEMA.md.`);
    }
  }
}

export function hasEmOrEnDash(text) {
  if (!text || typeof text !== 'string') return false;
  return /[\u2013\u2014]/.test(text);
}

export function assertNoDashesDeep(value, pathLabel = 'payload') {
  if (typeof value === 'string') {
    if (hasEmOrEnDash(value)) {
      throw new Error(`Em/en dash detected at ${pathLabel}: ${value.slice(0, 120)}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoDashesDeep(value[i], `${pathLabel}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoDashesDeep(v, `${pathLabel}.${k}`);
    }
  }
}

export function normalizeTitle(title) {
  return String(title || '').trim().toLowerCase();
}
