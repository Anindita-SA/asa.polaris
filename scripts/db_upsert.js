#!/usr/bin/env node
/**
 * Generic Idempotent Polaris Supabase Upserter / Updater / Inserter
 *
 * Supports declarative JSON payloads for:
 *   - milestones (cancelTitlePatterns, completeTitlePatterns, upsert)
 *   - tasks (archiveTitlePatterns, completeTitlePatterns, unparkUnmatched, parents, children, upsert)
 *   - curriculum_categories, curricula, curriculum_topics, curriculum_resources, goals
 *
 * Enforces:
 *   - .user_id_lock / supabase._uid fail-closed isolation (no override allowed)
 *   - Schema-validated table & field allowlists per docs/DATABASE_SCHEMA.md
 *   - Daily Primary Density Guard (<= 3 primary tasks/day for all dates >= today)
 *   - Zero em/en dashes across all text fields
 *   - --dry-run safety (zero DB writes)
 *
 * Usage:
 *   node scripts/db_upsert.js --file ../private_backups/post_endsem_2026_payload.json --dry-run
 *   node scripts/db_upsert.js --file payload.json --today 2026-12-07
 *   cat payload.json | node scripts/db_upsert.js --stdin --dry-run
 */

import './lib/env_loader.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createSafeClient } from './lib/safe_supabase.js';
import {
  assertNoDashesDeep,
  normalizeTitle,
  resolveEffectiveUserId,
  resolveLockedUserId,
  validateTableFields
} from './lib/db_schema.js';

export const DEFAULT_MAX_PRIMARIES_PER_DAY = 3;

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'meta',
  'milestones',
  'tasks',
  'curriculum_categories',
  'curricula',
  'curriculum_topics',
  'curriculum_resources',
  'goals'
]);

const TASK_PARENT_DIRECTIVES = ['key', 'tier', 'milestoneTitle'];
const TASK_CHILD_DIRECTIVES = [
  'parentKey',
  'parentTitle',
  'milestoneTitle',
  'fixedDate',
  'preferredStart',
  'maxDeadline',
  'preferWeekend',
  'orderedPipeline'
];
const TASK_UPSERT_DIRECTIVES = ['parentTitle', 'milestoneTitle'];
const CURRICULA_DIRECTIVES = ['categoryTitle', 'topics', 'resources'];
const CURRICULUM_CHILD_DIRECTIVES = ['curriculumTitle'];

export function getLocalTodayISO() {
  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return localNow.toISOString().slice(0, 10);
}

export function parseUpsertArgs(argv = []) {
  let filePath = null;
  let useStdin = false;
  let dryRun = false;
  let today = null;
  let skipDensityCheck = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--stdin') {
      useStdin = true;
    } else if (arg === '--skip-density-check') {
      skipDensityCheck = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--file' && i + 1 < argv.length) {
      filePath = argv[++i];
    } else if (arg.startsWith('--file=')) {
      filePath = arg.slice('--file='.length);
    } else if (arg === '--today' && i + 1 < argv.length) {
      today = argv[++i];
    } else if (arg.startsWith('--today=')) {
      today = arg.slice('--today='.length);
    }
  }

  return {
    filePath,
    useStdin,
    dryRun,
    today: today || getLocalTodayISO(),
    skipDensityCheck,
    help
  };
}

export function compileTitlePattern(spec) {
  if (spec instanceof RegExp) {
    return spec;
  }
  if (spec && typeof spec === 'object' && typeof spec.pattern === 'string') {
    return new RegExp(spec.pattern, spec.flags !== undefined ? spec.flags : 'i');
  }
  if (typeof spec === 'string') {
    const regexMatch = spec.match(/^\/(.+)\/([gimsuy]*)$/);
    if (regexMatch) {
      return new RegExp(regexMatch[1], regexMatch[2]);
    }
    const needle = spec.trim().toLowerCase();
    return {
      test(title) {
        return Boolean(needle) && String(title || '').toLowerCase().includes(needle);
      }
    };
  }
  throw new Error(`Invalid title pattern specification: ${JSON.stringify(spec)}`);
}

function matchesAnyPattern(title, compiledPatterns) {
  if (!compiledPatterns || compiledPatterns.length === 0) return false;
  return compiledPatterns.some(p => p.test(title || ''));
}

export function isPrimaryTask(task) {
  if (!task) return false;
  const minsRaw = task.estimated_minutes ?? task.time_estimate_minutes;
  const mins = minsRaw !== null && minsRaw !== undefined ? Number(minsRaw) : null;
  if (task.mental_load === 'low' && mins !== null && !Number.isNaN(mins) && mins < 10) {
    return false;
  }
  if (task.mental_load === 'medium' || task.mental_load === 'high') {
    return true;
  }
  if (mins === null || Number.isNaN(mins) || mins >= 20) {
    return true;
  }
  return false;
}

export function addDaysISO(dateStr, days) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function isWeekendISO(dateStr) {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

export function computeDailyDensity(tasks = []) {
  const byDate = {};
  for (const t of tasks) {
    if (!t || t.status === 'done' || t.status === 'archived' || t.status === 'parked') continue;
    if (!t.deadline) continue;
    const d = String(t.deadline).slice(0, 10);
    if (!byDate[d]) {
      byDate[d] = { totalCount: 0, primaryCount: 0, tasks: [] };
    }
    byDate[d].totalCount += 1;
    if (isPrimaryTask(t)) {
      byDate[d].primaryCount += 1;
    }
    byDate[d].tasks.push({
      id: t.id || null,
      title: t.title,
      status: t.status,
      parent_task_id: t.parent_task_id || null,
      isPrimary: isPrimaryTask(t)
    });
  }
  return byDate;
}

export function assertDailyPrimaryDensity(tasks = [], options = {}) {
  const {
    maxPerDay = DEFAULT_MAX_PRIMARIES_PER_DAY,
    bufferCaps = {},
    minDate = null,
    skipCheck = false
  } = options;

  const density = computeDailyDensity(tasks);
  const violations = [];

  for (const [dateStr, info] of Object.entries(density)) {
    if (minDate && dateStr < minDate) continue;
    const cap = Object.prototype.hasOwnProperty.call(bufferCaps, dateStr)
      ? Number(bufferCaps[dateStr])
      : maxPerDay;
    if (info.primaryCount > cap) {
      violations.push(
        `${dateStr}: ${info.primaryCount} primaries (cap ${cap}) [${info.tasks.filter(x => x.isPrimary).map(x => x.title).join('; ')}]`
      );
    }
  }

  if (violations.length > 0 && !skipCheck) {
    throw new Error(`Daily primary density cap violated:\n- ${violations.join('\n- ')}`);
  }

  return { density, violations };
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a === undefined ? null : a) === (b === undefined ? null : b);
  }
  if (typeof a === 'object' || typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

function shallowChangedKeys(existing, targetPayload) {
  const patch = {};
  for (const [k, v] of Object.entries(targetPayload)) {
    const cur = existing[k] === undefined ? null : existing[k];
    const next = v === undefined ? null : v;
    if (!valuesEqual(cur, next)) {
      patch[k] = next;
    }
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

function pickAvailableDate({
  startDate,
  endDate,
  totalCounts,
  primaryCounts,
  preferWeekend = false,
  blackoutDates = new Set(),
  maxPerDay = DEFAULT_MAX_PRIMARIES_PER_DAY,
  bufferCaps = {}
}) {
  const candidates = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    if (!blackoutDates.has(cursor)) {
      candidates.push(cursor);
    }
    cursor = addDaysISO(cursor, 1);
  }

  const capFor = (d) => (Object.prototype.hasOwnProperty.call(bufferCaps, d) ? Number(bufferCaps[d]) : maxPerDay);

  const tiers = preferWeekend
    ? [
        d => isWeekendISO(d) && (primaryCounts[d] || 0) < Math.min(2, capFor(d)) && (totalCounts[d] || 0) < Math.min(2, capFor(d)),
        d => isWeekendISO(d) && (primaryCounts[d] || 0) < capFor(d) && (totalCounts[d] || 0) < capFor(d),
        d => (primaryCounts[d] || 0) < Math.min(2, capFor(d)) && (totalCounts[d] || 0) < Math.min(2, capFor(d)),
        d => (primaryCounts[d] || 0) < capFor(d) && (totalCounts[d] || 0) < capFor(d)
      ]
    : [
        d => (primaryCounts[d] || 0) < Math.min(1, capFor(d)) && (totalCounts[d] || 0) < Math.min(1, capFor(d)),
        d => (primaryCounts[d] || 0) < Math.min(2, capFor(d)) && (totalCounts[d] || 0) < Math.min(2, capFor(d)),
        d => (primaryCounts[d] || 0) < capFor(d) && (totalCounts[d] || 0) < capFor(d)
      ];

  for (const predicate of tiers) {
    const match = candidates.find(predicate);
    if (match) return match;
  }

  throw new Error(
    `No available calendar slot <= ${maxPerDay} primaries between ${startDate} and ${endDate} (blackouts skipped).`
  );
}

function stripDisallowedMutationFields(record, directives = []) {
  const skip = new Set(['id', 'user_id', 'created_at', ...directives]);
  const clean = {};
  for (const [k, v] of Object.entries(record)) {
    if (!skip.has(k) && v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

function assertRecordUserIdMatches(record, resolvedUserId, label) {
  if (record && Object.prototype.hasOwnProperty.call(record, 'user_id')) {
    if (record.user_id !== null && record.user_id !== undefined && String(record.user_id).trim() !== resolvedUserId) {
      throw new Error(`SECURITY EXCEPTION: ${label} attempted to override locked user_id (${resolvedUserId}).`);
    }
  }
}

function normalizeCollectionSection(raw) {
  if (!raw) return { upsert: [] };
  if (Array.isArray(raw)) return { upsert: raw };
  if (typeof raw === 'object') return raw;
  throw new Error('Section must be an array or object.');
}

function isPlannedPlaceholderId(val) {
  return typeof val === 'string' && val.startsWith('planned-');
}

/**
 * Pure planner and validator for generic declarative DB upserts.
 */
export function planDbUpsert({
  payload,
  existingData = {},
  userId,
  today = getLocalTodayISO(),
  skipDensityCheck = false
} = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Payload must be a non-null JSON object.');
  }
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new Error('planDbUpsert requires an explicit non-empty userId.');
  }
  const resolvedUserId = userId.trim();

  if (Object.prototype.hasOwnProperty.call(payload, 'user_id') && payload.user_id !== resolvedUserId) {
    throw new Error(`SECURITY EXCEPTION: Payload top-level user_id cannot override locked user_id (${resolvedUserId}).`);
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      throw new Error(`SCHEMA EXCEPTION: Unsupported top-level payload section '${key}'.`);
    }
  }

  // Enforce zero em/en dashes across entire payload
  assertNoDashesDeep(payload, 'payload');

  const meta = payload.meta || {};
  const maxPerDay = Number(meta.maxPrimariesPerDay) || DEFAULT_MAX_PRIMARIES_PER_DAY;
  const bufferCaps = meta.bufferCaps && typeof meta.bufferCaps === 'object' ? { ...meta.bufferCaps } : {};
  const blackoutDates = new Set(Array.isArray(meta.blackoutDates) ? meta.blackoutDates : []);
  const staggerStart = meta.staggerStart || today;
  const warnings = [];

  const existingMilestones = Array.isArray(existingData.milestones) ? existingData.milestones : [];
  const existingTasks = Array.isArray(existingData.tasks) ? existingData.tasks : [];
  const existingCategories = Array.isArray(existingData.curriculum_categories) ? existingData.curriculum_categories : [];
  const existingCurricula = Array.isArray(existingData.curricula) ? existingData.curricula : [];
  const existingTopics = Array.isArray(existingData.curriculum_topics) ? existingData.curriculum_topics : [];
  const existingResources = Array.isArray(existingData.curriculum_resources) ? existingData.curriculum_resources : [];
  const existingGoals = Array.isArray(existingData.goals) ? existingData.goals : [];

  // ---- 1. Plan Milestones ----
  const milestoneSection = normalizeCollectionSection(payload.milestones);
  const cancelMilestonePatterns = (milestoneSection.cancelTitlePatterns || []).map(compileTitlePattern);
  const completeMilestonePatterns = (milestoneSection.completeTitlePatterns || []).map(compileTitlePattern);
  const milestoneUpserts = Array.isArray(milestoneSection.upsert) ? milestoneSection.upsert : [];

  for (const m of milestoneUpserts) {
    validateTableFields('milestones', m);
    assertRecordUserIdMatches(m, resolvedUserId, `milestone "${m.title || m.id || 'unknown'}"`);
    if (!m.id && !m.title) {
      throw new Error('SCHEMA EXCEPTION: Each milestone in upsert requires title or id.');
    }
  }

  const canonicalMilestoneTitles = new Set(milestoneUpserts.map(m => normalizeTitle(m.title)).filter(Boolean));
  const canonicalMilestoneIds = new Set(milestoneUpserts.map(m => m.id).filter(Boolean));

  const milestoneOps = {
    toCancel: [],
    toComplete: [],
    toInsert: [],
    toUpdate: []
  };

  const milestoneByTitle = new Map();
  const milestoneById = new Map();
  const simulatedMilestones = [];

  for (const m of existingMilestones) {
    const copy = { ...m };
    const norm = normalizeTitle(copy.title);
    if (norm && !milestoneByTitle.has(norm)) milestoneByTitle.set(norm, copy);
    if (copy.id) milestoneById.set(copy.id, copy);

    const isCanonical = canonicalMilestoneTitles.has(norm) || canonicalMilestoneIds.has(copy.id);
    if (!isCanonical) {
      if (matchesAnyPattern(copy.title, cancelMilestonePatterns)) {
        if (copy.status !== 'cancelled') {
          milestoneOps.toCancel.push({ id: copy.id, title: copy.title, patch: { status: 'cancelled' } });
          copy.status = 'cancelled';
        }
      } else if (matchesAnyPattern(copy.title, completeMilestonePatterns)) {
        if (copy.status !== 'done') {
          milestoneOps.toComplete.push({ id: copy.id, title: copy.title, patch: { status: 'done' } });
          copy.status = 'done';
        }
      }
    }
    simulatedMilestones.push(copy);
  }

  for (const def of milestoneUpserts) {
    const norm = normalizeTitle(def.title);
    const existing = (def.id && milestoneById.get(def.id)) || (norm && milestoneByTitle.get(norm));

    if (existing) {
      const cleaned = stripDisallowedMutationFields(def);
      const targetStatus = existing.status === 'done'
        ? 'done'
        : (cleaned.status !== undefined ? cleaned.status : existing.status);
      const desired = { ...cleaned, ...(targetStatus !== undefined ? { status: targetStatus } : {}) };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        milestoneOps.toUpdate.push({ id: existing.id, title: existing.title, patch });
        Object.assign(existing, patch);
      }
    } else {
      if (!def.title || !def.deadline) {
        throw new Error(`SCHEMA EXCEPTION: New milestone insert requires title and deadline (${def.title || 'unnamed'}).`);
      }
      const tempId = `planned-milestone:${norm}`;
      const cleaned = stripDisallowedMutationFields(def);
      const record = {
        user_id: resolvedUserId,
        ...cleaned,
        ...(def.id ? { id: def.id } : {})
      };
      milestoneOps.toInsert.push(record);
      const simRecord = { id: def.id || tempId, ...record };
      if (norm) milestoneByTitle.set(norm, simRecord);
      milestoneById.set(simRecord.id, simRecord);
      simulatedMilestones.push(simRecord);
    }
  }

  function resolveMilestoneRef(milestoneTitle, explicitMilestoneId = null) {
    if (explicitMilestoneId) return explicitMilestoneId;
    if (!milestoneTitle) return null;
    const m = milestoneByTitle.get(normalizeTitle(milestoneTitle));
    return m ? m.id : null;
  }

  // ---- 2. Plan Tasks ----
  const taskSection = normalizeCollectionSection(payload.tasks);
  const archiveTaskPatterns = (taskSection.archiveTitlePatterns || []).map(compileTitlePattern);
  const completeTaskPatterns = (taskSection.completeTitlePatterns || []).map(compileTitlePattern);
  const unparkUnmatched = Boolean(taskSection.unparkUnmatched);
  const parentSpecs = Array.isArray(taskSection.parents) ? taskSection.parents : [];
  const childSpecs = Array.isArray(taskSection.children) ? taskSection.children : [];
  const standaloneUpserts = Array.isArray(taskSection.upsert) ? taskSection.upsert : [];

  for (const p of parentSpecs) {
    validateTableFields('tasks', p, TASK_PARENT_DIRECTIVES);
    assertRecordUserIdMatches(p, resolvedUserId, `parent task "${p.title || p.key || 'unknown'}"`);
    if (!p.title) throw new Error('SCHEMA EXCEPTION: Each entry in tasks.parents requires title.');
  }
  for (const c of childSpecs) {
    validateTableFields('tasks', c, TASK_CHILD_DIRECTIVES);
    assertRecordUserIdMatches(c, resolvedUserId, `child task "${c.title || 'unknown'}"`);
    if (!c.title) throw new Error('SCHEMA EXCEPTION: Each entry in tasks.children requires title.');
  }
  for (const u of standaloneUpserts) {
    validateTableFields('tasks', u, TASK_UPSERT_DIRECTIVES);
    assertRecordUserIdMatches(u, resolvedUserId, `task upsert "${u.title || u.id || 'unknown'}"`);
    if (!u.id && !u.title) throw new Error('SCHEMA EXCEPTION: Each entry in tasks.upsert requires title or id.');
  }

  const canonicalTaskTitleSet = new Set([
    ...parentSpecs.map(p => normalizeTitle(p.title)),
    ...childSpecs.map(c => normalizeTitle(c.title)),
    ...standaloneUpserts.map(u => normalizeTitle(u.title))
  ].filter(Boolean));
  const canonicalTaskIdSet = new Set([
    ...parentSpecs.map(p => p.id),
    ...childSpecs.map(c => c.id),
    ...standaloneUpserts.map(u => u.id)
  ].filter(Boolean));

  const taskOps = {
    toArchive: [],
    toComplete: [],
    toUnpark: [],
    parentsToInsert: [],
    parentsToUpdate: [],
    childrenToInsert: [],
    childrenToUpdate: [],
    upsertToInsert: [],
    upsertToUpdate: []
  };

  const existingByNormTitle = new Map();
  const existingById = new Map();
  const simulatedTasks = [];

  for (const t of existingTasks) {
    const copy = { ...t };
    const norm = normalizeTitle(copy.title);
    const isCanonical = canonicalTaskTitleSet.has(norm) || canonicalTaskIdSet.has(copy.id);

    if (!isCanonical) {
      if (matchesAnyPattern(copy.title, archiveTaskPatterns)) {
        if (copy.status !== 'archived' || copy.quadrant !== null) {
          const patch = { status: 'archived', quadrant: null };
          taskOps.toArchive.push({ id: copy.id, title: copy.title, patch });
          Object.assign(copy, patch);
        }
      } else if (matchesAnyPattern(copy.title, completeTaskPatterns)) {
        if (copy.status !== 'done') {
          const patch = { status: 'done' };
          taskOps.toComplete.push({ id: copy.id, title: copy.title, patch });
          Object.assign(copy, patch);
        }
      } else if (unparkUnmatched && copy.status === 'parked') {
        const patch = { status: 'inbox', quadrant: null, deadline: null };
        taskOps.toUnpark.push({ id: copy.id, title: copy.title, patch });
        Object.assign(copy, patch);
      }
    }

    if (norm && !existingByNormTitle.has(norm)) existingByNormTitle.set(norm, copy);
    if (copy.id) existingById.set(copy.id, copy);
    simulatedTasks.push(copy);
  }

  // Seed density ledger from pre-existing unowned open tasks
  const totalCounts = {};
  const primaryCounts = {};

  function reserveDensity(taskObj) {
    if (!taskObj || taskObj.status === 'done' || taskObj.status === 'archived' || taskObj.status === 'parked') {
      return;
    }
    if (!taskObj.deadline) return;
    const d = String(taskObj.deadline).slice(0, 10);
    totalCounts[d] = (totalCounts[d] || 0) + 1;
    if (isPrimaryTask(taskObj)) {
      primaryCounts[d] = (primaryCounts[d] || 0) + 1;
    }
  }

  for (const t of simulatedTasks) {
    const norm = normalizeTitle(t.title);
    if (!canonicalTaskTitleSet.has(norm) && !canonicalTaskIdSet.has(t.id)) {
      reserveDensity(t);
    }
  }

  // Plan Parents
  const parentIdByKey = {};

  for (const pDef of parentSpecs) {
    const norm = normalizeTitle(pDef.title);
    const existing = (pDef.id && existingById.get(pDef.id)) || (norm && existingByNormTitle.get(norm));
    const resolvedMilestoneId = resolveMilestoneRef(pDef.milestoneTitle, pDef.milestone_id);
    const cleaned = stripDisallowedMutationFields(pDef, TASK_PARENT_DIRECTIVES);

    if (existing) {
      if (pDef.key) parentIdByKey[pDef.key] = existing.id;
      const targetStatus = existing.status === 'done'
        ? 'done'
        : (cleaned.status !== undefined ? cleaned.status : existing.status);
      const desired = {
        ...cleaned,
        ...(targetStatus !== undefined ? { status: targetStatus } : {}),
        parent_task_id: null,
        ...(cleaned.deadline !== undefined && cleaned.deadline_source === undefined ? { deadline_source: 'manual' } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.time_estimate_minutes === undefined ? { time_estimate_minutes: cleaned.estimated_minutes } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.estimate_source === undefined ? { estimate_source: 'user' } : {}),
        ...(resolvedMilestoneId ? { milestone_id: resolvedMilestoneId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        taskOps.parentsToUpdate.push({
          id: existing.id,
          key: pDef.key || null,
          title: pDef.title,
          milestoneTitle: pDef.milestoneTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
      reserveDensity(existing);
    } else {
      const tempKey = pDef.key || norm;
      const tempParentId = `planned-parent:${tempKey}`;
      if (pDef.key) parentIdByKey[pDef.key] = tempParentId;
      const payloadRec = {
        user_id: resolvedUserId,
        ...cleaned,
        parent_task_id: null,
        ...(cleaned.deadline !== undefined && cleaned.deadline_source === undefined ? { deadline_source: 'manual' } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.time_estimate_minutes === undefined ? { time_estimate_minutes: cleaned.estimated_minutes } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.estimate_source === undefined ? { estimate_source: 'user' } : {}),
        milestone_id: resolvedMilestoneId,
        ...(pDef.id ? { id: pDef.id } : {})
      };
      taskOps.parentsToInsert.push({
        key: pDef.key || null,
        milestoneTitle: pDef.milestoneTitle || null,
        payload: payloadRec
      });
      const simRecord = { id: pDef.id || tempParentId, ...payloadRec };
      if (norm) existingByNormTitle.set(norm, simRecord);
      existingById.set(simRecord.id, simRecord);
      simulatedTasks.push(simRecord);
      reserveDensity(simRecord);
    }
  }

  // Plan Children: fixed-date children first, then staggered-window, then undated/direct
  const fixedChildSpecs = childSpecs.filter(s => Boolean(s.fixedDate) || s.deadline !== undefined);
  const staggeredChildSpecs = childSpecs.filter(s => !s.fixedDate && s.deadline === undefined && s.preferredStart && s.maxDeadline);
  const undatedChildSpecs = childSpecs.filter(s => !s.fixedDate && s.deadline === undefined && (!s.preferredStart || !s.maxDeadline));

  // Enforce bufferCaps on static fixed anchors
  for (const [capDate, capVal] of Object.entries(bufferCaps)) {
    const fixedOnDate = fixedChildSpecs.filter(s => (s.fixedDate || s.deadline) === capDate && isPrimaryTask(s));
    if (fixedOnDate.length > Number(capVal) && !skipDensityCheck) {
      throw new Error(`Buffer cap violated for ${capDate} in payload definitions: ${fixedOnDate.length} > ${capVal}.`);
    }
  }

  const pipelineLastDate = {};

  function resolveChildParentId(spec) {
    if (spec.parentKey) {
      if (!parentIdByKey[spec.parentKey]) {
        throw new Error(`Cannot resolve parentKey '${spec.parentKey}' for child task "${spec.title}".`);
      }
      return parentIdByKey[spec.parentKey];
    }
    if (spec.parentTitle) {
      const p = existingByNormTitle.get(normalizeTitle(spec.parentTitle));
      if (!p) {
        throw new Error(`Cannot resolve parentTitle '${spec.parentTitle}' for child task "${spec.title}".`);
      }
      return p.id;
    }
    if (spec.parent_task_id) return spec.parent_task_id;
    throw new Error(`Child task "${spec.title}" must specify parentKey, parentTitle, or parent_task_id.`);
  }

  function applyChildSpec(spec, chosenDeadline, idxFallback) {
    const parentId = resolveChildParentId(spec);
    const norm = normalizeTitle(spec.title);
    const existing = (spec.id && existingById.get(spec.id)) || (norm && existingByNormTitle.get(norm));
    const resolvedMilestoneId = resolveMilestoneRef(spec.milestoneTitle, spec.milestone_id);
    const cleaned = stripDisallowedMutationFields(spec, TASK_CHILD_DIRECTIVES);

    if (existing) {
      const targetStatus = existing.status === 'done'
        ? 'done'
        : (cleaned.status !== undefined ? cleaned.status : existing.status);
      const finalDeadline = existing.status === 'done' ? existing.deadline : chosenDeadline;
      const desired = {
        ...cleaned,
        ...(targetStatus !== undefined ? { status: targetStatus } : {}),
        deadline: finalDeadline,
        ...(finalDeadline !== null && finalDeadline !== undefined && cleaned.deadline_source === undefined ? { deadline_source: 'manual' } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.time_estimate_minutes === undefined ? { time_estimate_minutes: cleaned.estimated_minutes } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.estimate_source === undefined ? { estimate_source: 'user' } : {}),
        parent_task_id: parentId,
        ...(resolvedMilestoneId ? { milestone_id: resolvedMilestoneId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        taskOps.childrenToUpdate.push({
          id: existing.id,
          parentKey: spec.parentKey || null,
          parentTitle: spec.parentTitle || null,
          title: spec.title,
          milestoneTitle: spec.milestoneTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
      reserveDensity(existing);
    } else {
      const tempChildId = `planned-child:${spec.parentKey || 'direct'}:${spec.position ?? idxFallback}`;
      const payloadRec = {
        user_id: resolvedUserId,
        ...cleaned,
        deadline: chosenDeadline,
        ...(chosenDeadline !== null && chosenDeadline !== undefined && cleaned.deadline_source === undefined ? { deadline_source: 'manual' } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.time_estimate_minutes === undefined ? { time_estimate_minutes: cleaned.estimated_minutes } : {}),
        ...(cleaned.estimated_minutes !== undefined && cleaned.estimate_source === undefined ? { estimate_source: 'user' } : {}),
        parent_task_id: parentId,
        milestone_id: resolvedMilestoneId,
        ...(spec.id ? { id: spec.id } : {})
      };
      taskOps.childrenToInsert.push({
        parentKey: spec.parentKey || null,
        parentTitle: spec.parentTitle || null,
        milestoneTitle: spec.milestoneTitle || null,
        payload: payloadRec
      });
      const simRecord = { id: spec.id || tempChildId, ...payloadRec };
      if (norm) existingByNormTitle.set(norm, simRecord);
      existingById.set(simRecord.id, simRecord);
      simulatedTasks.push(simRecord);
      reserveDensity(simRecord);
    }
  }

  fixedChildSpecs.forEach((spec, idx) => {
    const existing = existingByNormTitle.get(normalizeTitle(spec.title));
    if (existing && existing.status === 'done') {
      applyChildSpec(spec, existing.deadline, idx);
    } else {
      applyChildSpec(spec, spec.fixedDate !== undefined ? spec.fixedDate : spec.deadline, idx);
    }
  });

  staggeredChildSpecs.forEach((spec, idx) => {
    const existing = existingByNormTitle.get(normalizeTitle(spec.title));
    if (existing && existing.status === 'done') {
      applyChildSpec(spec, existing.deadline, idx);
      return;
    }

    let startDate = spec.preferredStart;
    if (startDate < staggerStart) {
      startDate = staggerStart;
    }
    if (spec.orderedPipeline && pipelineLastDate[spec.orderedPipeline]) {
      const prevDate = pipelineLastDate[spec.orderedPipeline];
      if (prevDate > startDate && prevDate <= spec.maxDeadline) {
        startDate = prevDate;
      }
    }

    const chosenDate = pickAvailableDate({
      startDate,
      endDate: spec.maxDeadline,
      totalCounts,
      primaryCounts,
      preferWeekend: Boolean(spec.preferWeekend),
      blackoutDates,
      maxPerDay,
      bufferCaps
    });

    if (spec.orderedPipeline) {
      pipelineLastDate[spec.orderedPipeline] = chosenDate;
    }
    applyChildSpec(spec, chosenDate, idx);
  });

  undatedChildSpecs.forEach((spec, idx) => {
    const existing = existingByNormTitle.get(normalizeTitle(spec.title));
    applyChildSpec(spec, existing?.status === 'done' ? existing.deadline : null, idx);
  });

  // Plan Standalone Task Upserts
  for (const spec of standaloneUpserts) {
    const norm = normalizeTitle(spec.title);
    const existing = (spec.id && existingById.get(spec.id)) || (norm && existingByNormTitle.get(norm));
    const resolvedMilestoneId = resolveMilestoneRef(spec.milestoneTitle, spec.milestone_id);
    const resolvedParentId = spec.parentTitle
      ? (existingByNormTitle.get(normalizeTitle(spec.parentTitle))?.id || null)
      : (spec.parent_task_id !== undefined ? spec.parent_task_id : undefined);
    const cleaned = stripDisallowedMutationFields(spec, TASK_UPSERT_DIRECTIVES);

    if (existing) {
      const targetStatus = existing.status === 'done'
        ? 'done'
        : (cleaned.status !== undefined ? cleaned.status : existing.status);
      const desired = {
        ...cleaned,
        ...(targetStatus !== undefined ? { status: targetStatus } : {}),
        ...(resolvedParentId !== undefined ? { parent_task_id: resolvedParentId } : {}),
        ...(resolvedMilestoneId ? { milestone_id: resolvedMilestoneId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        taskOps.upsertToUpdate.push({
          id: existing.id,
          title: existing.title,
          parentTitle: spec.parentTitle || null,
          milestoneTitle: spec.milestoneTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
      reserveDensity(existing);
    } else {
      const tempId = `planned-task:${norm}`;
      const payloadRec = {
        user_id: resolvedUserId,
        ...cleaned,
        ...(resolvedParentId !== undefined ? { parent_task_id: resolvedParentId } : {}),
        ...(resolvedMilestoneId ? { milestone_id: resolvedMilestoneId } : {}),
        ...(spec.id ? { id: spec.id } : {})
      };
      taskOps.upsertToInsert.push({
        parentTitle: spec.parentTitle || null,
        milestoneTitle: spec.milestoneTitle || null,
        payload: payloadRec
      });
      const simRecord = { id: spec.id || tempId, ...payloadRec };
      if (norm) existingByNormTitle.set(norm, simRecord);
      existingById.set(simRecord.id, simRecord);
      simulatedTasks.push(simRecord);
      reserveDensity(simRecord);
    }
  }

  // Matrix Protection verification for secondary-tier containers if requested
  const secondaryKeys = new Set(parentSpecs.filter(p => p.tier === 'secondary').map(p => p.key).filter(Boolean));
  const matrixCutoff = meta.matrixProtectionCutoff || '2027-02-01';
  if (secondaryKeys.size > 0) {
    for (const p of parentSpecs) {
      if (p.tier === 'secondary') {
        if (p.status !== 'scheduled' || !p.deadline || p.deadline < matrixCutoff) {
          throw new Error(`Matrix protection violated on secondary parent: ${p.title}`);
        }
      }
    }
    for (const t of simulatedTasks) {
      const pKey = Object.keys(parentIdByKey).find(k => parentIdByKey[k] === t.parent_task_id);
      if (pKey && secondaryKeys.has(pKey) && t.status !== 'done' && t.status !== 'archived') {
        if (t.status !== 'scheduled' || !t.deadline || t.deadline < matrixCutoff) {
          throw new Error(`Matrix protection violated on secondary child: ${t.title} (${t.deadline})`);
        }
      }
    }
  }

  // Daily Primary Density Guard
  const hasTaskSection = Boolean(payload.tasks);
  let dailyDensity = {};
  if (hasTaskSection || existingTasks.length > 0) {
    const fullDensity = computeDailyDensity(simulatedTasks);
    for (const [d, info] of Object.entries(fullDensity)) {
      const cap = Object.prototype.hasOwnProperty.call(bufferCaps, d) ? Number(bufferCaps[d]) : maxPerDay;
      if (d < today && info.primaryCount > cap) {
        warnings.push(`Pre-existing historical date ${d} has ${info.primaryCount} open primaries (cap ${cap}).`);
      }
    }

    const densityCheck = assertDailyPrimaryDensity(simulatedTasks, {
      maxPerDay,
      bufferCaps,
      minDate: today,
      skipCheck: skipDensityCheck
    });
    dailyDensity = densityCheck.density;
    if (skipDensityCheck && densityCheck.violations.length > 0) {
      for (const v of densityCheck.violations) {
        warnings.push(`Skipped density cap violation: ${v}`);
      }
    }
  }

  // ---- 3. Plan Curriculum Categories, Curricula, Topics & Resources ----
  const categoryItems = normalizeCollectionSection(payload.curriculum_categories).upsert || [];
  const rawCurriculaItems = normalizeCollectionSection(payload.curricula).upsert || [];
  const topTopics = normalizeCollectionSection(payload.curriculum_topics).upsert || [];
  const topResources = normalizeCollectionSection(payload.curriculum_resources).upsert || [];

  const nestedTopics = [];
  const nestedResources = [];
  const curriculaItems = rawCurriculaItems.map(c => {
    validateTableFields('curricula', c, CURRICULA_DIRECTIVES);
    assertRecordUserIdMatches(c, resolvedUserId, `curriculum "${c.title || c.id || 'unknown'}"`);
    if (Array.isArray(c.topics)) {
      c.topics.forEach((t, idx) => {
        nestedTopics.push({
          position: t.position !== undefined ? t.position : idx,
          status: t.status !== undefined ? t.status : 'not_started',
          ...t,
          curriculumTitle: c.title
        });
      });
    }
    if (Array.isArray(c.resources)) {
      c.resources.forEach(r => {
        nestedResources.push({
          ...r,
          curriculumTitle: c.title
        });
      });
    }
    return c;
  });

  const allTopicItems = [...nestedTopics, ...topTopics];
  const allResourceItems = [...nestedResources, ...topResources];

  for (const cat of categoryItems) {
    validateTableFields('curriculum_categories', cat);
    assertRecordUserIdMatches(cat, resolvedUserId, `curriculum_category "${cat.title || cat.id || 'unknown'}"`);
    if (!cat.id && !cat.title) throw new Error('SCHEMA EXCEPTION: curriculum_categories item requires title or id.');
  }
  for (const curr of curriculaItems) {
    if (!curr.id && !curr.title) throw new Error('SCHEMA EXCEPTION: curricula item requires title or id.');
  }
  for (const t of allTopicItems) {
    validateTableFields('curriculum_topics', t, CURRICULUM_CHILD_DIRECTIVES);
    assertRecordUserIdMatches(t, resolvedUserId, `curriculum_topic "${t.title || t.id || 'unknown'}"`);
    if (!t.id && !t.title) throw new Error('SCHEMA EXCEPTION: curriculum_topics item requires title or id.');
  }
  for (const r of allResourceItems) {
    validateTableFields('curriculum_resources', r, CURRICULUM_CHILD_DIRECTIVES);
    assertRecordUserIdMatches(r, resolvedUserId, `curriculum_resource "${r.title || r.id || 'unknown'}"`);
    if (!r.id && !r.title) throw new Error('SCHEMA EXCEPTION: curriculum_resources item requires title or id.');
  }

  const categoryOps = { toInsert: [], toUpdate: [] };
  const categoryByTitle = new Map();
  const categoryById = new Map();
  for (const c of existingCategories) {
    const copy = { ...c };
    const norm = normalizeTitle(copy.title);
    if (norm && !categoryByTitle.has(norm)) categoryByTitle.set(norm, copy);
    if (copy.id) categoryById.set(copy.id, copy);
  }

  for (const def of categoryItems) {
    const norm = normalizeTitle(def.title);
    const existing = (def.id && categoryById.get(def.id)) || (norm && categoryByTitle.get(norm));
    const cleaned = stripDisallowedMutationFields(def);
    if (existing) {
      const patch = shallowChangedKeys(existing, cleaned);
      if (patch) {
        categoryOps.toUpdate.push({ id: existing.id, title: existing.title, patch });
        Object.assign(existing, patch);
      }
    } else {
      const tempId = `planned-category:${norm}`;
      const record = { user_id: resolvedUserId, ...cleaned, ...(def.id ? { id: def.id } : {}) };
      categoryOps.toInsert.push(record);
      const sim = { id: def.id || tempId, ...record };
      if (norm) categoryByTitle.set(norm, sim);
      categoryById.set(sim.id, sim);
    }
  }

  const curriculumOps = { toInsert: [], toUpdate: [] };
  const curriculumByTitle = new Map();
  const curriculumById = new Map();
  for (const c of existingCurricula) {
    const copy = { ...c };
    const norm = normalizeTitle(copy.title);
    if (norm && !curriculumByTitle.has(norm)) curriculumByTitle.set(norm, copy);
    if (copy.id) curriculumById.set(copy.id, copy);
  }

  for (const def of curriculaItems) {
    const norm = normalizeTitle(def.title);
    const existing = (def.id && curriculumById.get(def.id)) || (norm && curriculumByTitle.get(norm));
    let resolvedCategoryId = def.category_id;
    if (!resolvedCategoryId && def.categoryTitle) {
      const cat = categoryByTitle.get(normalizeTitle(def.categoryTitle));
      if (!cat) {
        throw new Error(`Cannot resolve categoryTitle '${def.categoryTitle}' for curriculum "${def.title}".`);
      }
      resolvedCategoryId = cat.id;
    }
    const cleaned = stripDisallowedMutationFields(def, CURRICULA_DIRECTIVES);

    if (existing) {
      const desired = {
        ...cleaned,
        ...(resolvedCategoryId ? { category_id: resolvedCategoryId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        curriculumOps.toUpdate.push({
          id: existing.id,
          title: existing.title,
          categoryTitle: def.categoryTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
    } else {
      const tempId = `planned-curriculum:${norm}`;
      const record = {
        user_id: resolvedUserId,
        ...cleaned,
        ...(resolvedCategoryId ? { category_id: resolvedCategoryId } : {}),
        ...(def.id ? { id: def.id } : {})
      };
      curriculumOps.toInsert.push({
        categoryTitle: def.categoryTitle || null,
        payload: record
      });
      const sim = { id: def.id || tempId, ...record };
      if (norm) curriculumByTitle.set(norm, sim);
      curriculumById.set(sim.id, sim);
    }
  }

  function resolveCurriculumRef(curriculumTitle, explicitCurriculumId = null) {
    if (explicitCurriculumId) return explicitCurriculumId;
    if (!curriculumTitle) return null;
    const found = curriculumByTitle.get(normalizeTitle(curriculumTitle));
    if (!found) {
      throw new Error(`Cannot resolve curriculumTitle '${curriculumTitle}' for curriculum child item.`);
    }
    return found.id;
  }

  const topicOps = { toInsert: [], toUpdate: [] };
  const topicByKey = new Map();
  const topicById = new Map();
  for (const t of existingTopics) {
    const copy = { ...t };
    const norm = normalizeTitle(copy.title);
    if (norm) {
      const scopedKey = copy.curriculum_id ? `${copy.curriculum_id}::${norm}` : norm;
      if (!topicByKey.has(scopedKey)) topicByKey.set(scopedKey, copy);
      if (!topicByKey.has(norm)) topicByKey.set(norm, copy);
    }
    if (copy.id) topicById.set(copy.id, copy);
  }

  for (const def of allTopicItems) {
    const norm = normalizeTitle(def.title);
    const resolvedCurrId = resolveCurriculumRef(def.curriculumTitle, def.curriculum_id);
    const scopedKey = resolvedCurrId ? `${resolvedCurrId}::${norm}` : norm;
    const existing = (def.id && topicById.get(def.id)) || (norm && (topicByKey.get(scopedKey) || (!resolvedCurrId && topicByKey.get(norm))));
    const cleaned = stripDisallowedMutationFields(def, CURRICULUM_CHILD_DIRECTIVES);

    if (existing) {
      const targetStatus = existing.status === 'done'
        ? 'done'
        : (cleaned.status !== undefined ? cleaned.status : existing.status);
      const desired = {
        ...cleaned,
        ...(targetStatus !== undefined ? { status: targetStatus } : {}),
        ...(resolvedCurrId ? { curriculum_id: resolvedCurrId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        topicOps.toUpdate.push({
          id: existing.id,
          title: existing.title,
          curriculumTitle: def.curriculumTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
    } else {
      const record = {
        user_id: resolvedUserId,
        ...cleaned,
        ...(resolvedCurrId ? { curriculum_id: resolvedCurrId } : {}),
        ...(def.id ? { id: def.id } : {})
      };
      topicOps.toInsert.push({
        curriculumTitle: def.curriculumTitle || null,
        payload: record
      });
      const sim = { id: def.id || `planned-topic:${scopedKey}`, ...record };
      topicByKey.set(scopedKey, sim);
      topicById.set(sim.id, sim);
    }
  }

  const resourceOps = { toInsert: [], toUpdate: [] };
  const resourceByKey = new Map();
  const resourceById = new Map();
  for (const r of existingResources) {
    const copy = { ...r };
    const norm = normalizeTitle(copy.title);
    if (norm) {
      const scopedKey = copy.curriculum_id ? `${copy.curriculum_id}::${norm}` : norm;
      if (!resourceByKey.has(scopedKey)) resourceByKey.set(scopedKey, copy);
      if (!resourceByKey.has(norm)) resourceByKey.set(norm, copy);
    }
    if (copy.id) resourceById.set(copy.id, copy);
  }

  for (const def of allResourceItems) {
    const norm = normalizeTitle(def.title);
    const resolvedCurrId = resolveCurriculumRef(def.curriculumTitle, def.curriculum_id);
    const scopedKey = resolvedCurrId ? `${resolvedCurrId}::${norm}` : norm;
    const existing = (def.id && resourceById.get(def.id)) || (norm && (resourceByKey.get(scopedKey) || (!resolvedCurrId && resourceByKey.get(norm))));
    const cleaned = stripDisallowedMutationFields(def, CURRICULUM_CHILD_DIRECTIVES);

    if (existing) {
      const desired = {
        ...cleaned,
        ...(resolvedCurrId ? { curriculum_id: resolvedCurrId } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        resourceOps.toUpdate.push({
          id: existing.id,
          title: existing.title,
          curriculumTitle: def.curriculumTitle || null,
          patch
        });
        Object.assign(existing, patch);
      }
    } else {
      const record = {
        user_id: resolvedUserId,
        ...cleaned,
        ...(resolvedCurrId ? { curriculum_id: resolvedCurrId } : {}),
        ...(def.id ? { id: def.id } : {})
      };
      resourceOps.toInsert.push({
        curriculumTitle: def.curriculumTitle || null,
        payload: record
      });
      const sim = { id: def.id || `planned-resource:${scopedKey}`, ...record };
      resourceByKey.set(scopedKey, sim);
      resourceById.set(sim.id, sim);
    }
  }

  // ---- 4. Plan Goals ----
  const goalItems = normalizeCollectionSection(payload.goals).upsert || [];
  for (const g of goalItems) {
    validateTableFields('goals', g);
    assertRecordUserIdMatches(g, resolvedUserId, `goal "${g.title || g.id || 'unknown'}"`);
    if (!g.id && !g.title) throw new Error('SCHEMA EXCEPTION: goals item requires title or id.');
  }

  const goalOps = { toInsert: [], toUpdate: [] };
  const goalByTitle = new Map();
  const goalById = new Map();
  for (const g of existingGoals) {
    const copy = { ...g };
    const norm = normalizeTitle(copy.title);
    if (norm && !goalByTitle.has(norm)) goalByTitle.set(norm, copy);
    if (copy.id) goalById.set(copy.id, copy);
  }

  for (const def of goalItems) {
    const norm = normalizeTitle(def.title);
    const existing = (def.id && goalById.get(def.id)) || (norm && goalByTitle.get(norm));
    const cleaned = stripDisallowedMutationFields(def);

    if (existing) {
      const targetCompleted = existing.completed === true
        ? true
        : (cleaned.completed !== undefined ? cleaned.completed : existing.completed);
      const desired = {
        ...cleaned,
        ...(targetCompleted !== undefined ? { completed: targetCompleted } : {})
      };
      const patch = shallowChangedKeys(existing, desired);
      if (patch) {
        goalOps.toUpdate.push({ id: existing.id, title: existing.title, patch });
        Object.assign(existing, patch);
      }
    } else {
      if (cleaned.target === undefined || cleaned.target === null) {
        throw new Error(`SCHEMA EXCEPTION: New goal insert requires 'target' (${def.title || 'unnamed'}).`);
      }
      const record = { user_id: resolvedUserId, ...cleaned, ...(def.id ? { id: def.id } : {}) };
      goalOps.toInsert.push(record);
      const sim = { id: def.id || `planned-goal:${norm}`, ...record };
      if (norm) goalByTitle.set(norm, sim);
      goalById.set(sim.id, sim);
    }
  }

  return {
    today,
    userId: resolvedUserId,
    parentIdByKey,
    milestoneOps,
    taskOps,
    categoryOps,
    curriculumOps,
    topicOps,
    resourceOps,
    goalOps,
    resultingMilestones: simulatedMilestones,
    resultingTasks: simulatedTasks,
    dailyDensity,
    warnings
  };
}

function summarizePlan(plan) {
  const m = plan.milestoneOps;
  const t = plan.taskOps;
  return [
    `[db_upsert] Plan summary (User: ${plan.userId} | Today: ${plan.today}):`,
    `  Milestones -> cancel: ${m.toCancel.length}, done: ${m.toComplete.length}, insert: ${m.toInsert.length}, update: ${m.toUpdate.length}`,
    `  Tasks      -> archive: ${t.toArchive.length}, done: ${t.toComplete.length}, unpark: ${t.toUnpark.length}, upsert_ins: ${t.upsertToInsert.length}, upsert_upd: ${t.upsertToUpdate.length}`,
    `  Containers -> insert parents: ${t.parentsToInsert.length}, update parents: ${t.parentsToUpdate.length}`,
    `  Children   -> insert: ${t.childrenToInsert.length}, update: ${t.childrenToUpdate.length}`,
    `  Curriculum -> categories(+${plan.categoryOps.toInsert.length}/~${plan.categoryOps.toUpdate.length}), curricula(+${plan.curriculumOps.toInsert.length}/~${plan.curriculumOps.toUpdate.length}), topics(+${plan.topicOps.toInsert.length}/~${plan.topicOps.toUpdate.length}), resources(+${plan.resourceOps.toInsert.length}/~${plan.resourceOps.toUpdate.length})`,
    `  Goals      -> insert: ${plan.goalOps.toInsert.length}, update: ${plan.goalOps.toUpdate.length}`
  ].join('\n');
}

export async function executeDbUpsert(payload, supabaseClient = null, options = {}) {
  const {
    dryRun = false,
    today = getLocalTodayISO(),
    skipDensityCheck = false
  } = options;

  // Fail closed when no locked user_id exists before touching Supabase
  if (!supabaseClient) {
    resolveLockedUserId();
  }

  const supabase = supabaseClient || (await createSafeClient('db_upsert.js', false, dryRun));
  const uid = resolveEffectiveUserId(supabase);

  const hasMilestones = Boolean(payload?.milestones);
  const hasTasks = Boolean(payload?.tasks);
  const hasCategories = Boolean(payload?.curriculum_categories) || Boolean(payload?.curricula);
  const hasCurricula = Boolean(payload?.curricula) || Boolean(payload?.curriculum_topics) || Boolean(payload?.curriculum_resources);
  const hasTopics = Boolean(payload?.curriculum_topics) || (Array.isArray(payload?.curricula) && payload.curricula.some(c => Array.isArray(c.topics) && c.topics.length > 0)) || (Array.isArray(payload?.curricula?.upsert) && payload.curricula.upsert.some(c => Array.isArray(c.topics) && c.topics.length > 0));
  const hasResources = Boolean(payload?.curriculum_resources) || (Array.isArray(payload?.curricula) && payload.curricula.some(c => Array.isArray(c.resources) && c.resources.length > 0)) || (Array.isArray(payload?.curricula?.upsert) && payload.curricula.upsert.some(c => Array.isArray(c.resources) && c.resources.length > 0));
  const hasGoals = Boolean(payload?.goals);

  async function fetchOwned(table) {
    const { data, error } = await supabase.from(table).select('*').eq('user_id', uid);
    if (error) throw error;
    return data || [];
  }

  const existingData = {
    milestones: (hasMilestones || hasTasks) ? await fetchOwned('milestones') : [],
    tasks: hasTasks ? await fetchOwned('tasks') : [],
    curriculum_categories: hasCategories ? await fetchOwned('curriculum_categories') : [],
    curricula: hasCurricula ? await fetchOwned('curricula') : [],
    curriculum_topics: hasTopics ? await fetchOwned('curriculum_topics') : [],
    curriculum_resources: hasResources ? await fetchOwned('curriculum_resources') : [],
    goals: hasGoals ? await fetchOwned('goals') : []
  };

  const plan = planDbUpsert({
    payload,
    existingData,
    userId: uid,
    today,
    skipDensityCheck
  });

  console.log(summarizePlan(plan));
  if (plan.warnings.length > 0) {
    console.warn('[db_upsert] Warnings:', plan.warnings);
  }

  if (dryRun) {
    console.log(`[DRY-RUN] Previewing daily schedule density (>= ${today}):`);
    for (const dateStr of Object.keys(plan.dailyDensity).sort()) {
      const dInfo = plan.dailyDensity[dateStr];
      console.log(`  ${dateStr}: ${dInfo.primaryCount} primaries (${dInfo.totalCount} total) -> ${dInfo.tasks.map(t => t.title).join(' | ')}`);
    }
    console.log('[DRY-RUN] No database writes executed.');
    return { isDryRun: true, plan };
  }

  // ---- Apply Milestones ----
  const milestoneIdByNormTitle = new Map();
  for (const m of existingData.milestones) {
    if (m.id && m.title) milestoneIdByNormTitle.set(normalizeTitle(m.title), m.id);
  }

  for (const item of [...plan.milestoneOps.toCancel, ...plan.milestoneOps.toComplete, ...plan.milestoneOps.toUpdate]) {
    const { error } = await supabase
      .from('milestones')
      .update(item.patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const record of plan.milestoneOps.toInsert) {
    const { data: inserted, error } = await supabase
      .from('milestones')
      .insert(record)
      .select()
      .single();
    if (error) throw error;
    if (inserted?.id) {
      milestoneIdByNormTitle.set(normalizeTitle(record.title), inserted.id);
    }
  }

  function resolveLiveMilestoneId(milestoneTitle, candidateId) {
    if (milestoneTitle) {
      const resolved = milestoneIdByNormTitle.get(normalizeTitle(milestoneTitle));
      if (resolved) return resolved;
    }
    if (candidateId && !isPlannedPlaceholderId(candidateId)) return candidateId;
    return null;
  }

  // ---- Apply Task Cleanup & Unparking ----
  for (const item of [...plan.taskOps.toArchive, ...plan.taskOps.toComplete, ...plan.taskOps.toUnpark]) {
    const { error } = await supabase
      .from('tasks')
      .update(item.patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  // ---- Apply Parents ----
  const realParentIdByKey = { ...plan.parentIdByKey };
  const taskIdByNormTitle = new Map();
  for (const t of existingData.tasks) {
    if (t.id && t.title) taskIdByNormTitle.set(normalizeTitle(t.title), t.id);
  }

  for (const pUpdate of plan.taskOps.parentsToUpdate) {
    const patch = { ...pUpdate.patch };
    if (pUpdate.milestoneTitle || isPlannedPlaceholderId(patch.milestone_id)) {
      const realMid = resolveLiveMilestoneId(pUpdate.milestoneTitle, patch.milestone_id);
      if (realMid) patch.milestone_id = realMid;
      else if (isPlannedPlaceholderId(patch.milestone_id)) delete patch.milestone_id;
    }
    const { error } = await supabase
      .from('tasks')
      .update(patch)
      .eq('id', pUpdate.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const pInsert of plan.taskOps.parentsToInsert) {
    const rec = { ...pInsert.payload };
    const realMid = resolveLiveMilestoneId(pInsert.milestoneTitle, rec.milestone_id);
    rec.milestone_id = realMid;
    const { data: insertedParent, error } = await supabase
      .from('tasks')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
    if (insertedParent?.id) {
      if (pInsert.key) realParentIdByKey[pInsert.key] = insertedParent.id;
      taskIdByNormTitle.set(normalizeTitle(rec.title), insertedParent.id);
    }
  }

  function resolveLiveParentId(parentKey, parentTitle, candidateId) {
    if (parentKey && realParentIdByKey[parentKey] && !isPlannedPlaceholderId(realParentIdByKey[parentKey])) {
      return realParentIdByKey[parentKey];
    }
    if (parentTitle) {
      const id = taskIdByNormTitle.get(normalizeTitle(parentTitle));
      if (id) return id;
    }
    if (candidateId && !isPlannedPlaceholderId(candidateId)) return candidateId;
    throw new Error(`Failed to resolve live parent task ID (${parentKey || parentTitle || candidateId}).`);
  }

  // ---- Apply Children ----
  for (const cUpdate of plan.taskOps.childrenToUpdate) {
    const patch = { ...cUpdate.patch };
    if (patch.parent_task_id !== undefined || cUpdate.parentKey || cUpdate.parentTitle) {
      patch.parent_task_id = resolveLiveParentId(cUpdate.parentKey, cUpdate.parentTitle, patch.parent_task_id);
    }
    if (cUpdate.milestoneTitle || isPlannedPlaceholderId(patch.milestone_id)) {
      const realMid = resolveLiveMilestoneId(cUpdate.milestoneTitle, patch.milestone_id);
      if (realMid) patch.milestone_id = realMid;
      else if (isPlannedPlaceholderId(patch.milestone_id)) delete patch.milestone_id;
    }
    const { error } = await supabase
      .from('tasks')
      .update(patch)
      .eq('id', cUpdate.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const cInsert of plan.taskOps.childrenToInsert) {
    const rec = { ...cInsert.payload };
    rec.parent_task_id = resolveLiveParentId(cInsert.parentKey, cInsert.parentTitle, rec.parent_task_id);
    rec.milestone_id = resolveLiveMilestoneId(cInsert.milestoneTitle, rec.milestone_id);
    const { data: insertedChild, error } = await supabase
      .from('tasks')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
    if (insertedChild?.id) {
      taskIdByNormTitle.set(normalizeTitle(rec.title), insertedChild.id);
    }
  }

  // ---- Apply Standalone Task Upserts ----
  for (const uUpdate of plan.taskOps.upsertToUpdate) {
    const patch = { ...uUpdate.patch };
    if (uUpdate.parentTitle) {
      patch.parent_task_id = taskIdByNormTitle.get(normalizeTitle(uUpdate.parentTitle)) || patch.parent_task_id;
    }
    if (uUpdate.milestoneTitle || isPlannedPlaceholderId(patch.milestone_id)) {
      const realMid = resolveLiveMilestoneId(uUpdate.milestoneTitle, patch.milestone_id);
      if (realMid) patch.milestone_id = realMid;
      else if (isPlannedPlaceholderId(patch.milestone_id)) delete patch.milestone_id;
    }
    const { error } = await supabase
      .from('tasks')
      .update(patch)
      .eq('id', uUpdate.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const uInsert of plan.taskOps.upsertToInsert) {
    const rec = { ...uInsert.payload };
    if (uInsert.parentTitle) {
      rec.parent_task_id = taskIdByNormTitle.get(normalizeTitle(uInsert.parentTitle)) || null;
    }
    if (uInsert.milestoneTitle || isPlannedPlaceholderId(rec.milestone_id)) {
      rec.milestone_id = resolveLiveMilestoneId(uInsert.milestoneTitle, rec.milestone_id);
    }
    const { data: insertedTask, error } = await supabase
      .from('tasks')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
    if (insertedTask?.id) {
      taskIdByNormTitle.set(normalizeTitle(rec.title), insertedTask.id);
    }
  }

  // ---- Apply Curriculum Categories, Curricula, Topics & Resources ----
  const categoryIdByNormTitle = new Map();
  for (const c of existingData.curriculum_categories) {
    if (c.id && c.title) categoryIdByNormTitle.set(normalizeTitle(c.title), c.id);
  }

  for (const item of plan.categoryOps.toUpdate) {
    const { error } = await supabase
      .from('curriculum_categories')
      .update(item.patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const record of plan.categoryOps.toInsert) {
    const { data: inserted, error } = await supabase
      .from('curriculum_categories')
      .insert(record)
      .select()
      .single();
    if (error) throw error;
    if (inserted?.id) {
      categoryIdByNormTitle.set(normalizeTitle(record.title), inserted.id);
    }
  }

  const curriculumIdByNormTitle = new Map();
  for (const c of existingData.curricula) {
    if (c.id && c.title) curriculumIdByNormTitle.set(normalizeTitle(c.title), c.id);
  }

  function resolveLiveCategoryId(categoryTitle, candidateId) {
    if (categoryTitle) {
      const id = categoryIdByNormTitle.get(normalizeTitle(categoryTitle));
      if (id) return id;
    }
    if (candidateId && !isPlannedPlaceholderId(candidateId)) return candidateId;
    return null;
  }

  for (const item of plan.curriculumOps.toUpdate) {
    const patch = { ...item.patch };
    if (item.categoryTitle || isPlannedPlaceholderId(patch.category_id)) {
      const realCatId = resolveLiveCategoryId(item.categoryTitle, patch.category_id);
      if (realCatId) patch.category_id = realCatId;
    }
    const { error } = await supabase
      .from('curricula')
      .update(patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const item of plan.curriculumOps.toInsert) {
    const rec = { ...item.payload };
    const realCatId = resolveLiveCategoryId(item.categoryTitle, rec.category_id);
    if (realCatId) rec.category_id = realCatId;
    else if (isPlannedPlaceholderId(rec.category_id)) delete rec.category_id;
    const { data: inserted, error } = await supabase
      .from('curricula')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
    if (inserted?.id) {
      curriculumIdByNormTitle.set(normalizeTitle(rec.title), inserted.id);
    }
  }

  function resolveLiveCurriculumId(curriculumTitle, candidateId) {
    if (curriculumTitle) {
      const id = curriculumIdByNormTitle.get(normalizeTitle(curriculumTitle));
      if (id) return id;
    }
    if (candidateId && !isPlannedPlaceholderId(candidateId)) return candidateId;
    return null;
  }

  for (const item of plan.topicOps.toUpdate) {
    const patch = { ...item.patch };
    if (item.curriculumTitle || isPlannedPlaceholderId(patch.curriculum_id)) {
      const realCurrId = resolveLiveCurriculumId(item.curriculumTitle, patch.curriculum_id);
      if (realCurrId) patch.curriculum_id = realCurrId;
    }
    const { error } = await supabase
      .from('curriculum_topics')
      .update(patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const item of plan.topicOps.toInsert) {
    const rec = { ...item.payload };
    const realCurrId = resolveLiveCurriculumId(item.curriculumTitle, rec.curriculum_id);
    if (realCurrId) rec.curriculum_id = realCurrId;
    else if (isPlannedPlaceholderId(rec.curriculum_id)) delete rec.curriculum_id;
    const { error } = await supabase
      .from('curriculum_topics')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
  }

  for (const item of plan.resourceOps.toUpdate) {
    const patch = { ...item.patch };
    if (item.curriculumTitle || isPlannedPlaceholderId(patch.curriculum_id)) {
      const realCurrId = resolveLiveCurriculumId(item.curriculumTitle, patch.curriculum_id);
      if (realCurrId) patch.curriculum_id = realCurrId;
    }
    const { error } = await supabase
      .from('curriculum_resources')
      .update(patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const item of plan.resourceOps.toInsert) {
    const rec = { ...item.payload };
    const realCurrId = resolveLiveCurriculumId(item.curriculumTitle, rec.curriculum_id);
    if (realCurrId) rec.curriculum_id = realCurrId;
    else if (isPlannedPlaceholderId(rec.curriculum_id)) delete rec.curriculum_id;
    const { error } = await supabase
      .from('curriculum_resources')
      .insert(rec)
      .select()
      .single();
    if (error) throw error;
  }

  // ---- Apply Goals ----
  for (const item of plan.goalOps.toUpdate) {
    const { error } = await supabase
      .from('goals')
      .update(item.patch)
      .eq('id', item.id)
      .eq('user_id', uid);
    if (error) throw error;
  }

  for (const record of plan.goalOps.toInsert) {
    const { error } = await supabase
      .from('goals')
      .insert(record)
      .select()
      .single();
    if (error) throw error;
  }

  console.log('[db_upsert] Live synchronization completed successfully.');
  return {
    isDryRun: false,
    realParentIdByKey,
    milestoneIdByNormTitle,
    curriculumIdByNormTitle,
    plan
  };
}

function readInputPayload(args) {
  if (args.useStdin) {
    const raw = fs.readFileSync(0, 'utf8');
    return JSON.parse(raw);
  }
  if (args.filePath) {
    const resolved = path.resolve(process.cwd(), args.filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Payload file not found: ${resolved}`);
    }
    return JSON.parse(fs.readFileSync(resolved, 'utf8'));
  }
  throw new Error('Specify --file <payload.json> or --stdin.');
}

const isDirectExecution = process.argv[1] && (
  process.argv[1] === fileURLToPath(import.meta.url) ||
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
);

if (isDirectExecution) {
  const args = parseUpsertArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      'Usage: node scripts/db_upsert.js [options]',
      '  --file <path>          Path to declarative JSON payload',
      '  --stdin                Read declarative JSON payload from stdin',
      '  --dry-run              Preview planned mutations without writing to Supabase',
      '  --today YYYY-MM-DD     Reference date for density enforcement (default: today)',
      '  --skip-density-check   Bypass >3 primary tasks/day abort check (default: false)'
    ].join('\n'));
    process.exit(0);
  }

  try {
    const payload = readInputPayload(args);
    executeDbUpsert(payload, null, {
      dryRun: args.dryRun,
      today: args.today,
      skipDensityCheck: args.skipDensityCheck
    }).catch(err => {
      console.error('[db_upsert] Failed:', err.message || err);
      process.exit(1);
    });
  } catch (err) {
    console.error('[db_upsert] Failed:', err.message || err);
    process.exit(1);
  }
}
