// Rolling 10-Day Reality Blueprint Generator
// Strict constraint: Single primary focus per day cap active

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const outY = dt.getUTCFullYear();
  const outM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const outD = String(dt.getUTCDate()).padStart(2, '0');
  return `${outY}-${outM}-${outD}`;
}

export function formatBlueprintDate(dateStr, { includeYear = false } = {}) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = WEEKDAYS[dt.getUTCDay()];
  const month = MONTHS[dt.getUTCMonth()];
  const dayNum = dt.getUTCDate();
  if (includeYear) {
    return `${weekday} ${month} ${dayNum}, ${dt.getUTCFullYear()}`;
  }
  return `${weekday} ${month} ${dayNum}`;
}

const BLUEPRINT_TEMPLATE = [
  {
    offset: 0,
    tag: 'TODAY',
    tagColor: 'amber',
    reality: 'Orientation, planning & single-priority lock',
    primaryFocus: 'Define core technical objective for the sprint and clear top blocker (60-90 min)',
    secondaryFocus: 'Inbox triage, light movement, early wind-down',
    milestone: null,
  },
  {
    offset: 1,
    tag: 'DEEP WORK',
    tagColor: 'sky',
    reality: 'Deep Work Block 1',
    primaryFocus: 'Focused implementation or literature synthesis block (2-3 uninterrupted hours)',
    secondaryFocus: 'Hydration, short walk, evening notes review',
    milestone: null,
  },
  {
    offset: 2,
    tag: 'MILESTONE',
    tagColor: 'rose',
    reality: 'Checkpoint 1: Core Deliverable',
    primaryFocus: 'Complete and verify first sprint deliverable or prototype milestone',
    secondaryFocus: 'Post-checkpoint decompression, light stretching',
    milestone: 'Sprint Checkpoint 1',
  },
  {
    offset: 3,
    tag: 'STUDY DAY',
    tagColor: 'sky',
    reality: 'Research & Technical Study',
    primaryFocus: 'Study core domain theory, annotate papers, or drill problem sets (2 hours)',
    secondaryFocus: 'Organize workspace notes, nutritious dinner, rest',
    milestone: null,
  },
  {
    offset: 4,
    tag: 'DEEP WORK',
    tagColor: 'sky',
    reality: 'Deep Work Block 2',
    primaryFocus: 'Build, simulate, or draft primary engineering artifact (2-3 hours)',
    secondaryFocus: 'Check weekly priorities, step outside for sunlight',
    milestone: null,
  },
  {
    offset: 5,
    tag: 'MILESTONE',
    tagColor: 'rose',
    reality: 'Mid-Sprint Demo & Review',
    primaryFocus: 'Run verification tests, advisor update, or portfolio draft review',
    secondaryFocus: 'Celebrate mid-sprint momentum, screen-free evening',
    milestone: 'Mid-Sprint Review',
  },
  {
    offset: 6,
    tag: 'RECOVERY',
    tagColor: 'purple',
    reality: 'Post-Intensity Recovery Buffer',
    primaryFocus: 'Sacred downtime and mental reset (zero heavy primary obligations)',
    secondaryFocus: 'Rest, creative hobby, family or friend catch-up',
    milestone: null,
  },
  {
    offset: 7,
    tag: 'STUDY DAY',
    tagColor: 'sky',
    reality: 'System Calibration & Refinement',
    primaryFocus: 'Refine edge cases, update documentation, and prep final milestone tasks',
    secondaryFocus: 'Light walk, consistent sleep schedule',
    milestone: null,
  },
  {
    offset: 8,
    tag: 'REVIEW',
    tagColor: 'emerald',
    reality: 'Pre-Ship Polish & QA',
    primaryFocus: 'Final review of calculations, code, or manuscript formatting before freeze',
    secondaryFocus: 'Prep deliverables, rest early before final milestone',
    milestone: 'Pre-Ship QA',
  },
  {
    offset: 9,
    tag: 'MILESTONE',
    tagColor: 'rose',
    reality: 'Sprint Wrap & Ship Day',
    primaryFocus: 'Ship final sprint deliverable and archive retrospective notes',
    secondaryFocus: 'Full post-sprint recovery and horizon reset',
    milestone: 'Sprint Wrap & Ship',
  },
];

export function generateBlueprintSchedule(anchorDate = getLocalDateStr()) {
  const safeAnchor = anchorDate || getLocalDateStr();
  return BLUEPRINT_TEMPLATE.map((entry) => {
    const id = addDaysToDateStr(safeAnchor, entry.offset);
    return {
      id,
      date: formatBlueprintDate(id),
      isToday: entry.offset === 0,
      tag: entry.tag,
      tagColor: entry.tagColor,
      reality: entry.reality,
      primaryFocus: entry.primaryFocus,
      secondaryFocus: entry.secondaryFocus,
      milestone: entry.milestone,
    };
  });
}

export function generateBlueprintCountdowns(anchorDate = getLocalDateStr()) {
  const safeAnchor = anchorDate || getLocalDateStr();
  return [
    { label: 'Sprint Checkpoint 1', date: addDaysToDateStr(safeAnchor, 2), type: 'milestone' },
    { label: 'Mid-Sprint Review', date: addDaysToDateStr(safeAnchor, 5), type: 'milestone' },
    { label: 'Recovery Buffer', date: addDaysToDateStr(safeAnchor, 6), type: 'recovery' },
    { label: 'Pre-Ship QA', date: addDaysToDateStr(safeAnchor, 8), type: 'review' },
    { label: 'Sprint Wrap & Ship', date: addDaysToDateStr(safeAnchor, 9), type: 'milestone' },
  ];
}

export const BLUEPRINT_SCHEDULE = generateBlueprintSchedule();
export const BLUEPRINT_COUNTDOWNS = generateBlueprintCountdowns();

export function calculateDaysRemaining(targetDateStr, baseDateStr = null) {
  const [tY, tM, tD] = targetDateStr.split('-').map(Number);
  const target = new Date(Date.UTC(tY, tM - 1, tD));

  const effectiveBase = baseDateStr || getLocalDateStr();
  const [bY, bM, bD] = effectiveBase.split('-').map(Number);
  const base = new Date(Date.UTC(bY, bM - 1, bD));

  const diffDays = Math.round((target.getTime() - base.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays;
}
