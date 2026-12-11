import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import './env_loader.js';
import { resolveLockedUserId } from './db_schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../../');
const AUDIT_LOG_PATH = path.join(PROJECT_ROOT, 'scripts/logs/audit.jsonl');
const LOCK_FILE_PATH = path.join(PROJECT_ROOT, '.user_id_lock');

// STRICT ALLOWLIST (synced with docs/DATABASE_SCHEMA.md)
const ALLOWED_TABLES = [
  'profiles',
  'hardware_opportunities',
  'morning_briefs',
  'tasks',
  'goals',
  'eulogies',
  'milestones',
  'outreach_targets',
  'recurring_task_templates',
  'task_estimate_calibration',
  'user_settings',
  'media_log',
  'practice_scores',
  'meal_logs',
  'calendar_events',
  'calendar_backups',
  'brief_sources',
  'pomodoro_logs',
  'io_logs',
  'wins',
  'nodes',
  'focus_items',
  'backburner',
  'highlights',
  'habits',
  'habit_logs',
  'subtasks',
  'mood_logs',
  'supplements',
  'supplement_logs',
  'workout_logs',
  'weight_logs',
  'workout_goals',
  'workout_performance',
  'workout_plans',
  'plan_exercises',
  'weekly_reports',
  'custom_foods',
  'custom_recipes',
  'sleep_logs',
  'water_logs',
  'curriculum_categories',
  'curricula',
  'curriculum_chapters',
  'curriculum_topics',
  'curriculum_resources',
  'ritual_items',
  'ritual_logs',
  'daily_tasks',
  'day_plan_blocks',
  'contacts',
  'nudges',
  'focus_sessions',
  'mini_games',
  'daily_plan',
  'daily_plan_streams',
  'daily_plan_items',
  'day_state',
  'exam_dates',
  'scout_category_tracker',
  'workload_snapshots',
  'push_subscriptions'
];


function logAudit(entry) {
  const dir = path.dirname(AUDIT_LOG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
  fs.appendFileSync(AUDIT_LOG_PATH, line, 'utf8');
}

export async function createSafeClient(scriptName, readMostly = false, isDryRun = false) {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY or URL');
  }

  const rawClient = createClient(url, key, { auth: { persistSession: false } });

  // Resolve and lock user_id (fail closed if .user_id_lock is missing or invalid)
  const uid = resolveLockedUserId(PROJECT_ROOT);

  const safeClient = {
    _uid: uid,
    from: (tableName) => {
      if (!ALLOWED_TABLES.includes(tableName)) {
        throw new Error(`SECURITY EXCEPTION: Table '${tableName}' is not in the allowlist.`);
      }

      const chain = rawClient.from(tableName);
      const originalSelect = chain.select.bind(chain);
      const originalInsert = chain.insert.bind(chain);
      const originalUpdate = chain.update.bind(chain);
      const originalUpsert = chain.upsert.bind(chain);

      chain.select = (...args) => originalSelect(...args);

      chain.insert = (payload) => {
        if (readMostly) throw new Error(`SECURITY EXCEPTION: ${scriptName} is read-mostly. Insert blocked.`);
        if (isDryRun) {
          console.log(`[DRY-RUN] Would insert into ${tableName}:`, payload);
          return { select: () => ({ single: async () => ({ data: payload, error: null }), error: null }), error: null, data: [payload] };
        }
        logAudit({ script: scriptName, action: 'insert', table: tableName, user_id: uid });
        return originalInsert(payload);
      };

      chain.update = (payload) => {
        if (readMostly && tableName !== 'tasks' && tableName !== 'recurring_task_templates') {
          throw new Error(`SECURITY EXCEPTION: ${scriptName} is read-mostly. Update blocked on ${tableName}.`);
        }
        
        if (readMostly && tableName === 'recurring_task_templates') {
           const keys = Object.keys(payload);
           const allowedKeys = ['is_active'];
           const hasInvalidKey = keys.some(k => !allowedKeys.includes(k));
           if (hasInvalidKey) {
              throw new Error(`SECURITY EXCEPTION: Read-mostly script can only update allowed fields (${allowedKeys.join(', ')}) on recurring_task_templates. Attempted to update: ${keys.join(', ')}`);
           }
        }
        
        if (readMostly && tableName === 'tasks') {
           const keys = Object.keys(payload);
           const allowedKeys = [
             'quadrant',
             'title',
             'category',
             'notes',
             'skip_count',
             'status',
             'completion_count',
             'completion_dates',
             'source_template_id',
             'milestone_id',
             'parent_task_id',
             'deadline',
             'deadline_source',
             'estimated_minutes',
             'time_estimate_minutes',
             'mental_load',
             'estimate_source',
             'canvas_x',
             'canvas_y'
           ];
           const hasInvalidKey = keys.some(k => !allowedKeys.includes(k));
           if (hasInvalidKey) {
              throw new Error(`SECURITY EXCEPTION: Read-mostly script can only update allowed fields (${allowedKeys.join(', ')}) on tasks. Attempted to update: ${keys.join(', ')}`);
           }
        }
        if (isDryRun) {
          console.log(`[DRY-RUN] Would update ${tableName} with:`, payload);
          const mockChain = {
            eq: () => mockChain,
            in: () => mockChain,
            is: () => mockChain,
            neq: () => mockChain,
            select: () => mockChain,
            single: () => Promise.resolve({ error: null, data: payload }),
            then: (resolve, reject) => Promise.resolve({ error: null, data: [] }).then(resolve, reject),
            catch: (reject) => Promise.resolve({ error: null, data: [] }).catch(reject)
          };
          return mockChain;
        }
        logAudit({ script: scriptName, action: 'update', table: tableName, user_id: uid });
        return originalUpdate(payload);
      };

      chain.upsert = (payload, upsertOpts) => {
        if (readMostly) throw new Error(`SECURITY EXCEPTION: ${scriptName} is read-mostly. Upsert blocked.`);
        if (isDryRun) {
          console.log(`[DRY-RUN] Would upsert into ${tableName}:`, payload);
          return { select: () => ({ single: async () => ({ data: payload, error: null }), error: null }), error: null, data: [payload] };
        }
        logAudit({ script: scriptName, action: 'upsert', table: tableName, user_id: uid });
        return originalUpsert(payload, upsertOpts);
      };

      chain.delete = () => {
        throw new Error(`SECURITY EXCEPTION: .delete() is globally blocked for background scripts.`);
      };

      return chain;
    }
  };

  return safeClient;
}
