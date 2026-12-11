#!/usr/bin/env node
/**
 * Polaris 14-Day Workload & Rhythm Snapshot Script
 *
 * Computes the 14-day calendar-aware workload map, Two-Mode Hyperfocus state
 * (hyperfocus | maintenance | recovery), burst streak, and life-pillar balance,
 * then upserts today's row into public.workload_snapshots.
 *
 * Security:
 * - Loads env via ./lib/env_loader.js
 * - Never logs GCAL_ICS_URLS or any secret values
 * - Always filters Supabase queries by locked user_id
 *
 * Usage:
 *   node scripts/rate_workload.js [YYYY-MM-DD]
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import './lib/env_loader.js';
import { createClient } from '@supabase/supabase-js';
import { computeWorkload14Days } from '../src/lib/workloadRhythm.js';
import { parseRecentProgressRows, scrubDashes } from './lib/audit_rubric.js';

function unfoldIcalLines(icsText) {
  return String(icsText || '').replace(/\r?\n[ \t]/g, '');
}

function unescapeIcalText(text) {
  return String(text || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * Parses an iCal DTSTART or DTEND value (with optional TZID/VALUE=DATE params) into ISO UTC.
 */
export function parseIcalTimestamp(rawValue, paramsStr = '') {
  const val = String(rawValue || '').trim();
  const paramsUpper = String(paramsStr || '').toUpperCase();

  const dateOnlyMatch = val.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnlyMatch || paramsUpper.includes('VALUE=DATE')) {
    const m = val.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const dateStr = `${m[1]}-${m[2]}-${m[3]}`;
    return {
      iso: `${dateStr}T00:00:00.000Z`,
      dateStr,
      isAllDay: true
    };
  }

  const utcMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (utcMatch) {
    const iso = `${utcMatch[1]}-${utcMatch[2]}-${utcMatch[3]}T${utcMatch[4]}:${utcMatch[5]}:${utcMatch[6]}.000Z`;
    return {
      iso,
      dateStr: `${utcMatch[1]}-${utcMatch[2]}-${utcMatch[3]}`,
      isAllDay: false
    };
  }

  const localMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/);
  if (localMatch) {
    const dateStr = `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}`;
    const timeStr = `${localMatch[4]}:${localMatch[5]}:${localMatch[6]}`;
    // Default floating/IST timestamps to +05:30 unless UTC specified
    const offset = paramsUpper.includes('UTC') ? 'Z' : '+05:30';
    const dt = new Date(`${dateStr}T${timeStr}${offset}`);
    if (Number.isNaN(dt.getTime())) return null;
    return {
      iso: dt.toISOString(),
      dateStr,
      isAllDay: false
    };
  }

  return null;
}

/**
 * Parses VEVENT entries from an iCal (.ics) feed within [rangeStartDateStr, rangeEndDateStr].
 */
export function parseIcalEvents(icsText, rangeStartDateStr, rangeEndDateStr, sourceTag = 'ical') {
  if (!icsText || typeof icsText !== 'string') return [];

  const unfolded = unfoldIcalLines(icsText);
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let current = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (trimmed === 'END:VEVENT') {
      if (current && current.start && current.status !== 'CANCELLED') {
        let end = current.end;
        if (!end) {
          const startDt = new Date(current.start.iso);
          const fallbackMs = current.start.isAllDay ? 86400000 : 30 * 60000;
          const endDt = new Date(startDt.getTime() + fallbackMs);
          end = {
            iso: endDt.toISOString(),
            dateStr: endDt.toISOString().slice(0, 10),
            isAllDay: current.start.isAllDay
          };
        }

        const overlapsRange = (!rangeStartDateStr || end.dateStr >= rangeStartDateStr)
          && (!rangeEndDateStr || current.start.dateStr <= rangeEndDateStr);

        if (overlapsRange) {
          const transparency = current.transp === 'TRANSPARENT' ? 'transparent' : 'opaque';
          events.push({
            gcal_event_id: current.uid || null,
            summary: scrubDashes(current.summary || 'Busy'),
            start_time: current.start.iso,
            end_time: end.iso,
            is_all_day: Boolean(current.start.isAllDay),
            location: current.location || null,
            source: sourceTag,
            status: 'confirmed',
            transparency,
            raw_payload: {
              transparency,
              calendar_name: sourceTag
            }
          });
        }
      }
      current = null;
      continue;
    }

    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;

    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const semiIdx = left.indexOf(';');
    const propName = (semiIdx >= 0 ? left.slice(0, semiIdx) : left).trim().toUpperCase();
    const paramsStr = semiIdx >= 0 ? left.slice(semiIdx + 1) : '';

    if (propName === 'DTSTART') {
      current.start = parseIcalTimestamp(value, paramsStr);
    } else if (propName === 'DTEND') {
      current.end = parseIcalTimestamp(value, paramsStr);
    } else if (propName === 'SUMMARY') {
      current.summary = unescapeIcalText(value);
    } else if (propName === 'TRANSP') {
      current.transp = value.trim().toUpperCase();
    } else if (propName === 'STATUS') {
      current.status = value.trim().toUpperCase();
    } else if (propName === 'UID') {
      current.uid = value.trim();
    } else if (propName === 'LOCATION') {
      current.location = unescapeIcalText(value);
    }
  }

  return events;
}

/**
 * Merges iCal events with Supabase calendar_events fallback, deduplicating by gcal_event_id or start+summary.
 */
export function mergeCalendarEvents(dbEvents = [], icalEvents = []) {
  const merged = [];
  const seenKeys = new Set();

  const makeKey = ev => {
    if (ev.gcal_event_id) return `id:${ev.gcal_event_id}`;
    return `sig:${ev.start_time || ''}|${String(ev.summary || '').toLowerCase().trim()}`;
  };

  for (const ev of [...icalEvents, ...dbEvents]) {
    if (!ev || !ev.start_time || !ev.end_time) continue;
    const key = makeKey(ev);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(ev);
  }

  return merged;
}

/**
 * Reads latest Rubric v2 D1-D5 scores and flags from docs/PROGRESS.md and docs/task_audit_report.md.
 */
export function extractLatestAuditSnapshot(progressContent = '', reportContent = '') {
  const recentRows = parseRecentProgressRows(progressContent, 1);
  const latest = recentRows.length > 0 ? recentRows[recentRows.length - 1] : null;

  const rubricScores = latest
    ? {
        date: latest.date,
        scored_day: latest.scoredDay,
        d1: latest.d1,
        d2: latest.d2,
        d3: latest.d3,
        d4: latest.d4,
        d5: latest.d5
      }
    : {};

  const activeFlags = [];
  if (reportContent && typeof reportContent === 'string') {
    const flagsBlockMatch = reportContent.match(/### Flags:\r?\n([\s\S]*?)(?=\r?\n### |\r?\n---|\r?\n## |$)/i);
    if (flagsBlockMatch) {
      for (const line of flagsBlockMatch[1].split(/\r?\n/)) {
        const cleaned = line.replace(/^-\s+/, '').trim();
        if (cleaned) activeFlags.push(scrubDashes(cleaned));
      }
    }
  }

  if (activeFlags.length === 0 && progressContent) {
    const flagsLineMatch = progressContent.match(/-\s+\*\*Flags\*\*:\s*(.+)/i);
    if (flagsLineMatch && flagsLineMatch[1].trim().toLowerCase() !== 'none') {
      for (const part of flagsLineMatch[1].split(',')) {
        const cleaned = part.trim();
        if (cleaned) activeFlags.push(scrubDashes(cleaned));
      }
    }
  }

  return { rubricScores, activeFlags };
}

/**
 * Builds the exact row payload for public.workload_snapshots upsert.
 */
export function buildWorkloadSnapshotRow({
  userId,
  snapshotDate,
  workloadResult,
  rubricScores = {},
  activeFlags = [],
  calendarSummary = {}
}) {
  const days = Array.isArray(workloadResult?.days) ? workloadResult.days : [];
  const todayDay = days.find(d => d.date === snapshotDate) || days[0] || {};

  return {
    user_id: userId,
    snapshot_date: snapshotDate,
    day_mode: workloadResult?.todayMode || todayDay.mode || 'hyperfocus',
    burst_streak: Number(workloadResult?.burstStreak) || 0,
    available_focus_minutes: Number(todayDay.freeMinutes) || 0,
    scheduled_load_minutes: Number(todayDay.scheduledMinutes) || 0,
    pressure_ratio: Number(todayDay.pressureRatio) || 0,
    rubric_scores: rubricScores,
    active_flags: activeFlags,
    days_14: days,
    pillar_balance: workloadResult?.pillarBalance || {},
    calendar_summary: calendarSummary,
    updated_at: new Date().toISOString()
  };
}

async function fetchPrivateIcalFeeds(rawUrlsEnv, rangeStart, rangeEnd) {
  if (!rawUrlsEnv || typeof rawUrlsEnv !== 'string') {
    return { events: [], feedCount: 0 };
  }

  const urls = rawUrlsEnv.split(',').map(u => u.trim()).filter(Boolean);
  if (urls.length === 0) {
    return { events: [], feedCount: 0 };
  }

  const allEvents = [];
  for (let i = 0; i < urls.length; i++) {
    const feedIndex = i + 1;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(urls[i], { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) {
        console.warn(`[rate_workload] iCal feed #${feedIndex} returned HTTP ${res.status}; falling back to calendar_events.`);
        continue;
      }
      const icsText = await res.text();
      const parsed = parseIcalEvents(icsText, rangeStart, rangeEnd, `ical_${feedIndex}`);
      allEvents.push(...parsed);
    } catch {
      clearTimeout(timeoutId);
      console.warn(`[rate_workload] iCal feed #${feedIndex} fetch failed; falling back to calendar_events.`);
    }
  }

  return { events: allEvents, feedCount: urls.length };
}

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('ERROR: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment');
    process.exit(1);
  }

  const lockPath = path.join(process.cwd(), '.user_id_lock');
  if (!fs.existsSync(lockPath)) {
    console.error('ERROR: Missing .user_id_lock file in project root');
    process.exit(1);
  }
  const userId = fs.readFileSync(lockPath, 'utf8').trim();

  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  const snapshotDate = process.argv[2] || process.env.AUDIT_DATE || localNow.toISOString().split('T')[0];
  const baseDate = new Date(`${snapshotDate}T00:00:00Z`);
  const fourteenDaysAgo = new Date(baseDate.getTime() - 14 * 86400000).toISOString().split('T')[0];
  const fourteenDaysAhead = new Date(baseDate.getTime() + 14 * 86400000).toISOString().split('T')[0];

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false }
  });

  console.log(`[rate_workload] Computing 14-day workload snapshot for ${snapshotDate}...`);

  const [tasksRes, milestonesRes, calRes, dayStateRes, pomoRes] = await Promise.all([
    supabase
      .from('tasks')
      .select('id, title, notes, deadline, quadrant, status, mental_load, estimated_minutes, time_estimate_minutes, parent_task_id, milestone_id, completion_dates, category, created_at')
      .eq('user_id', userId),
    supabase
      .from('milestones')
      .select('id, title, deadline, status, note, created_at')
      .eq('user_id', userId),
    supabase
      .from('calendar_events')
      .select('id, gcal_event_id, summary, description, start_time, end_time, is_all_day, location, source, status, raw_payload')
      .eq('user_id', userId)
      .gte('end_time', `${snapshotDate}T00:00:00Z`)
      .lte('start_time', `${fourteenDaysAhead}T23:59:59Z`),
    supabase
      .from('day_state')
      .select('id, day, energy_tier, unwell')
      .eq('user_id', userId)
      .gte('day', snapshotDate)
      .lte('day', fourteenDaysAhead),
    supabase
      .from('pomodoro_logs')
      .select('id, date, duration_minutes, node_id, label, created_at')
      .eq('user_id', userId)
      .gte('date', fourteenDaysAgo)
  ]);

  if (tasksRes.error) {
    console.error('[rate_workload] Failed to query tasks:', tasksRes.error.message);
    process.exit(1);
  }
  if (milestonesRes.error) {
    console.error('[rate_workload] Failed to query milestones:', milestonesRes.error.message);
    process.exit(1);
  }

  const dbEvents = calRes.data || [];
  const { events: icalEvents, feedCount } = await fetchPrivateIcalFeeds(
    process.env.GCAL_ICS_URLS,
    snapshotDate,
    fourteenDaysAhead
  );
  const mergedEvents = mergeCalendarEvents(dbEvents, icalEvents);

  const progressPath = path.join(process.cwd(), 'docs', 'PROGRESS.md');
  const reportPath = path.join(process.cwd(), 'docs', 'task_audit_report.md');
  const progressContent = fs.existsSync(progressPath) ? fs.readFileSync(progressPath, 'utf8') : '';
  const reportContent = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : '';
  const { rubricScores, activeFlags } = extractLatestAuditSnapshot(progressContent, reportContent);

  const workloadResult = computeWorkload14Days({
    startDateStr: snapshotDate,
    tasks: tasksRes.data || [],
    milestones: milestonesRes.data || [],
    calendarEvents: mergedEvents,
    dayStates: dayStateRes.data || [],
    pomodoroLogs: pomoRes.data || [],
    rubricFlags: activeFlags
  });

  const todayDay = (workloadResult.days || []).find(d => d.date === snapshotDate) || workloadResult.days?.[0] || {};
  const calendarSummary = {
    total_events: mergedEvents.length,
    db_events_count: dbEvents.length,
    ical_events_count: icalEvents.length,
    ical_feeds_count: feedCount,
    today_free_minutes: Number(todayDay.freeMinutes) || 0,
    today_longest_window_min: Number(todayDay.longestWindowMin) || 0
  };

  const snapshotRow = buildWorkloadSnapshotRow({
    userId,
    snapshotDate,
    workloadResult,
    rubricScores,
    activeFlags,
    calendarSummary
  });

  const { error: upsertErr } = await supabase
    .from('workload_snapshots')
    .upsert(snapshotRow, { onConflict: 'user_id,snapshot_date' });

  if (upsertErr) {
    console.error('[rate_workload] Failed to upsert workload_snapshots:', upsertErr.message);
    process.exit(1);
  }

  console.log(
    `[rate_workload] Upserted workload_snapshots for ${snapshotDate}: mode=${snapshotRow.day_mode}, burst_streak=${snapshotRow.burst_streak}, free=${snapshotRow.available_focus_minutes}m, load=${snapshotRow.scheduled_load_minutes}m, ratio=${snapshotRow.pressure_ratio}`
  );
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMainModule) {
  main().catch(err => {
    console.error('[rate_workload] Fatal error:', err.message || err);
    process.exit(1);
  });
}
