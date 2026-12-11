/**
 * Workload & Rhythm Domain Engine (Pure ESM, shared by Node scripts & React UI)
 *
 * Computes calendar-aware free windows (IST UTC+05:30), burst streaks,
 * two-mode day states (hyperfocus / maintenance / recovery), life-pillar
 * balance, and 14-day workload pressure maps.
 */

const IST_OFFSET_MIN = 330;
const IST_OFFSET_MS = IST_OFFSET_MIN * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_WAKING_WINDOW = Object.freeze({
  startHour: 8.5,
  endHour: 22,
  entryBufferMin: 25,
  exitBufferMin: 20
});

const PILLAR_KEYS = ['masters', 'research', 'income', 'health', 'other'];

const PILLAR_KEYWORD_RULES = [
  {
    pillar: 'masters',
    pattern: /\b(masters?|msc|grad\s*school|ielts|sop|lor|recommendation|reference\s*letter|transcript|moi|application|scholarship|admission|portfolio|visa|gre|toefl|cv|resume|university)\b/i
  },
  {
    pillar: 'research',
    pattern: /\b(research|paper|fyp|dab|emc|emi|lisn|simulink|agri|survey|advisor|faculty|ieee|manuscript|experiment|thesis|publication|literature|simulation|power\s*electronics)\b/i
  },
  {
    pillar: 'income',
    pattern: /\b(income|freelance|client|job|intern|internship|salary|upwork|fiverr|contract|invoice|payment|earning|gig|stipend|consult)\b/i
  },
  {
    pillar: 'health',
    pattern: /\b(health|workout|gym|run|sleep|meal|nutrition|protein|water|supplement|doctor|dentist|therapy|meditation|walk|yoga|exercise|rest|recovery)\b/i
  }
];

const CATEGORY_PILLAR_MAP = {
  masters: 'masters',
  applications: 'masters',
  ielts: 'masters',
  portfolio: 'masters',
  research: 'research',
  fyp: 'research',
  academic: 'research',
  study: 'research',
  income: 'income',
  career: 'income',
  internship: 'income',
  work: 'income',
  freelance: 'income',
  health: 'health',
  fitness: 'health',
  wellness: 'health',
  nutrition: 'health'
};

/**
 * Formats an epoch timestamp (ms) into YYYY-MM-DD in IST (UTC+05:30).
 */
export function toISTDateStr(input) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const ms = typeof input === 'number' ? input : Date.parse(input);
  if (Number.isNaN(ms)) return '';
  const istDate = new Date(ms + IST_OFFSET_MS);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's YYYY-MM-DD string in IST (UTC+05:30).
 */
export function getTodayIST(nowMs = Date.now()) {
  return toISTDateStr(nowMs);
}

/**
 * Adds deltaDays to a YYYY-MM-DD date string and returns YYYY-MM-DD.
 */
export function addDaysToDateStr(dateStr, deltaDays) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) return '';
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const utcMs = Date.UTC(y, m, d) + deltaDays * MS_PER_DAY;
  const dt = new Date(utcMs);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Computes the UTC epoch ms corresponding to 00:00:00 IST on dateStr.
 */
function getISTDayStartUtcMs(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) return NaN;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  return Date.UTC(y, m, d, 0, 0, 0, 0) - IST_OFFSET_MS;
}

function matchPillarFromText(text) {
  if (!text || typeof text !== 'string') return null;
  for (const rule of PILLAR_KEYWORD_RULES) {
    if (rule.pattern.test(text)) {
      return rule.pillar;
    }
  }
  return null;
}

/**
 * Classifies a task into one of 5 life pillars:
 * 'masters' | 'research' | 'income' | 'health' | 'other'
 * Precedence: linked milestone title -> task title/notes -> category fallback.
 */
export function classifyPillar(task, milestonesById = {}) {
  if (!task || typeof task !== 'object') return 'other';

  let milestoneTitle = '';
  if (task.milestone_id && milestonesById) {
    const milestone =
      milestonesById instanceof Map
        ? milestonesById.get(task.milestone_id)
        : milestonesById[task.milestone_id];
    if (milestone && typeof milestone.title === 'string') {
      milestoneTitle = milestone.title;
    }
  }

  const fromMilestone = matchPillarFromText(milestoneTitle);
  if (fromMilestone) return fromMilestone;

  const taskText = `${task.title || ''} ${task.notes || ''}`.trim();
  const fromTaskText = matchPillarFromText(taskText);
  if (fromTaskText) return fromTaskText;

  const categoryLower = String(task.category || '').trim().toLowerCase();
  if (categoryLower) {
    if (CATEGORY_PILLAR_MAP[categoryLower]) {
      return CATEGORY_PILLAR_MAP[categoryLower];
    }
    const fromCategoryText = matchPillarFromText(categoryLower);
    if (fromCategoryText) return fromCategoryText;
  }

  return 'other';
}

function isExcludedCalendarEvent(event, excludedLower) {
  if (!event || typeof event !== 'object') return true;
  if (event.is_all_day === true) return true;
  if (String(event.status || '').toLowerCase() === 'cancelled') return true;

  const transparency = String(
    event.transparency || event.raw_payload?.transparency || ''
  ).toLowerCase();
  if (transparency === 'transparent') return true;

  if (!excludedLower || excludedLower.length === 0) return false;

  const calName = String(event.raw_payload?.calendar_name || '').trim().toLowerCase();
  if (calName && excludedLower.some(ex => calName === ex || calName.includes(ex))) {
    return true;
  }

  const locationStr = String(event.location || '').trim();
  const tagMatch = /^\[([^\]]+)\]/.exec(locationStr);
  if (tagMatch) {
    const tagLower = tagMatch[1].trim().toLowerCase();
    if (excludedLower.some(ex => tagLower === ex || tagLower.includes(ex))) {
      return true;
    }
  }

  return false;
}

/**
 * Computes free focus windows on a given local IST date (YYYY-MM-DD),
 * converting UTC calendar_events to IST minutes-from-midnight, expanding busy
 * intervals by entry/exit buffers, merging overlaps, and clamping to the
 * waking window.
 */
export function computeDayFreeWindows({
  dateStr,
  calendarEvents = [],
  focusStartHour = DEFAULT_WAKING_WINDOW.startHour,
  focusEndHour = DEFAULT_WAKING_WINDOW.endHour,
  entryBufferMin = DEFAULT_WAKING_WINDOW.entryBufferMin,
  exitBufferMin = DEFAULT_WAKING_WINDOW.exitBufferMin,
  excludedCalendarNames = ['polaris']
} = {}) {
  const windowStartMin = Math.round(Number(focusStartHour) * 60);
  const windowEndMin = Math.round(Number(focusEndHour) * 60);
  const dayStartUtcMs = getISTDayStartUtcMs(dateStr);

  if (
    Number.isNaN(dayStartUtcMs) ||
    !Number.isFinite(windowStartMin) ||
    !Number.isFinite(windowEndMin) ||
    windowEndMin <= windowStartMin
  ) {
    return { freeMinutes: 0, busyMinutes: 0, windows: [], longestWindowMin: 0 };
  }

  const entryBuf = Math.max(0, Number(entryBufferMin) || 0);
  const exitBuf = Math.max(0, Number(exitBufferMin) || 0);
  const excludedLower = (Array.isArray(excludedCalendarNames) ? excludedCalendarNames : [])
    .map(name => String(name || '').trim().toLowerCase())
    .filter(Boolean);

  const busyIntervals = [];

  for (const ev of Array.isArray(calendarEvents) ? calendarEvents : []) {
    if (isExcludedCalendarEvent(ev, excludedLower)) continue;
    if (!ev.start_time || !ev.end_time) continue;

    const startMs = Date.parse(ev.start_time);
    const endMs = Date.parse(ev.end_time);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) continue;

    const rawStartMin = (startMs - dayStartUtcMs) / 60000;
    const rawEndMin = (endMs - dayStartUtcMs) / 60000;

    const clampedStart = Math.max(windowStartMin, Math.round(rawStartMin - entryBuf));
    const clampedEnd = Math.min(windowEndMin, Math.round(rawEndMin + exitBuf));

    if (clampedEnd > clampedStart) {
      busyIntervals.push({ startMin: clampedStart, endMin: clampedEnd });
    }
  }

  busyIntervals.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const mergedBusy = [];
  for (const interval of busyIntervals) {
    const last = mergedBusy[mergedBusy.length - 1];
    if (!last || interval.startMin > last.endMin) {
      mergedBusy.push({ startMin: interval.startMin, endMin: interval.endMin });
    } else if (interval.endMin > last.endMin) {
      last.endMin = interval.endMin;
    }
  }

  const windows = [];
  let cursor = windowStartMin;
  for (const busy of mergedBusy) {
    if (busy.startMin > cursor) {
      windows.push({
        startMin: cursor,
        endMin: busy.startMin,
        durationMin: busy.startMin - cursor
      });
    }
    if (busy.endMin > cursor) {
      cursor = busy.endMin;
    }
  }
  if (cursor < windowEndMin) {
    windows.push({
      startMin: cursor,
      endMin: windowEndMin,
      durationMin: windowEndMin - cursor
    });
  }

  const busyMinutes = mergedBusy.reduce((sum, b) => sum + (b.endMin - b.startMin), 0);
  const freeMinutes = windows.reduce((sum, w) => sum + w.durationMin, 0);
  const longestWindowMin = windows.reduce((max, w) => Math.max(max, w.durationMin), 0);

  return {
    freeMinutes,
    busyMinutes,
    windows,
    longestWindowMin
  };
}

function getTaskCompletionDates(task) {
  const dates = new Set();
  if (Array.isArray(task.completion_dates)) {
    for (const d of task.completion_dates) {
      const normalized = toISTDateStr(d);
      if (normalized) dates.add(normalized);
    }
  }
  if (task.completed_at) {
    const normalized = toISTDateStr(task.completed_at);
    if (normalized) dates.add(normalized);
  }
  if (dates.size === 0 && task.status === 'done' && task.deadline) {
    const normalized = toISTDateStr(task.deadline);
    if (normalized) dates.add(normalized);
  }
  return dates;
}

function hasOverloadOrOutputFlag(rubricFlags) {
  if (!Array.isArray(rubricFlags)) return false;
  return rubricFlags.some(flag => {
    const text =
      typeof flag === 'string'
        ? flag
        : String(flag?.flag || flag?.type || flag?.label || flag?.message || '');
    return /overload|output\s*at\s*cost/i.test(text);
  });
}

/**
 * Counts consecutive prior heavy days and determines the day's operating mode:
 * 'hyperfocus' | 'maintenance' | 'recovery'.
 * Heavy day criteria: capped pomodoro_logs (max 120m/session) >= 150m OR a
 * completed high mental_load task. Ignores io_logs to avoid double-counting.
 */
export function computeBurstAndMode({
  todayStr,
  pomodoroLogs = [],
  completedTasks = [],
  dayStateRow = null,
  rubricFlags = []
} = {}) {
  const targetDay = toISTDateStr(todayStr) || getTodayIST();

  const pomodoroByDate = new Map();
  for (const log of Array.isArray(pomodoroLogs) ? pomodoroLogs : []) {
    if (!log) continue;
    const logDate = toISTDateStr(log.date || log.created_at);
    if (!logDate || logDate >= targetDay) continue;
    const rawMin = Number(log.duration_minutes) || 0;
    const cappedMin = Math.min(120, Math.max(0, rawMin));
    pomodoroByDate.set(logDate, (pomodoroByDate.get(logDate) || 0) + cappedMin);
  }

  const highLoadCompletionDates = new Set();
  for (const task of Array.isArray(completedTasks) ? completedTasks : []) {
    if (!task) continue;
    if (String(task.mental_load || '').toLowerCase() !== 'high') continue;
    for (const d of getTaskCompletionDates(task)) {
      if (d < targetDay) {
        highLoadCompletionDates.add(d);
      }
    }
  }

  let burstStreak = 0;
  for (let offset = 1; offset <= 30; offset++) {
    const checkDate = addDaysToDateStr(targetDay, -offset);
    if (!checkDate) break;
    const pomoMinutes = pomodoroByDate.get(checkDate) || 0;
    const hasHighLoadTask = highLoadCompletionDates.has(checkDate);
    if (pomoMinutes >= 150 || hasHighLoadTask) {
      burstStreak += 1;
    } else {
      break;
    }
  }

  const energyLower = String(dayStateRow?.energy_tier || '').trim().toLowerCase();
  const isUnwell = dayStateRow?.unwell === true || energyLower === 'unwell';
  const isLowEnergy = energyLower === 'low';
  const hasFlag = hasOverloadOrOutputFlag(rubricFlags);

  if (isUnwell) {
    return {
      dayMode: 'recovery',
      burstStreak,
      reason: 'Marked unwell in day state; recovery mode active.'
    };
  }

  if (isLowEnergy) {
    return {
      dayMode: 'maintenance',
      burstStreak,
      reason: 'Low energy tier reported; maintenance mode active.'
    };
  }

  if (burstStreak >= 2) {
    return {
      dayMode: 'maintenance',
      burstStreak,
      reason: `Burst streak of ${burstStreak} consecutive heavy days; maintenance mode active.`
    };
  }

  if (hasFlag) {
    return {
      dayMode: 'maintenance',
      burstStreak,
      reason: 'Active Overload or Output at cost rubric flag; maintenance mode active.'
    };
  }

  return {
    dayMode: 'hyperfocus',
    burstStreak,
    reason: 'Normal capacity and energy; hyperfocus mode available.'
  };
}

function getTaskMinutes(task) {
  const raw = task?.estimated_minutes ?? task?.time_estimate_minutes ?? 30;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 30;
}

function isEligibleScheduledTask(task) {
  if (!task || typeof task !== 'object') return false;
  if (task.completed === true || task.archived === true) return false;
  const statusLower = String(task.status || 'inbox').trim().toLowerCase();
  if (['done', 'completed', 'parked', 'archived', 'cancelled'].includes(statusLower)) {
    return false;
  }
  return ['inbox', 'active', 'in_progress', 'scheduled'].includes(statusLower);
}

/**
 * Computes a 14-day calendar-aware workload and rhythm map starting at startDateStr.
 */
export function computeWorkload14Days({
  startDateStr,
  tasks = [],
  milestones = [],
  calendarEvents = [],
  dayStates = [],
  pomodoroLogs = [],
  rubricFlags = [],
  options = {}
} = {}) {
  const start = toISTDateStr(startDateStr) || getTodayIST();

  const milestonesById = {};
  for (const m of Array.isArray(milestones) ? milestones : []) {
    if (m && m.id) milestonesById[m.id] = m;
  }

  const dayStatesByDay = {};
  for (const ds of Array.isArray(dayStates) ? dayStates : []) {
    const key = toISTDateStr(ds?.day);
    if (key) dayStatesByDay[key] = ds;
  }

  const allTasks = Array.isArray(tasks) ? tasks : [];
  const completedTasks = allTasks.filter(
    t => t && (String(t.status || '').toLowerCase() === 'done' || t.completed === true)
  );
  const eligibleTasks = allTasks.filter(isEligibleScheduledTask);

  const todayBurst = computeBurstAndMode({
    todayStr: start,
    pomodoroLogs,
    completedTasks,
    dayStateRow: dayStatesByDay[start] || null,
    rubricFlags
  });

  const tasksByDate = new Map();
  let unestimatedCount = 0;

  for (const task of eligibleTasks) {
    if (task.estimated_minutes == null && task.time_estimate_minutes == null) {
      unestimatedCount += 1;
    }
    const deadlineStr = toISTDateStr(task.deadline);
    if (!deadlineStr) continue;
    if (!tasksByDate.has(deadlineStr)) {
      tasksByDate.set(deadlineStr, []);
    }
    tasksByDate.get(deadlineStr).push(task);
  }

  const pillarBalance = {};
  for (const p of PILLAR_KEYS) {
    pillarBalance[p] = { count: 0, minutes: 0, pct: 0 };
  }

  const days = [];
  let totalFreeMinutes = 0;
  let totalBusyMinutes = 0;
  let totalScheduledMinutes = 0;
  let totalTasks14d = 0;
  let overloadedDays = 0;
  let heavyDays = 0;
  let balancedDays = 0;
  let lightDays = 0;
  let recoveryDays = 0;
  const hasFlag = hasOverloadOrOutputFlag(rubricFlags);

  for (let i = 0; i < 14; i++) {
    const date = addDaysToDateStr(start, i);
    const dayState = dayStatesByDay[date] || null;
    const energyLower = String(dayState?.energy_tier || '').trim().toLowerCase();

    let mode = 'hyperfocus';
    if (i === 0) {
      mode = todayBurst.dayMode;
    } else if (dayState?.unwell === true || energyLower === 'unwell') {
      mode = 'recovery';
    } else if (energyLower === 'low') {
      mode = 'maintenance';
    } else if (i === 1 && (todayBurst.burstStreak >= 2 || hasFlag)) {
      mode = 'maintenance';
    }

    const windowInfo = computeDayFreeWindows({
      dateStr: date,
      calendarEvents,
      ...options
    });

    const dayTasks = tasksByDate.get(date) || [];
    let scheduledMinutes = 0;
    let heavyCount = 0;
    let lowCount = 0;

    for (const task of dayTasks) {
      const mins = getTaskMinutes(task);
      scheduledMinutes += mins;

      const loadLower = String(task.mental_load || '').trim().toLowerCase();
      if (loadLower === 'high') heavyCount += 1;
      else if (loadLower === 'low') lowCount += 1;

      const pillar = classifyPillar(task, milestonesById);
      pillarBalance[pillar].count += 1;
      pillarBalance[pillar].minutes += mins;
      totalTasks14d += 1;
    }

    const pressureRatio =
      windowInfo.freeMinutes > 0
        ? Math.round((scheduledMinutes / windowInfo.freeMinutes) * 100) / 100
        : scheduledMinutes > 0
          ? 9.99
          : 0;

    const overloadReasons = [];
    if (mode === 'recovery' && scheduledMinutes > 0) {
      overloadReasons.push('Recovery day has scheduled tasks');
    }
    if (heavyCount > 1) {
      overloadReasons.push(`${heavyCount} high-load tasks scheduled (max 1 recommended)`);
    }
    if (pressureRatio > 1.0) {
      overloadReasons.push(
        `Scheduled ${scheduledMinutes}m exceeds ${windowInfo.freeMinutes}m free window`
      );
    }
    if (mode === 'maintenance' && scheduledMinutes > 150) {
      overloadReasons.push(`Maintenance day exceeds 150m cap (${scheduledMinutes}m)`);
    }

    let status = 'light';
    if (mode === 'recovery') {
      status = 'recovery';
      recoveryDays += 1;
    } else if (overloadReasons.length > 0) {
      status = 'overloaded';
      overloadedDays += 1;
    } else if (pressureRatio >= 0.75 || heavyCount === 1) {
      status = 'heavy';
      heavyDays += 1;
    } else if (pressureRatio >= 0.35 || scheduledMinutes > 0) {
      status = 'balanced';
      balancedDays += 1;
    } else {
      status = 'light';
      lightDays += 1;
    }

    totalFreeMinutes += windowInfo.freeMinutes;
    totalBusyMinutes += windowInfo.busyMinutes;
    totalScheduledMinutes += scheduledMinutes;

    days.push({
      date,
      mode,
      freeMinutes: windowInfo.freeMinutes,
      busyMinutes: windowInfo.busyMinutes,
      longestWindowMin: windowInfo.longestWindowMin,
      scheduledMinutes,
      heavyCount,
      lowCount,
      taskCount: dayTasks.length,
      pressureRatio,
      status,
      overloadReasons
    });
  }

  for (const p of PILLAR_KEYS) {
    pillarBalance[p].pct =
      totalScheduledMinutes > 0
        ? Math.round((pillarBalance[p].minutes / totalScheduledMinutes) * 100)
        : 0;
  }

  const avgPressureRatio =
    days.length > 0
      ? Math.round(
          (days.reduce((sum, d) => sum + d.pressureRatio, 0) / days.length) * 100
        ) / 100
      : 0;

  return {
    startDate: start,
    todayMode: todayBurst.dayMode,
    burstStreak: todayBurst.burstStreak,
    modeReason: todayBurst.reason,
    days,
    pillarBalance,
    summary: {
      totalFreeMinutes,
      totalBusyMinutes,
      totalScheduledMinutes,
      avgPressureRatio,
      overloadedDays,
      heavyDays,
      balancedDays,
      lightDays,
      recoveryDays,
      unestimatedCount,
      totalTasks14d
    }
  };
}
