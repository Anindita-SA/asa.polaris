/**
 * Polaris Daily Audit - Rubric v2 Deterministic Scoring, Prompting, Validation & Rendering Engine
 *
 * Implements the frozen Rubric v2 specification in .agents/skills/polaris-daily-audit/SKILL.md
 * and resources/audit_template.md. Zero em/en dashes, zero composite scores, zero letter grades.
 */

export const SUSTAINABILITY_FLAG = 'Sustainability partly measured: no sleep, mood or workout data.';

export const DEFAULT_STRATEGY_SUMMARY = [
  'P0 (Critical Path): Time-sensitive graduate application portals, faculty supervisor outreach, primary thesis/research manuscripts, and portfolio deliverables.',
  'P1 (Secondary / Slow-Burn): Longer-horizon engineering builds, technical skill tracks, secondary scholarships, and exploratory career/income initiatives.',
  'P2 (Maintenance): Routine career/admin coordination and recurring upkeep.',
  'P3 (Satisficing Academic): Maintain solid coursework standing without cannibalizing P0 applications or research papers; during active exam crunch freeze, prioritize exam prep (non-academic only if P0 expiring within 48h).'
].join('\n');

const FORBIDDEN_ACTION_WORDS = /\b(consider|maybe|think about|try to)\b/gi;

/**
 * Replaces em dashes (\u2014) and en dashes (\u2013) with " - ".
 */
export function scrubDashes(text) {
  if (text === null || text === undefined) return '';
  return String(text).replace(/[^\S\r\n]*[\u2014\u2013][^\S\r\n]*/g, ' - ');
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function getStatusLabel(score, max) {
  const pct = max > 0 ? score / max : 0;
  if (pct >= 0.8) return 'Good';
  if (pct >= 0.55) return 'Fair';
  if (pct >= 0.3) return 'Poor';
  return 'Critical';
}

function scoreD1(auditData) {
  const focus = auditData?.focus || {};
  const outcomes = auditData?.outcomes || {};
  const nutrition = auditData?.nutrition || {};
  const halve = Boolean(auditData?.exam_context?.halve_effort_bands);

  const focusMinutes = Number(focus.scored_day_minutes) || 0;
  const sessionsCount = Number(focus.sessions_count) || 0;
  const completionsCount = Number(outcomes.scored_day_completions_count ?? (outcomes.scored_day_completions?.length || 0)) || 0;
  const winsCount = Number(outcomes.scored_day_wins_count ?? (outcomes.scored_day_wins?.length || 0)) || 0;
  const weightedPoints = Number(outcomes.weighted_points) || 0;
  const hasOtherSignals = completionsCount > 0 || winsCount > 0 || Boolean(nutrition.logged_scored_day);

  let effortScore = 0;
  let effortUnlogged = false;

  if (sessionsCount === 0 && focusMinutes === 0 && hasOtherSignals) {
    effortScore = 6;
    effortUnlogged = true;
  } else {
    const factor = halve ? 0.5 : 1;
    if (focusMinutes >= 180 * factor) {
      if (focusMinutes >= 240 * factor) effortScore = 12;
      else if (focusMinutes >= 210 * factor) effortScore = 11;
      else effortScore = 10;
    } else if (focusMinutes >= 120 * factor) {
      if (focusMinutes >= 160 * factor) effortScore = 9;
      else if (focusMinutes >= 140 * factor) effortScore = 8;
      else effortScore = 7;
    } else if (focusMinutes >= 60 * factor) {
      if (focusMinutes >= 100 * factor) effortScore = 6;
      else if (focusMinutes >= 80 * factor) effortScore = 5;
      else effortScore = 4;
    } else {
      if (focusMinutes >= 40 * factor) effortScore = 3;
      else if (focusMinutes >= 20 * factor) effortScore = 2;
      else if (focusMinutes > 0) effortScore = 1;
      else effortScore = 0;
    }
  }

  let outcomesScore = 0;
  if (weightedPoints >= 8) {
    outcomesScore = weightedPoints >= 10 ? 8 : 7;
  } else if (weightedPoints >= 5) {
    outcomesScore = weightedPoints >= 6 ? 6 : 5;
  } else if (weightedPoints >= 2) {
    outcomesScore = weightedPoints >= 3 ? 4 : 3;
  } else {
    outcomesScore = weightedPoints >= 1 ? 2 : 0;
  }

  const score = effortScore + outcomesScore;
  const status = getStatusLabel(score, 20);
  const effortNote = effortUnlogged ? 'unlogged midpoint, 0 min focus' : `${focusMinutes} min focus${halve ? ', exam 0.5x bands' : ''}`;
  const metricsSummary = `Effort ${effortScore}/12 (${effortNote}), outcomes ${outcomesScore}/8 (${completionsCount} done, ${winsCount} wins, ${weightedPoints} pts)`;

  return {
    score,
    max: 20,
    status,
    metricsSummary,
    effortScore,
    outcomesScore,
    effortUnlogged
  };
}

function scoreMilestoneEntry(m) {
  const ratio = Number(m.ratio) || 0;
  const daysLeft = Number(m.days_left);
  const remMin = Number(m.remaining_estimated_minutes) || 0;
  const comp14d = Number(m.completed_14d_minutes) || 0;

  let score;
  if (ratio >= 1.0) {
    score = clamp(Math.round(21 + Math.min(1, (ratio - 1.0) / 0.5) * 4), 21, 25);
  } else if (ratio >= 0.6) {
    score = clamp(Math.round(16 + ((ratio - 0.6) / 0.39) * 4), 16, 20);
  } else if (ratio >= 0.3) {
    score = clamp(Math.round(9 + ((ratio - 0.3) / 0.29) * 6), 9, 15);
  } else if (ratio === 0) {
    score = 4;
  } else {
    score = clamp(Math.round((ratio / 0.29) * 8), 1, 8);
  }

  // Critical cap: milestone within 24h with critical work unstarted
  if (Number.isFinite(daysLeft) && daysLeft <= 1 && remMin > 0 && comp14d === 0) {
    score = Math.min(score, 8);
  }

  // Poor cap: milestone within 3 days with over 50% work remaining
  const totalWindowWork = remMin + comp14d;
  if (Number.isFinite(daysLeft) && daysLeft <= 3 && totalWindowWork > 0 && (remMin / totalWindowWork) > 0.5) {
    score = Math.min(score, 15);
  }

  return score;
}

function scoreD2(auditData) {
  const allMilestones = Array.isArray(auditData?.milestone_pace) ? auditData.milestone_pace : [];
  if (allMilestones.length === 0) {
    return {
      score: 15,
      max: 25,
      status: getStatusLabel(15, 25),
      metricsSummary: 'No active milestones in next 90 days (baseline 15/25)',
      worstMilestone: null,
      allTargetUnplanned: false,
      hasNoPlan: false,
      hasNoEstimates: false
    };
  }

  const hasNoPlan = allMilestones.some(m => m.plan_status === 'no_plan');
  const hasNoEstimates = allMilestones.some(m => m.plan_status === 'no_estimates');

  const p0 = allMilestones.filter(m => m.priority === 'P0');
  const p1 = allMilestones.filter(m => m.priority === 'P1');
  const targetPool = p0.length > 0 ? p0 : (p1.length > 0 ? p1 : allMilestones);
  const poolLabel = p0.length > 0 ? 'P0' : (p1.length > 0 ? 'P1' : 'Active');

  const planned = targetPool.filter(m => m.plan_status !== 'no_plan' && m.plan_status !== 'no_estimates');

  if (planned.length === 0) {
    return {
      score: 12,
      max: 25,
      status: getStatusLabel(12, 25),
      metricsSummary: `All ${targetPool.length} ${poolLabel} milestones unplanned (no_plan/no_estimates); neutral midpoint 12/25`,
      worstMilestone: targetPool[0] || null,
      allTargetUnplanned: true,
      hasNoPlan,
      hasNoEstimates
    };
  }

  let worst = planned[0];
  let worstScore = scoreMilestoneEntry(planned[0]);
  for (let i = 1; i < planned.length; i++) {
    const candidate = planned[i];
    const s = scoreMilestoneEntry(candidate);
    if (s < worstScore || (s === worstScore && (Number(candidate.ratio) || 0) < (Number(worst.ratio) || 0))) {
      worst = candidate;
      worstScore = s;
    }
  }

  const ratioStr = (Number(worst.ratio) || 0).toFixed(1);
  const status = getStatusLabel(worstScore, 25);
  const metricsSummary = `Worst ${poolLabel} ratio ${ratioStr} (${scrubDashes(worst.title)}, ${worst.remaining_estimated_minutes}m left, ${worst.days_left}d)`;

  return {
    score: worstScore,
    max: 25,
    status,
    metricsSummary,
    worstMilestone: worst,
    allTargetUnplanned: false,
    hasNoPlan,
    hasNoEstimates
  };
}

function isAcademicText(text) {
  return /\b(exam|ct1|ct2|endsem|midterm|quiz|assignment|coursework|nptel|syllabus|study|lecture|lab|economics|academic)\b/i.test(text || '');
}

function scoreD3(auditData) {
  const examCtx = auditData?.exam_context || {};
  const nearest = examCtx.nearest_exam || null;
  const overdue = auditData?.tasks?.overdue || [];
  const completions = auditData?.outcomes?.scored_day_completions || [];

  const inCrunch = Boolean(nearest && typeof nearest.days_away === 'number' && nearest.days_away <= 7 && nearest.days_away >= -1);

  if (!inCrunch) {
    const overdueAcademic = overdue.filter(t => t.category === 'curriculum' || isAcademicText(t.title));
    let score = 15;
    let metricsSummary = 'Off-season active (no exam within 7 days); coursework admin cleared.';
    if (overdueAcademic.length > 0) {
      score = Math.max(10, 15 - overdueAcademic.length * 2);
      metricsSummary = `Off-season; ${overdueAcademic.length} overdue academic task(s) pending clearance.`;
    }
    return {
      score,
      max: 20,
      status: getStatusLabel(score, 20),
      metricsSummary,
      inCrunch: false
    };
  }

  const academicDone = completions.filter(t => t.category === 'curriculum' || isAcademicText(t.title));
  const highNonAcademicDone = completions.filter(t => t.mental_load === 'high' && t.category !== 'curriculum' && !isAcademicText(t.title));

  let score = 15;
  let metricsSummary = `Crunch active (${scrubDashes(nearest.title)} in ${nearest.days_away}d); freeze respected.`;

  if (highNonAcademicDone.length > 0 && academicDone.length === 0 && nearest.days_away <= 3) {
    score = 5;
    metricsSummary = `Crunch freeze violated: ${highNonAcademicDone.length} high-load non-academic task(s) with 0 exam prep (${nearest.days_away}d to ${scrubDashes(nearest.title)}).`;
  } else if (academicDone.length > 0 && highNonAcademicDone.length === 0) {
    score = 18;
    metricsSummary = `Crunch freeze complied (${academicDone.length} exam prep completion(s), ${nearest.days_away}d to ${scrubDashes(nearest.title)}).`;
  } else if (nearest.days_away <= 2 && academicDone.length === 0 && (auditData?.focus?.scored_day_minutes || 0) < 30) {
    score = 9;
    metricsSummary = `Exam in ${nearest.days_away}d (${scrubDashes(nearest.title)}) with minimal prep logged.`;
  }

  return {
    score,
    max: 20,
    status: getStatusLabel(score, 20),
    metricsSummary,
    inCrunch: true
  };
}

function scoreD4(auditData) {
  const nutrition = auditData?.nutrition || {};
  const targetG = Number(nutrition.protein_target_g) || 66.0;
  const floorG = Number(nutrition.protein_floor_g) || 51.0;
  const mealCount = Number(nutrition.scored_day_meal_count) || 0;
  const proteinG = Number(nutrition.scored_day_protein) || 0;
  const blackoutDays = Number(nutrition.blackout_days) || 0;
  const logged = Boolean(nutrition.logged_scored_day) && mealCount > 0;

  if (!logged) {
    const deduction = Math.min(4, Math.max(0, blackoutDays - 2));
    const score = Math.max(0, 8 - deduction);
    return {
      score,
      max: 15,
      status: getStatusLabel(score, 15),
      metricsSummary: `Unlogged scored day (midpoint 8 minus ${deduction} blackout penalty; ${blackoutDays} blackout day(s)).`,
      unlogged: true
    };
  }

  let score;
  let note;
  if (proteinG < 0.4 * targetG && mealCount < 2) {
    score = proteinG <= 0 ? 1 : 3;
    note = 'below 40% target and under 2 meals';
  } else if (proteinG < floorG || mealCount < 3) {
    if (proteinG >= floorG) {
      score = 7;
      note = `fewer than 3 meals (${mealCount})`;
    } else {
      score = clamp(Math.round(4 + (proteinG / Math.max(1, floorG)) * 3), 4, 7);
      note = `protein below ${floorG}g floor`;
    }
  } else if (proteinG >= targetG && mealCount >= 3) {
    score = clamp(Math.round(12 + Math.min(1, (proteinG - targetG) / Math.max(1, targetG * 0.3)) * 3), 12, 15);
    note = `full day at/above ${targetG}g target`;
  } else {
    score = clamp(Math.round(8 + ((proteinG - floorG) / Math.max(1, targetG - floorG)) * 3), 8, 11);
    note = `at/above ${floorG}g floor, below ${targetG}g target`;
  }

  return {
    score,
    max: 15,
    status: getStatusLabel(score, 15),
    metricsSummary: `${mealCount} meals (${proteinG}g protein vs ${targetG}g target, ${floorG}g floor); ${note}.`,
    unlogged: false
  };
}

function scoreD5(auditData) {
  const capacity = auditData?.capacity || {};
  const tasks = auditData?.tasks || {};
  const outreach = auditData?.outreach || {};

  const ratio14d = Number(capacity.ratio_14d) || 0;
  const unestPct = Number(capacity.unestimated_pct) || 0;
  const overdueCount = Number(tasks.overdue_count) || 0;
  const leakingCount = Number(tasks.inbox_leaking_count) || 0;
  const sentInPast7d = Boolean(outreach.sent_in_past_7d);
  const frozenOver7d = Boolean(outreach.frozen_over_7d);

  // 1. Capacity ratio (10 pts)
  let capPts;
  if (ratio14d < 0.8) {
    capPts = ratio14d < 0.5 ? 10 : 9;
  } else if (ratio14d <= 1.2) {
    capPts = clamp(Math.round(8 - ((ratio14d - 0.8) / 0.4) * 3), 5, 8);
  } else {
    capPts = clamp(Math.round(4 - Math.min(1, (ratio14d - 1.2) / 0.8) * 4), 0, 4);
  }

  const unestimatedCapped = unestPct > 40;
  if (unestimatedCapped) {
    capPts = Math.min(capPts, 6);
  }

  // 2. True overdue (4 pts)
  let overduePts;
  if (overdueCount <= 4) overduePts = 4;
  else if (overdueCount <= 14) overduePts = overdueCount <= 9 ? 3 : 2;
  else overduePts = overdueCount <= 20 ? 1 : 0;

  // 3. Inbox leakage (3 pts)
  let leakagePts;
  if (leakingCount < 5) leakagePts = 3;
  else if (leakingCount <= 15) leakagePts = leakingCount <= 10 ? 2 : 1;
  else leakagePts = 0;

  // 4. Outreach (3 pts)
  let outreachPts;
  if (sentInPast7d) outreachPts = 3;
  else if (frozenOver7d) outreachPts = 1;
  else outreachPts = 2;

  const score = capPts + overduePts + leakagePts + outreachPts;
  const capTag = unestimatedCapped ? `, ${unestPct}% unestimated cap at 6` : '';
  const metricsSummary = `Capacity ${ratio14d.toFixed(2)} (${capPts}/10${capTag}), ${overdueCount} overdue (${overduePts}/4), ${leakingCount} leaking (${leakagePts}/3), outreach (${outreachPts}/3).`;

  return {
    score,
    max: 20,
    status: getStatusLabel(score, 20),
    metricsSummary,
    unestimatedCapped,
    capacityOverload: ratio14d > 1.2
  };
}

/**
 * Deterministically computes Rubric v2 dimension scores and flags (no composite, no grade).
 */
export function computeRubricScores(auditData) {
  const d1 = scoreD1(auditData);
  const d2 = scoreD2(auditData);
  const d3 = scoreD3(auditData);
  const d4 = scoreD4(auditData);
  const d5 = scoreD5(auditData);

  const outputAtCost = (d1.status === 'Fair' || d1.status === 'Good') && (d4.status === 'Poor' || d4.status === 'Critical');
  const focusMinutes = Number(auditData?.focus?.scored_day_minutes) || 0;
  const streak = Number(auditData?.focus?.days_over_240_streak) || 0;
  const overload = focusMinutes > 300 || streak >= 3;
  const unlogged = d1.effortUnlogged || d4.unlogged;
  const unestimated = d5.unestimatedCapped || d2.hasNoEstimates;
  const unplanned = d2.allTargetUnplanned || d2.hasNoPlan;

  const flags = [SUSTAINABILITY_FLAG];

  if (outputAtCost) {
    flags.push(`Output at cost: D1 is ${d1.status} while D4 Nourishment is ${d4.status}; lower tomorrow primaries to max 1 High load and <=150 min.`);
  }
  if (overload) {
    flags.push(`Overload: ${focusMinutes}m focus (${streak}d >=240m streak); lower tomorrow primaries to max 1 High load and <=150 min.`);
  }
  if (unlogged) {
    const parts = [];
    if (d1.effortUnlogged) parts.push('focus timer');
    if (d4.unlogged) parts.push('nutrition');
    flags.push(`Unlogged: ${parts.join(' and ')} missing for scored day, scored at neutral midpoint.`);
  }
  if (unestimated) {
    flags.push(`Unestimated: ${auditData?.capacity?.unestimated_pct || 0}% of 14d tasks or milestone tasks lack time estimates.`);
  }
  if (unplanned) {
    flags.push(`Unplanned: ${d2.allTargetUnplanned ? 'all target P0/P1 milestones' : 'some milestones'} lack planned tasks or estimates.`);
  }

  const rawWarnings = Array.isArray(auditData?.warnings) ? auditData.warnings : [];
  for (const w of rawWarnings) {
    if (w && String(w).trim()) {
      flags.push(`Warning: ${scrubDashes(String(w).trim())}`);
    }
  }

  return {
    dimensions: { d1, d2, d3, d4, d5 },
    flags,
    outputAtCost,
    overload,
    loadCapActive: outputAtCost || overload,
    unlogged,
    unestimated,
    unplanned
  };
}

/**
 * Extracts the last `limit` v2 score rows from docs/PROGRESS.md in chronological order (oldest -> newest).
 */
export function parseRecentProgressRows(progressContent, limit = 5) {
  if (!progressContent || typeof progressContent !== 'string') return [];

  const breakMarker = 'RUBRIC BREAK: v2 starts here';
  const breakIdx = progressContent.indexOf(breakMarker);
  const searchRegion = breakIdx >= 0 ? progressContent.slice(breakIdx) : progressContent;

  const lines = searchRegion.split(/\r?\n/);
  const rowsNewestFirst = [];
  let currentDate = null;

  const headingRegex = /^##\s+(.+?)\s+-\s+Daily Polaris Task Audit Report\b/i;
  const scoresRegex = /Scores\s*\(scored day\s+([^)]+)\)\**\s*:\s*D1\s+(\d+)\/20\s*\|\s*D2\s+(\d+)\/25\s*\|\s*D3\s+(\d+)\/20\s*\|\s*D4\s+(\d+)\/15\s*\|\s*D5\s+(\d+)\/20/i;

  for (const line of lines) {
    const hMatch = line.match(headingRegex);
    if (hMatch) {
      currentDate = scrubDashes(hMatch[1].trim());
      continue;
    }

    const sMatch = line.match(scoresRegex);
    if (sMatch && currentDate) {
      rowsNewestFirst.push({
        date: currentDate,
        scoredDay: sMatch[1].trim(),
        d1: parseInt(sMatch[2], 10),
        d2: parseInt(sMatch[3], 10),
        d3: parseInt(sMatch[4], 10),
        d4: parseInt(sMatch[5], 10),
        d5: parseInt(sMatch[6], 10)
      });
      currentDate = null;
      if (rowsNewestFirst.length >= limit) break;
    }
  }

  return rowsNewestFirst.reverse();
}

/**
 * Determines the Two-Mode Hyperfocus day mode ('hyperfocus' | 'maintenance' | 'recovery')
 * from day_state, burst streak, and Rubric v2 Overload / Output at cost flags.
 */
export function determineDayMode(auditData, rubricResult) {
  const auditDate = auditData?.audit_date;
  const dayStates = Array.isArray(auditData?.day_state) ? auditData.day_state : [];
  const todayState = auditData?.day_state_today || dayStates.find(d => d.day === auditDate) || null;
  const burstStreak = Number(auditData?.rhythm?.burstStreak ?? auditData?.focus?.days_over_240_streak) || 0;

  if (todayState?.unwell || todayState?.energy_tier === 'Unwell') {
    return { dayMode: 'recovery', burstStreak, reason: 'day_state marked Unwell' };
  }
  if (todayState?.energy_tier === 'Low') {
    return { dayMode: 'maintenance', burstStreak, reason: 'day_state energy_tier is Low' };
  }
  if (burstStreak >= 2) {
    return { dayMode: 'maintenance', burstStreak, reason: `burst streak ${burstStreak} >= 2` };
  }
  if (rubricResult?.outputAtCost || rubricResult?.overload || rubricResult?.loadCapActive) {
    return { dayMode: 'maintenance', burstStreak, reason: 'Overload or Output at cost flag active' };
  }
  return { dayMode: 'hyperfocus', burstStreak, reason: 'default hyperfocus capacity' };
}

/**
 * Builds a compact prompt payload under ~3,500 tokens.
 */
export function buildAuditPromptPayload(auditData, rubricResult, strategySummary = DEFAULT_STRATEGY_SUMMARY) {
  const pending = Array.isArray(auditData?.tasks?.pending) ? auditData.tasks.pending : [];
  const overdue = Array.isArray(auditData?.tasks?.overdue) ? auditData.tasks.overdue : [];
  const milestonePace = Array.isArray(auditData?.milestone_pace) ? auditData.milestone_pace : [];

  const mapTask = t => ({
    id: t.id,
    title: scrubDashes(t.title),
    deadline: t.deadline || null,
    quadrant: t.quadrant || null,
    category: t.category || null,
    mental_load: t.mental_load || null,
    estimated_minutes: t.estimated_minutes || t.time_estimate_minutes || null,
    milestone_id: t.milestone_id || null,
    parent_task_id: t.parent_task_id || null
  });

  const lockedSlot1Id = auditData?.locked_slot1_task_id ? String(auditData.locked_slot1_task_id) : null;

  // Sort pending so locked slot 1, overdue, today, milestone-linked, and soonest-deadline tasks come first
  const sortedPending = [...pending].sort((a, b) => {
    const aLocked = lockedSlot1Id && String(a.id) === lockedSlot1Id ? -10000 : 0;
    const bLocked = lockedSlot1Id && String(b.id) === lockedSlot1Id ? -10000 : 0;
    const aScore = aLocked + (a.deadline ? 0 : 1000) + (a.milestone_id ? -10 : 0) + (a.quadrant === 'urgent_important' ? -5 : 0);
    const bScore = bLocked + (b.deadline ? 0 : 1000) + (b.milestone_id ? -10 : 0) + (b.quadrant === 'urgent_important' ? -5 : 0);
    if (aScore !== bScore) return aScore - bScore;
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
    return 0;
  });

  const mappedPending = sortedPending.map(mapTask);
  const mappedOverdue = overdue.map(t => ({
    id: t.id,
    title: scrubDashes(t.title),
    deadline: t.deadline || null,
    quadrant: t.quadrant || null,
    category: t.category || null,
    estimated_minutes: t.estimated_minutes || t.time_estimate_minutes || null
  }));

  const mappedMilestones = milestonePace.map(m => ({
    id: m.id,
    title: scrubDashes(m.title),
    deadline: m.deadline,
    priority: m.priority,
    days_left: m.days_left,
    ratio: m.ratio,
    plan_status: m.plan_status,
    remaining_estimated_minutes: m.remaining_estimated_minutes
  }));

  const dims = rubricResult?.dimensions || {};
  const modeInfo = determineDayMode(auditData, rubricResult);
  const scoredMetrics = {
    audit_date: auditData?.audit_date,
    scored_day: auditData?.scored_day,
    day_mode: modeInfo.dayMode,
    day_mode_reason: modeInfo.reason,
    burst_streak: modeInfo.burstStreak,
    dimensions: {
      d1: { score: dims.d1?.score, max: 20, status: dims.d1?.status, summary: dims.d1?.metricsSummary },
      d2: { score: dims.d2?.score, max: 25, status: dims.d2?.status, summary: dims.d2?.metricsSummary },
      d3: { score: dims.d3?.score, max: 20, status: dims.d3?.status, summary: dims.d3?.metricsSummary },
      d4: { score: dims.d4?.score, max: 15, status: dims.d4?.status, summary: dims.d4?.metricsSummary },
      d5: { score: dims.d5?.score, max: 20, status: dims.d5?.status, summary: dims.d5?.metricsSummary }
    },
    flags: rubricResult?.flags || [],
    load_cap_active: Boolean(rubricResult?.loadCapActive),
    capacity: auditData?.capacity || {},
    focus: auditData?.focus || {},
    nutrition: {
      protein_target_g: auditData?.nutrition?.protein_target_g,
      protein_floor_g: auditData?.nutrition?.protein_floor_g,
      scored_day_meal_count: auditData?.nutrition?.scored_day_meal_count,
      scored_day_protein: auditData?.nutrition?.scored_day_protein,
      blackout_days: auditData?.nutrition?.blackout_days
    },
    exam_context: auditData?.exam_context || {},
    outreach_by_status: auditData?.outreach?.by_status || {},
    density_map: auditData?.tasks?.density_map || {},
    inbox_leaking_count: auditData?.tasks?.inbox_leaking_count || 0,
    locked_slot1_task_id: lockedSlot1Id
  };

  const payload = {
    scored_metrics: scoredMetrics,
    PENDING_TASKS: mappedPending,
    OVERDUE_TASKS: mappedOverdue,
    MILESTONE_PACE: mappedMilestones,
    STRATEGY_RULES: scrubDashes(strategySummary || DEFAULT_STRATEGY_SUMMARY)
  };

  // Enforce ~3,500 token budget (~12,500 chars) by trimming tail of PENDING_TASKS if large
  while (JSON.stringify(payload).length > 12500 && payload.PENDING_TASKS.length > 20) {
    payload.PENDING_TASKS = payload.PENDING_TASKS.slice(0, Math.max(20, Math.floor(payload.PENDING_TASKS.length * 0.8)));
  }

  return payload;
}

/**
 * Returns the approved strategic audit prompt for local Ollama qwen3:4b.
 */
export function buildAuditPrompt(compactPayload) {
  const lockedSlot1Id = compactPayload?.scored_metrics?.locked_slot1_task_id || compactPayload?.locked_slot1_task_id || null;
  const pendingList = Array.isArray(compactPayload?.PENDING_TASKS) ? compactPayload.PENDING_TASKS : [];
  const lockedTask = lockedSlot1Id
    ? pendingList.find(t => String(t.id) === String(lockedSlot1Id))
    : null;
  const lockedRule = lockedTask
    ? `\n   - LOCKED SLOT 1 OVERRIDE: Primary 1 MUST be the locked task id "${lockedTask.id}" ("${scrubDashes(lockedTask.title)}"). Keep Primaries 2 and 3 aligned to the Two-Mode rules above.`
    : '';

  return `You are the Polaris Daily Audit Strategist (Rubric v2).
Analyze the pre-scored metrics and task state below and return ONLY valid JSON matching the required schema.

HARD RULES:
1. NEVER invent tasks. Every Primary MUST come directly from PENDING_TASKS using its exact "id" and "title".
2. Select EXACTLY 3 primaries in "primaries". Never select chores under 10 minutes as a primary.
3. Priority & Two-Mode rules for Primaries:
   - If exam_context.nearest_exam is within 7 days, at least 1 primary MUST be exam prep.
   - P0 items expiring within 48h always claim a slot.
   - Fill remaining slots with PENDING_TASKS that raise the worst Dimension 2 milestone pace ratio (lagging P0/P1 milestones).
   - Check scored_metrics.day_mode:
     * On "hyperfocus" days: Primary 1 MUST be 1 Hyperfocus Anchor (High or Medium load, ~80% of focus budget, e.g. 90-140 min); Primaries 2 and 3 MUST be 2 smaller Low-load tasks (~20% of focus budget, e.g. 15-30 min each). Keep total primary minutes <= 180.
     * On "maintenance" or "recovery" days (burst_streak >= 2, day_state Low/Unwell, or load_cap_active): ALL 3 primaries MUST be Low or Medium maintenance tasks (0 High load), and keep total primary minutes <= 150.${lockedRule}
4. For "diagnoses" (d1..d5): write 1 crisp line each (max 20 words). Start with the key metric, end with the main penalty driver. For d1, preserve component scores (Effort X/12, outcomes Y/8).
5. For "overdue_actions": provide an action for EVERY task in OVERDUE_TASKS. Start each action with an imperative verb (Dispatch, Park, Defer, Consolidate, Execute, Group, Pull forward, Dismiss, Batch), max 15 words. Never use: Consider, Maybe, Think about, Try to.
6. For "quick_wins": pick up to 4 tasks from PENDING_TASKS with estimated_minutes <= 10.
7. For "deferred": list up to 5 tasks deliberately deferred (reason max 10 words). If capacity.ratio_14d > 1.2, name tasks to push out of the 14-day window.
8. For "bottlenecks": list at most 3 structural bottlenecks (1-2 sentences each: milestone/deadline inversions, future date avalanches > 6 tasks, inbox tag leakage).
9. NEVER use em dashes or en dashes anywhere in any string. Use commas, colons, or " - ".
10. In "reasoning" (first field): briefly trace exam crunch, 48h P0 expirations, worst Dimension 2 milestone pace, and load caps (3-5 crisp sentences) BEFORE selecting primaries.

AUDIT DATA PAYLOAD:
${JSON.stringify(compactPayload)}`;
}

/**
 * Strict JSON Schema object for Ollama structured output (`format` parameter).
 */
export function getAuditJsonSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['reasoning', 'diagnoses', 'overdue_actions', 'primaries', 'quick_wins', 'deferred', 'bottlenecks'],
    properties: {
      reasoning: { type: 'string' },
      diagnoses: {
        type: 'object',
        additionalProperties: false,
        required: ['d1', 'd2', 'd3', 'd4', 'd5'],
        properties: {
          d1: { type: 'string' },
          d2: { type: 'string' },
          d3: { type: 'string' },
          d4: { type: 'string' },
          d5: { type: 'string' }
        }
      },
      overdue_actions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'action', 'is_critical'],
          properties: {
            id: { type: 'string' },
            action: { type: 'string' },
            is_critical: { type: 'boolean' }
          }
        }
      },
      primaries: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'title', 'tag', 'minutes', 'load', 'context', 'deliverable'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            tag: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
            minutes: { type: 'integer', minimum: 10, maximum: 180 },
            load: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            context: { type: 'string' },
            deliverable: { type: 'string' }
          }
        }
      },
      quick_wins: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'title', 'minutes'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            minutes: { type: 'integer', minimum: 1, maximum: 15 }
          }
        }
      },
      deferred: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'reason'],
          properties: {
            title: { type: 'string' },
            reason: { type: 'string' }
          }
        }
      },
      bottlenecks: {
        type: 'array',
        maxItems: 3,
        items: { type: 'string' }
      }
    }
  };
}

function normalizeTitle(s) {
  return scrubDashes(String(s || '')).toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizeLoad(load, fallbackLoad) {
  const l = String(load || fallbackLoad || 'Medium').trim().toLowerCase();
  if (l.startsWith('h')) return 'High';
  if (l.startsWith('l')) return 'Low';
  return 'Medium';
}

function normalizeTag(tag, category) {
  const t = String(tag || '').trim().toUpperCase();
  if (['P0', 'P1', 'P2', 'P3'].includes(t)) return t;
  if (category === 'curriculum') return 'P3';
  if (category === 'career') return 'P0';
  return 'P1';
}

function cleanActionVerb(text, fallback = 'Park and reschedule into next open milestone block') {
  let cleaned = scrubDashes(text || '').replace(FORBIDDEN_ACTION_WORDS, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) cleaned = fallback;
  const words = cleaned.split(' ');
  if (words.length > 15) {
    cleaned = words.slice(0, 15).join(' ');
  }
  return cleaned;
}

/**
 * Validates and normalizes LLM JSON output against actual DB tasks and Rubric v2 constraints.
 */
export function validateAndNormalizeLlmOutput(llmJson, auditData, rubricResult) {
  if (!llmJson || typeof llmJson !== 'object') {
    throw new Error('LLM output must be a non-null JSON object.');
  }

  const pending = Array.isArray(auditData?.tasks?.pending) ? auditData.tasks.pending : [];
  const overdue = Array.isArray(auditData?.tasks?.overdue) ? auditData.tasks.overdue : [];
  const dims = rubricResult?.dimensions || {};

  const byId = new Map();
  const byNormTitle = new Map();
  for (const t of pending) {
    if (t.id) byId.set(String(t.id), t);
    if (t.title) byNormTitle.set(normalizeTitle(t.title), t);
  }

  function matchPendingTask(candidate) {
    if (!candidate) return null;
    if (candidate.id && byId.has(String(candidate.id))) {
      return byId.get(String(candidate.id));
    }
    if (candidate.title) {
      const norm = normalizeTitle(candidate.title);
      if (byNormTitle.has(norm)) return byNormTitle.get(norm);
    }
    return null;
  }

  // 1. Validate & match 3 primaries against auditData.tasks.pending
  const rawPrimaries = Array.isArray(llmJson.primaries) ? llmJson.primaries : [];
  const selectedIds = new Set();
  const normalizedPrimaries = [];

  const lockedSlot1Id = auditData?.locked_slot1_task_id ? String(auditData.locked_slot1_task_id) : null;
  const lockedTask = lockedSlot1Id && byId.has(lockedSlot1Id) ? byId.get(lockedSlot1Id) : null;

  if (lockedTask) {
    const llmLocked = rawPrimaries.find(p => {
      const m = matchPendingTask(p);
      return m && String(m.id) === String(lockedTask.id);
    });
    selectedIds.add(lockedTask.id);
    const estMins = parseInt(llmLocked?.minutes, 10) || lockedTask.estimated_minutes || lockedTask.time_estimate_minutes || 60;
    normalizedPrimaries.push({
      id: lockedTask.id,
      title: scrubDashes(lockedTask.title),
      tag: normalizeTag(llmLocked?.tag, lockedTask.category),
      minutes: Math.max(10, Math.min(180, estMins)),
      load: normalizeLoad(llmLocked?.load, lockedTask.mental_load),
      context: scrubDashes(llmLocked?.context || `Locked Slot 1 priority for ${lockedTask.category || 'active'} milestone deliverables.`),
      deliverable: scrubDashes(llmLocked?.deliverable || `Complete concrete progress step for ${lockedTask.title}.`)
    });
  }

  for (const p of rawPrimaries) {
    if (normalizedPrimaries.length >= 3) break;
    const matched = matchPendingTask(p);
    if (!matched || selectedIds.has(matched.id)) continue;

    selectedIds.add(matched.id);
    const estMins = parseInt(p.minutes, 10) || matched.estimated_minutes || matched.time_estimate_minutes || 30;
    normalizedPrimaries.push({
      id: matched.id,
      title: scrubDashes(matched.title),
      tag: normalizeTag(p.tag, matched.category),
      minutes: Math.max(10, Math.min(180, estMins)),
      load: normalizeLoad(p.load, matched.mental_load),
      context: scrubDashes(p.context || `Advances ${matched.category || 'active'} milestone deliverables on the critical path.`),
      deliverable: scrubDashes(p.deliverable || `Complete concrete progress step for ${matched.title}.`)
    });
  }

  // Fill any missing primary slots deterministically from pending tasks
  if (normalizedPrimaries.length < 3 && pending.length > 0) {
    const fallbackCandidates = [...pending]
      .filter(t => !selectedIds.has(t.id))
      .sort((a, b) => {
        const minsA = a.estimated_minutes || a.time_estimate_minutes || 30;
        const minsB = b.estimated_minutes || b.time_estimate_minutes || 30;
        const chorePenaltyA = minsA < 10 ? 100 : 0;
        const chorePenaltyB = minsB < 10 ? 100 : 0;
        const pScoreA = chorePenaltyA + (a.milestone_id ? -20 : 0) + (a.quadrant === 'urgent_important' ? -10 : 0);
        const pScoreB = chorePenaltyB + (b.milestone_id ? -20 : 0) + (b.quadrant === 'urgent_important' ? -10 : 0);
        return pScoreA - pScoreB;
      });

    for (const candidate of fallbackCandidates) {
      if (normalizedPrimaries.length >= 3) break;
      selectedIds.add(candidate.id);
      const mins = candidate.estimated_minutes || candidate.time_estimate_minutes || 30;
      normalizedPrimaries.push({
        id: candidate.id,
        title: scrubDashes(candidate.title),
        tag: normalizeTag(null, candidate.category),
        minutes: Math.max(10, Math.min(180, parseInt(mins, 10) || 30)),
        load: normalizeLoad(null, candidate.mental_load),
        context: scrubDashes(`Selected from pending backlog to maintain milestone pace and clear priority work.`),
        deliverable: scrubDashes(`Finish primary deliverable for ${candidate.title}.`)
      });
    }
  }

  if (normalizedPrimaries.length !== 3) {
    throw new Error(`Expected exactly 3 primaries matched in pending tasks, got ${normalizedPrimaries.length}.`);
  }

  // 2. Enforce Two-Mode Hyperfocus discipline:
  // - Maintenance / Recovery days (burst streak >= 2, day_state Low/Unwell, or Overload/Output at cost):
  //   0 High load primaries (Low/Medium only) and total minutes <= 150.
  // - Hyperfocus days:
  //   Primary 1 = 1 Hyperfocus Anchor (High or Medium load), Primaries 2-3 = 2 Low-load tasks, total <= 180.
  const { dayMode } = determineDayMode(auditData, rubricResult);
  const isMaintenanceOrRecovery = dayMode === 'maintenance' || dayMode === 'recovery' || Boolean(rubricResult?.loadCapActive);

  if (isMaintenanceOrRecovery) {
    for (const p of normalizedPrimaries) {
      if (p.load === 'High') {
        p.load = p.minutes <= 25 ? 'Low' : 'Medium';
      }
    }

    let totalMins = normalizedPrimaries.reduce((sum, p) => sum + p.minutes, 0);
    if (totalMins > 150) {
      const scale = 150 / totalMins;
      for (const p of normalizedPrimaries) {
        p.minutes = Math.max(10, Math.floor(p.minutes * scale));
      }
      // Trim excess 1 minute at a time from largest primary if rounding left > 150
      totalMins = normalizedPrimaries.reduce((sum, p) => sum + p.minutes, 0);
      while (totalMins > 150) {
        const largest = [...normalizedPrimaries].sort((a, b) => b.minutes - a.minutes)[0];
        if (largest.minutes <= 10) break;
        largest.minutes -= 1;
        totalMins -= 1;
      }
    }
  } else {
    // Hyperfocus day: Primary 1 is Anchor (High or Medium), Primaries 2-3 are Low load
    if (normalizedPrimaries[0].load === 'Low' && normalizedPrimaries[0].minutes >= 45) {
      normalizedPrimaries[0].load = 'Medium';
    }
    for (let i = 1; i < normalizedPrimaries.length; i++) {
      normalizedPrimaries[i].load = 'Low';
    }

    let totalMins = normalizedPrimaries.reduce((sum, p) => sum + p.minutes, 0);
    if (totalMins > 180) {
      const scale = 180 / totalMins;
      for (const p of normalizedPrimaries) {
        p.minutes = Math.max(10, Math.floor(p.minutes * scale));
      }
      totalMins = normalizedPrimaries.reduce((sum, p) => sum + p.minutes, 0);
      while (totalMins > 180) {
        const largest = [...normalizedPrimaries].sort((a, b) => b.minutes - a.minutes)[0];
        if (largest.minutes <= 10) break;
        largest.minutes -= 1;
        totalMins -= 1;
      }
    }
  }

  // 3. Diagnoses (fallback to deterministic metricsSummary if missing)
  const rawDiag = llmJson.diagnoses || {};
  const diagnoses = {
    d1: scrubDashes(rawDiag.d1 || dims.d1?.metricsSummary || 'Effort and outcomes scored.'),
    d2: scrubDashes(rawDiag.d2 || dims.d2?.metricsSummary || 'Milestone pace scored.'),
    d3: scrubDashes(rawDiag.d3 || dims.d3?.metricsSummary || 'Academic satisficing scored.'),
    d4: scrubDashes(rawDiag.d4 || dims.d4?.metricsSummary || 'Nourishment scored.'),
    d5: scrubDashes(rawDiag.d5 || dims.d5?.metricsSummary || 'Backlog and admin scored.')
  };

  // 4. Overdue actions: ensure EVERY overdue task has an action
  const rawOverdueActions = Array.isArray(llmJson.overdue_actions) ? llmJson.overdue_actions : [];
  const actionById = new Map();
  for (const oa of rawOverdueActions) {
    if (oa && oa.id) {
      actionById.set(String(oa.id), oa);
    }
  }

  const overdueActions = overdue.map(t => {
    const llmEntry = actionById.get(String(t.id));
    const isCritical = llmEntry && typeof llmEntry.is_critical === 'boolean'
      ? llmEntry.is_critical
      : (t.quadrant === 'urgent_important' || Boolean(t.milestone_id));
    const fallbackAction = isCritical
      ? 'Execute in today slot or pull forward deadline'
      : 'Defer to next week or park in backlog';

    return {
      id: t.id,
      title: scrubDashes(t.title),
      deadline: t.deadline,
      quadrant: t.quadrant || null,
      action: cleanActionVerb(llmEntry?.action, fallbackAction),
      is_critical: isCritical
    };
  });

  // 5. Quick wins (exclude tasks already chosen as primaries)
  const rawQuickWins = Array.isArray(llmJson.quick_wins) ? llmJson.quick_wins : [];
  const quickWins = [];
  const seenQwIds = new Set();
  for (const qw of rawQuickWins) {
    if (quickWins.length >= 4) break;
    const matched = matchPendingTask(qw);
    const title = matched ? matched.title : qw.title;
    if (!title) continue;
    if (matched && (selectedIds.has(matched.id) || seenQwIds.has(matched.id))) continue;
    if (matched) seenQwIds.add(matched.id);
    const mins = Math.max(1, Math.min(10, parseInt(qw.minutes, 10) || matched?.estimated_minutes || 5));
    quickWins.push({
      id: matched ? matched.id : (qw.id || ''),
      title: scrubDashes(title),
      minutes: mins
    });
  }

  // 6. Deferred
  const rawDeferred = Array.isArray(llmJson.deferred) ? llmJson.deferred : [];
  const deferred = rawDeferred
    .filter(d => d && d.title)
    .slice(0, 6)
    .map(d => ({
      title: scrubDashes(d.title),
      reason: scrubDashes(d.reason || 'Deferred outside 14-day primary window')
    }));

  // 7. Bottlenecks (max 3)
  const rawBottlenecks = Array.isArray(llmJson.bottlenecks) ? llmJson.bottlenecks : [];
  const bottlenecks = rawBottlenecks
    .filter(b => b && String(b).trim())
    .slice(0, 3)
    .map(b => scrubDashes(String(b).trim()));

  return {
    diagnoses,
    overdue_actions: overdueActions,
    primaries: normalizedPrimaries,
    quick_wins: quickWins,
    deferred,
    bottlenecks
  };
}

function formatLongDate(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function formatScoredDayLabel(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const monthDay = dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return `${weekday} ${monthDay}`;
}

export function formatShortDate(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function formatQuadrantLabel(quadrant) {
  switch (quadrant) {
    case 'urgent_important': return 'Urgent, Important';
    case 'important_not_urgent': return 'Important, Not Urgent';
    case 'urgent_not_important': return 'Urgent, Not Important';
    case 'neither': return 'Neither';
    default: return 'null';
  }
}

/**
 * Renders the exact 6-section Daily Polaris Task Audit Report matching SKILL.md and audit_template.md.
 */
export function renderAuditReport(auditData, rubricResult, validatedLlm, recentRows = []) {
  const auditDate = auditData.audit_date;
  const scoredDay = auditData.scored_day;
  const dims = rubricResult.dimensions;

  const headerDateLine = formatLongDate(auditDate);
  const scoredDayLabel = formatScoredDayLabel(scoredDay);

  const cap = auditData.capacity || {};
  const capPct = cap.capacity_14d_minutes > 0
    ? Math.round((cap.due_in_14d_minutes / cap.capacity_14d_minutes) * 100)
    : 0;
  const overdueCount = auditData.tasks?.overdue_count || 0;

  const nut = auditData.nutrition || {};
  const nutritionBullet = nut.logged_scored_day && nut.scored_day_meal_count > 0
    ? `${nut.scored_day_meal_count} meals logged (${nut.scored_day_protein}g protein vs ${nut.protein_target_g}g target, ${nut.protein_floor_g}g floor), ${nut.blackout_days} blackout days active`
    : `0 meals logged (unlogged midpoint), ${nut.blackout_days || 0} blackout days active`;

  const worstM = dims.d2.worstMilestone;
  const criticalPathBullet = worstM
    ? `Worst milestone ${scrubDashes(worstM.title)} (${worstM.priority}) at ratio ${(Number(worstM.ratio) || 0).toFixed(1)}, ${worstM.days_left} days left`
    : 'No active milestones in next 90 days';

  const nearestExam = auditData.exam_context?.nearest_exam;
  const academicBullet = nearestExam
    ? `${scrubDashes(nearestExam.title)} in ${nearestExam.days_away} days, crunch freeze ${dims.d3.inCrunch ? 'active' : 'inactive'}`
    : 'Off-season active with no exams within 7 days, crunch freeze inactive';

  const outreach = auditData.outreach?.by_status || { drafted: 0, sent: 0, replied: 0, total: 0 };
  const outreachBullet = `${outreach.drafted || 0} drafted, ${outreach.sent || 0} sent, ${outreach.replied || 0} replied of ${outreach.total || 0} total targets`;

  const unschedCount = auditData.tasks?.inbox_no_deadline_count || 0;
  const leakingCount = auditData.tasks?.inbox_leaking_count || 0;

  // Flags capped at 5 unless warnings require extra visibility
  const allFlags = rubricResult.flags || [SUSTAINABILITY_FLAG];
  const warningFlags = allFlags.filter(f => f.startsWith('Warning:'));
  const nonWarningFlags = allFlags.filter(f => !f.startsWith('Warning:'));
  const maxNonWarn = Math.max(1, 5 - warningFlags.length);
  const displayFlags = [...nonWarningFlags.slice(0, maxNonWarn), ...warningFlags];

  // Trajectory rows (last 5 + Today)
  const trajectoryRows = recentRows.slice(-5).map(r =>
    `| ${scrubDashes(r.date)} | ${r.d1} | ${r.d2} | ${r.d3} | ${r.d4} | ${r.d5} |`
  );
  trajectoryRows.push(`| **Today** | ${dims.d1.score} | ${dims.d2.score} | ${dims.d3.score} | ${dims.d4.score} | ${dims.d5.score} |`);

  // Overdue triage rows
  const overdueRows = (validatedLlm.overdue_actions || []).map(oa => {
    const titleCell = oa.is_critical ? `**${oa.title}**` : oa.title;
    return `| ${titleCell} | ${oa.deadline || 'None'} | ${formatQuadrantLabel(oa.quadrant)} | ${oa.action} |`;
  });
  if (overdueRows.length === 0) {
    overdueRows.push('| None | - | - | Execute today primaries as planned |');
  }

  // Primaries blocks (exact regex contract for deploy_daily_objectives.js)
  const primaryBlocks = validatedLlm.primaries.map((p, idx) => {
    const safeTitle = p.title.replace(/\*/g, '');
    return [
      `${idx + 1}. **Primary ${idx + 1} (${p.tag}): ${safeTitle}** - ${p.minutes} mins | ${p.load} load`,
      `   - Context: ${p.context}`,
      `   - Deliverable: ${p.deliverable}`
    ].join('\n');
  });

  // Quick wins
  const qwLines = validatedLlm.quick_wins.length > 0
    ? validatedLlm.quick_wins.map(qw => `- ${qw.title} (${qw.minutes} min)`)
    : ['- No quick wins under 10 min queued'];

  // Deferred
  const defLines = validatedLlm.deferred.length > 0
    ? validatedLlm.deferred.map(d => `- ${d.title} -> ${d.reason}`)
    : ['- None deferred -> 14-day capacity balanced'];

  // Density map
  const densityMap = auditData.tasks?.density_map || {};
  const dateKeys = Object.keys(densityMap).filter(k => k !== 'NO_DEADLINE').sort();
  const densityLines = dateKeys.map(dateKey => {
    const count = densityMap[dateKey];
    let label = 'SAFE_VOLUME';
    if (dateKey < auditDate) {
      label = count > 5 ? 'OVERDUE: Cluster' : 'Overdue';
    } else if (dateKey === auditDate) {
      label = 'TODAY';
    } else if (count > 10) {
      label = 'CRITICAL BOTTLENECK';
    } else if (count > 5) {
      label = 'BOTTLENECK';
    }
    const noun = count === 1 ? 'task' : 'tasks';
    return `- ${dateKey}: ${count} ${noun}  (${label})`;
  });
  const noDeadlineCount = densityMap.NO_DEADLINE || unschedCount || 0;
  densityLines.push(`- NO_DEADLINE: ${noDeadlineCount} tasks  (${leakingCount} leaking via quadrant tags)`);

  // Bottlenecks
  const bottleneckLines = validatedLlm.bottlenecks.length > 0
    ? validatedLlm.bottlenecks.map(b => `- ${b}`)
    : ['- No critical schedule bottlenecks flagged for this window.'];

  // Milestone countdown sorted ascending by deadline
  const sortedMilestones = [...(auditData.milestone_pace || [])].sort((a, b) =>
    (a.deadline || '').localeCompare(b.deadline || '')
  );
  const milestoneRows = sortedMilestones.map(m => {
    const daysLabel = m.days_left === 0 ? 'today' : (m.days_left === 1 ? 'tomorrow' : `${m.days_left} days`);
    let paceLabel;
    if (m.plan_status === 'no_plan') {
      paceLabel = 'no plan';
    } else if (m.plan_status === 'no_estimates') {
      paceLabel = 'no estimates';
    } else {
      paceLabel = `${(Number(m.ratio) || 0).toFixed(1)} (${(Number(m.actual_pace) || 0).toFixed(1)} of ${(Number(m.required_pace) || 0).toFixed(1)} min/day)`;
    }
    return `| ${m.deadline} | ${scrubDashes(m.title)} | ${m.priority} | ${daysLabel} | ${paceLabel} |`;
  });
  if (milestoneRows.length === 0) {
    milestoneRows.push('| - | No milestones in next 90 days | P2 | - | - |');
  }

  const lines = [
    '# Daily Polaris Task Audit Report',
    `**Date:** ${headerDateLine} (scoring ${scoredDayLabel})`,
    '**Auditor:** Antigravity (Deep Strategic Analysis)',
    '**Mode:** Daily Plan Deployment (3 Primaries Synced) | Rubric v2',
    `**Scores (no composite):** D1 ${dims.d1.score}/20 | D2 ${dims.d2.score}/25 | D3 ${dims.d3.score}/20 | D4 ${dims.d4.score}/15 | D5 ${dims.d5.score}/20`,
    '---',
    '## 1. Executive Summary',
    `- Capacity: ${cap.due_in_14d_minutes || 0} min due in 14 days vs ${cap.capacity_14d_minutes || 2520} min capacity (${capPct}%), ${overdueCount} truly overdue`,
    `- Nutrition: ${nutritionBullet}`,
    `- Critical path: ${criticalPathBullet}`,
    `- Academic: ${academicBullet}`,
    `- Outreach: ${outreachBullet}`,
    `- Inbox hygiene: ${unschedCount} unscheduled total, ${leakingCount} leaking via quadrant tags`,
    '---',
    '## 2. System Alignment & Health Scoring (separate scores)',
    '| Dimension | Max | Score | Status | Diagnosis |',
    '|---|---|---|---|---|',
    `| 1. Yesterday's Effort and Outcomes | 20 | ${dims.d1.score} | ${dims.d1.status} | ${validatedLlm.diagnoses.d1} |`,
    `| 2. Milestone Momentum | 25 | ${dims.d2.score} | ${dims.d2.status} | ${validatedLlm.diagnoses.d2} |`,
    `| 3. Academic Satisficing & Crunch Freeze | 20 | ${dims.d3.score} | ${dims.d3.status} | ${validatedLlm.diagnoses.d3} |`,
    `| 4. Nourishment | 15 | ${dims.d4.score} | ${dims.d4.status} | ${validatedLlm.diagnoses.d4} |`,
    `| 5. Backlog & Admin | 20 | ${dims.d5.score} | ${dims.d5.status} | ${validatedLlm.diagnoses.d5} |`,
    '### Flags:',
    ...displayFlags.map(f => `- ${f}`),
    '### Historical Trajectory (Rubric v2 only):',
    '| Date | D1 | D2 | D3 | D4 | D5 |',
    '|---|---|---|---|---|---|',
    ...trajectoryRows,
    'Earlier audits used Rubric v1 (composite), not comparable.',
    '---',
    `## 3. Overdue Triage (${overdueCount} Tasks)`,
    '| Task Title | Deadline | Quadrant | Action |',
    '|---|---|---|---|',
    ...overdueRows,
    '---',
    `## 4. Today's Directives (${headerDateLine})`,
    '### 3 Primaries:',
    ...primaryBlocks,
    '### Quick Wins (< 10 min each):',
    ...qwLines,
    '### Deliberately Deferred:',
    ...defLines,
    '---',
    '## 5. Deadline Density Map',
    `DENSITY MAP (AS OF ${auditDate}):`,
    ...densityLines,
    '### Structural Bottlenecks:',
    ...bottleneckLines,
    '---',
    '## 6. Milestone Countdown (Next 90 Days)',
    '| Deadline | Milestone | Priority | Days Left | Pace |',
    '|---|---|---|---|---|',
    ...milestoneRows,
    `Outreach: ${outreachBullet}`
  ];

  return scrubDashes(lines.join('\n') + '\n');
}

/**
 * Builds the docs/PROGRESS.md entry matching SKILL.md Step 4.
 */
export function buildProgressEntry(auditData, rubricResult, reportLineCount, deployed = true) {
  const auditDate = auditData.audit_date;
  const scoredDay = auditData.scored_day;
  const dims = rubricResult.dimensions;
  const headingDate = formatShortDate(auditDate);
  const modeLabel = deployed ? 'Rubric v2, Plan Deployment' : 'Rubric v2, Report Only';

  const cap = auditData.capacity || {};
  const nut = auditData.nutrition || {};
  const tasks = auditData.tasks || {};
  const outreach = auditData.outreach?.by_status || {};
  const flagNames = (rubricResult.flags || []).map(f => f.split(':')[0].trim());

  const whatText = `Automated local qwen3:4b Rubric v2 audit scoring ${scoredDay}. Evaluated ${tasks.overdue_count || 0} overdue tasks, ${cap.due_in_14d_minutes || 0}m capacity in 14d (${Math.round((cap.ratio_14d || 0) * 100)}%, ${cap.unestimated_pct || 0}% unestimated), ${nut.scored_day_meal_count || 0} meals (${nut.scored_day_protein || 0}g protein), and ${tasks.inbox_leaking_count || 0} inbox leaking tasks.`;
  const deployNote = deployed ? '3 primaries deployed to daily_plan (0 arbitrary task insertions).' : 'Report-only mode (0 database mutations).';
  const evidenceText = `${tasks.total_pending || 0} pending (${tasks.overdue_count || 0} overdue, ${tasks.today_count || 0} today), ${tasks.total_completed || 0} completed, ${auditData.milestone_count || 0} milestones, ${outreach.total || 0} outreach targets. ${reportLineCount} lines in docs/task_audit_report.md. ${deployNote} 0 em dashes, 0 en dashes.`;

  const entry = [
    `## ${headingDate} - Daily Polaris Task Audit Report (${modeLabel})`,
    `- **What**: ${whatText}`,
    `- **Scores (scored day ${scoredDay})**: D1 ${dims.d1.score}/20 | D2 ${dims.d2.score}/25 | D3 ${dims.d3.score}/20 | D4 ${dims.d4.score}/15 | D5 ${dims.d5.score}/20`,
    `- **Flags**: ${flagNames.length > 0 ? flagNames.join(', ') : 'none'}`,
    `- **Evidence**: ${evidenceText}`
  ].join('\n');

  return scrubDashes(entry);
}

/**
 * Returns true if any dimension moved >= 5 points vs the previous v2 audit,
 * or if Output at cost, Overload, or JSON warnings occurred.
 */
export function shouldUpdateContext(rubricResult, recentRows = []) {
  if (!rubricResult || !rubricResult.dimensions) return false;
  if (rubricResult.loadCapActive) return true;

  const hasWarnings = (rubricResult.flags || []).some(f => f.startsWith('Warning:'));
  if (hasWarnings) return true;

  if (!Array.isArray(recentRows) || recentRows.length === 0) return false;
  const prev = recentRows[recentRows.length - 1];
  const dims = rubricResult.dimensions;

  const deltas = [
    Math.abs((dims.d1?.score ?? 0) - (prev.d1 ?? 0)),
    Math.abs((dims.d2?.score ?? 0) - (prev.d2 ?? 0)),
    Math.abs((dims.d3?.score ?? 0) - (prev.d3 ?? 0)),
    Math.abs((dims.d4?.score ?? 0) - (prev.d4 ?? 0)),
    Math.abs((dims.d5?.score ?? 0) - (prev.d5 ?? 0))
  ];

  return deltas.some(delta => delta >= 5);
}
