import { describe, it, expect } from 'vitest';
import {
  SUSTAINABILITY_FLAG,
  buildAuditPrompt,
  buildAuditPromptPayload,
  buildProgressEntry,
  computeRubricScores,
  determineDayMode,
  getAuditJsonSchema,
  parseRecentProgressRows,
  renderAuditReport,
  scrubDashes,
  shouldUpdateContext,
  validateAndNormalizeLlmOutput
} from './lib/audit_rubric.js';

function makeBaseAuditData(overrides = {}) {
  return {
    rubric_version: 'v2',
    audit_date: '2026-12-03',
    scored_day: '2026-12-02',
    tasks: {
      pending: [
        {
          id: 't-1',
          title: 'Target University ECE Supervisor Cold Outreach Batch',
          deadline: '2026-12-05',
          quadrant: 'urgent_important',
          category: 'career',
          mental_load: 'high',
          estimated_minutes: 90,
          milestone_id: 'm-1',
          parent_task_id: null
        },
        {
          id: 't-2',
          title: 'Faculty Advisor DAB EMI Simulink FFT Verification',
          deadline: '2026-12-04',
          quadrant: 'urgent_important',
          category: 'career',
          mental_load: 'high',
          estimated_minutes: 60,
          milestone_id: 'm-2',
          parent_task_id: null
        },
        {
          id: 't-3',
          title: 'Draft Fellowship MSc Tailored SOP Outline',
          deadline: '2026-12-10',
          quadrant: 'important_not_urgent',
          category: 'career',
          mental_load: 'high',
          estimated_minutes: 60,
          milestone_id: 'm-1',
          parent_task_id: null
        },
        {
          id: 't-4',
          title: 'Send quick confirmation email to External Agency',
          deadline: '2026-12-03',
          quadrant: 'urgent_not_important',
          category: 'career',
          mental_load: 'low',
          estimated_minutes: 5,
          milestone_id: null,
          parent_task_id: null
        }
      ],
      total_pending: 4,
      total_completed: 20,
      overdue: [
        {
          id: 'ov-1',
          title: 'Update Europass CV Filename Link',
          deadline: '2026-12-01',
          quadrant: 'urgent_important',
          category: 'career',
          estimated_minutes: 15
        },
        {
          id: 'ov-2',
          title: 'Clean hostel desk shelf',
          deadline: '2026-11-30',
          quadrant: null,
          category: 'personal',
          estimated_minutes: 10
        }
      ],
      overdue_count: 2,
      today: [],
      today_count: 0,
      inbox_no_deadline_count: 6,
      inbox_leaking_count: 2,
      density_map: {
        '2026-12-01': 1,
        '2026-12-04': 1,
        '2026-12-05': 1,
        NO_DEADLINE: 6
      }
    },
    capacity: {
      due_in_14d_tasks_count: 4,
      due_in_14d_minutes: 215,
      capacity_14d_minutes: 2520,
      ratio_14d: 0.09,
      unestimated_count: 0,
      unestimated_pct: 0
    },
    milestone_count: 2,
    milestone_pace: [
      {
        id: 'm-1',
        title: 'Target University ECE MSc Thesis Cutoff',
        deadline: '2026-12-15',
        priority: 'P0',
        days_left: 12,
        remaining_estimated_minutes: 180,
        completed_14d_minutes: 140,
        required_pace: 15.0,
        actual_pace: 10.0,
        ratio: 0.67,
        plan_status: 'ok'
      },
      {
        id: 'm-2',
        title: 'Faculty Advisor Lab Paper 1 Scoping',
        deadline: '2026-12-20',
        priority: 'P0',
        days_left: 17,
        remaining_estimated_minutes: 120,
        completed_14d_minutes: 180,
        required_pace: 7.1,
        actual_pace: 12.9,
        ratio: 1.82,
        plan_status: 'ok'
      }
    ],
    focus: {
      scored_day_minutes: 150,
      sessions_count: 3,
      days_over_240_streak: 0
    },
    outcomes: {
      scored_day_completions: [],
      scored_day_completions_count: 2,
      scored_day_wins: [],
      scored_day_wins_count: 1,
      weighted_points: 6
    },
    nutrition: {
      protein_target_g: 65.3,
      protein_floor_g: 50.4,
      scored_day_meal_count: 3,
      scored_day_protein: 68.0,
      blackout_days: 0,
      logged_scored_day: true
    },
    exam_context: {
      halve_effort_bands: false,
      nearest_exam: null
    },
    outreach: {
      by_status: { drafted: 8, queued: 2, sent: 4, replied: 1, total: 15 },
      sent_in_past_7d: true,
      frozen_over_7d: false
    },
    warnings: [],
    ...overrides
  };
}

describe('audit_rubric Rubric v2 engine', () => {
  it('scrubs all em dashes and en dashes cleanly', () => {
    const input = 'Task A\u2014urgent \u2013 check 120\u2013150 min\u2014done';
    const scrubbed = scrubDashes(input);
    expect(scrubbed).not.toMatch(/[\u2014\u2013]/);
    expect(scrubbed).toBe('Task A - urgent - check 120 - 150 min - done');
  });

  it('computes Rubric v2 separate dimension scores with zero composite or grade', () => {
    const data = makeBaseAuditData();
    const res = computeRubricScores(data);

    expect(res).not.toHaveProperty('composite');
    expect(res).not.toHaveProperty('total');
    expect(res).not.toHaveProperty('grade');

    expect(res.dimensions.d1.max).toBe(20);
    expect(res.dimensions.d1.score).toBe(14); // 150m effort=8 + 6pts outcomes=6
    expect(res.dimensions.d1.status).toBe('Fair');

    expect(res.dimensions.d2.max).toBe(25);
    expect(res.dimensions.d2.score).toBe(17); // worst P0 ratio 0.67 -> Fair
    expect(res.dimensions.d3.score).toBe(15); // off-season baseline
    expect(res.dimensions.d4.score).toBe(12); // >= target & >= 3 meals
    expect(res.dimensions.d5.score).toBe(20); // cap 10 + ov 4 + leak 3 + out 3

    expect(res.flags[0]).toBe(SUSTAINABILITY_FLAG);
    expect(res.loadCapActive).toBe(false);
  });

  it('halves D1 effort thresholds when exam_context.halve_effort_bands is true', () => {
    const normalData = makeBaseAuditData({
      focus: { scored_day_minutes: 95, sessions_count: 2, days_over_240_streak: 0 },
      outcomes: { scored_day_completions_count: 0, scored_day_wins_count: 0, weighted_points: 0 }
    });
    const examData = makeBaseAuditData({
      focus: { scored_day_minutes: 95, sessions_count: 2, days_over_240_streak: 0 },
      outcomes: { scored_day_completions_count: 0, scored_day_wins_count: 0, weighted_points: 0 },
      exam_context: { halve_effort_bands: true, nearest_exam: { title: 'Endsem Exam', date: '2026-12-03', days_away: 0 } }
    });

    const normalRes = computeRubricScores(normalData);
    const examRes = computeRubricScores(examData);

    // 95 min on normal day = Poor (5/12); on exam day >= 90 min = Good (10/12)
    expect(normalRes.dimensions.d1.effortScore).toBe(5);
    expect(examRes.dimensions.d1.effortScore).toBe(10);
  });

  it('scores unlogged effort at 6 midpoint and unlogged nutrition at 8 minus blackout penalty (max 4)', () => {
    const data = makeBaseAuditData({
      focus: { scored_day_minutes: 0, sessions_count: 0, days_over_240_streak: 0 },
      outcomes: { scored_day_completions_count: 2, scored_day_wins_count: 0, weighted_points: 3 },
      nutrition: {
        protein_target_g: 65.3,
        protein_floor_g: 50.4,
        scored_day_meal_count: 0,
        scored_day_protein: 0,
        blackout_days: 5,
        logged_scored_day: false
      }
    });

    const res = computeRubricScores(data);
    expect(res.dimensions.d1.effortScore).toBe(6);
    expect(res.dimensions.d4.score).toBe(5); // 8 - min(4, 5 - 2) = 5
    expect(res.unlogged).toBe(true);
    expect(res.flags.some(f => f.startsWith('Unlogged:'))).toBe(true);
  });

  it('handles D2 all-unplanned P0 = 12, ignores no_plan/no_estimates when planned exists, and applies <=24h and <=3d caps', () => {
    const allUnplanned = makeBaseAuditData({
      milestone_pace: [
        { id: 'm-1', title: 'P0 Unplanned A', priority: 'P0', plan_status: 'no_plan', ratio: 0, days_left: 10 },
        { id: 'm-2', title: 'P0 Unestimated B', priority: 'P0', plan_status: 'no_estimates', ratio: 0, days_left: 15 }
      ]
    });
    const resUnplanned = computeRubricScores(allUnplanned);
    expect(resUnplanned.dimensions.d2.score).toBe(12);
    expect(resUnplanned.unplanned).toBe(true);
    expect(resUnplanned.flags.some(f => f.startsWith('Unplanned:'))).toBe(true);

    const cap24h = makeBaseAuditData({
      milestone_pace: [
        {
          id: 'm-1',
          title: 'Urgent 24h P0',
          priority: 'P0',
          plan_status: 'ok',
          ratio: 1.1,
          days_left: 1,
          remaining_estimated_minutes: 90,
          completed_14d_minutes: 0
        }
      ]
    });
    expect(computeRubricScores(cap24h).dimensions.d2.score).toBeLessThanOrEqual(8);

    const cap3d = makeBaseAuditData({
      milestone_pace: [
        {
          id: 'm-1',
          title: 'Urgent 3d P0',
          priority: 'P0',
          plan_status: 'ok',
          ratio: 1.0,
          days_left: 3,
          remaining_estimated_minutes: 120,
          completed_14d_minutes: 60
        }
      ]
    });
    expect(computeRubricScores(cap3d).dimensions.d2.score).toBeLessThanOrEqual(15);
  });

  it('caps D5 capacity at 6 when >40% of 14d tasks are unestimated and surfaces warnings', () => {
    const data = makeBaseAuditData({
      capacity: {
        due_in_14d_tasks_count: 5,
        due_in_14d_minutes: 100,
        capacity_14d_minutes: 2520,
        ratio_14d: 0.04,
        unestimated_count: 3,
        unestimated_pct: 60
      },
      warnings: ['user_settings.weight is null\u2014using fallback']
    });

    const res = computeRubricScores(data);
    // Capacity capped at 6 (instead of 10) + 4 overdue + 3 leakage + 3 outreach = 16
    expect(res.dimensions.d5.score).toBe(16);
    expect(res.unestimated).toBe(true);
    expect(res.flags.some(f => f.startsWith('Unestimated:'))).toBe(true);
    expect(res.flags.some(f => f.includes('Warning: user_settings.weight is null - using fallback'))).toBe(true);
  });

  it('triggers Output at cost and Overload flags and enforces <=1 High load and <=150 min primary cap', () => {
    const data = makeBaseAuditData({
      focus: { scored_day_minutes: 320, sessions_count: 4, days_over_240_streak: 3 },
      nutrition: {
        protein_target_g: 65.3,
        protein_floor_g: 50.4,
        scored_day_meal_count: 2,
        scored_day_protein: 20.0,
        blackout_days: 0,
        logged_scored_day: true
      }
    });

    const rubricResult = computeRubricScores(data);
    expect(rubricResult.outputAtCost).toBe(true);
    expect(rubricResult.overload).toBe(true);
    expect(rubricResult.loadCapActive).toBe(true);

    const llmRaw = {
      diagnoses: {
        d1: 'Effort 12/12\u2014high output',
        d2: 'Pace 0.67',
        d3: 'Off-season',
        d4: 'Low protein',
        d5: 'Clean queue'
      },
      overdue_actions: [
        { id: 'ov-1', action: 'Consider executing link update today', is_critical: true }
        // ov-2 intentionally omitted to test fallback coverage
      ],
      primaries: [
        { id: 't-1', title: 'target university ece supervisor cold outreach batch', tag: 'P0', minutes: 90, load: 'High', context: 'Critical outreach\u2014due soon.', deliverable: 'Send 5 emails.' },
        { id: 't-2', title: 'Faculty Advisor DAB EMI Simulink FFT Verification', tag: 'P0', minutes: 60, load: 'High', context: 'Lab paper.', deliverable: 'Verify FFT.' },
        { id: 't-3', title: 'Draft Fellowship MSc Tailored SOP Outline', tag: 'P0', minutes: 60, load: 'High', context: 'EMJM deadline.', deliverable: 'Outline SOP.' }
      ],
      quick_wins: [{ id: 't-4', title: 'Send quick confirmation email to External Agency', minutes: 5 }],
      deferred: [{ title: 'Solar Rig\u2014Hardware', reason: 'Post-Jan burst' }],
      bottlenecks: ['B1', 'B2', 'B3', 'B4']
    };

    const validated = validateAndNormalizeLlmOutput(llmRaw, data, rubricResult);
    expect(validated.primaries).toHaveLength(3);
    // Canonical title mapped back from pending task
    expect(validated.primaries[0].title).toBe('Target University ECE Supervisor Cold Outreach Batch');
    // Load cap enforced: max 1 High load & sum <= 150
    const highCount = validated.primaries.filter(p => p.load === 'High').length;
    const totalMins = validated.primaries.reduce((s, p) => s + p.minutes, 0);
    expect(highCount).toBeLessThanOrEqual(1);
    expect(totalMins).toBeLessThanOrEqual(150);
    // All overdue tasks covered & forbidden words stripped
    expect(validated.overdue_actions).toHaveLength(2);
    expect(validated.overdue_actions[0].action.toLowerCase()).not.toContain('consider');
    // Bottlenecks capped at 3
    expect(validated.bottlenecks).toHaveLength(3);
    // Em dashes scrubbed
    expect(validated.diagnoses.d1).not.toMatch(/[\u2014\u2013]/);
  });

  it('renders a 6-section report strictly compatible with deploy_daily_objectives.js regexes and zero dashes', () => {
    const data = makeBaseAuditData();
    const rubricResult = computeRubricScores(data);
    const validated = validateAndNormalizeLlmOutput({
      diagnoses: {
        d1: rubricResult.dimensions.d1.metricsSummary,
        d2: rubricResult.dimensions.d2.metricsSummary,
        d3: rubricResult.dimensions.d3.metricsSummary,
        d4: rubricResult.dimensions.d4.metricsSummary,
        d5: rubricResult.dimensions.d5.metricsSummary
      },
      overdue_actions: [
        { id: 'ov-1', action: 'Execute Europass CV link fix today', is_critical: true },
        { id: 'ov-2', action: 'Park desk cleanup until weekend block', is_critical: false }
      ],
      primaries: [
        { id: 't-1', title: 'Target University ECE Supervisor Cold Outreach Batch', tag: 'P0', minutes: 60, load: 'High', context: 'Target University cutoff Dec 15.', deliverable: 'Send 3 professor emails.' },
        { id: 't-2', title: 'Faculty Advisor DAB EMI Simulink FFT Verification', tag: 'P0', minutes: 60, load: 'Medium', context: 'Prep for lab meeting.', deliverable: 'Export FFT plot.' },
        { id: 't-3', title: 'Draft Fellowship MSc Tailored SOP Outline', tag: 'P0', minutes: 45, load: 'Medium', context: 'Earliest EMJM Dec 31.', deliverable: 'Draft 5-section outline.' }
      ],
      quick_wins: [{ id: 't-4', title: 'Send quick confirmation email to External Agency', minutes: 5 }],
      deferred: [{ title: 'Solar Twin-Rig', reason: 'Scheduled post-Jan burst' }],
      bottlenecks: ['Two P0 deadlines overlap in mid-December.']
    }, data, rubricResult);

    const recentRows = [
      { date: 'Nov 10, 2026', scoredDay: '2026-11-09', d1: 14, d2: 7, d3: 15, d4: 5, d5: 17 },
      { date: 'Nov 11, 2026', scoredDay: '2026-11-10', d1: 6, d2: 7, d3: 15, d4: 6, d5: 14 }
    ];

    const markdown = renderAuditReport(data, rubricResult, validated, recentRows);

    // Zero em/en dashes
    expect(markdown).not.toMatch(/[\u2014\u2013]/);

    // 6 sections in exact order
    const headings = markdown.match(/^## \d+\..+$/gm);
    expect(headings).toEqual([
      '## 1. Executive Summary',
      '## 2. System Alignment & Health Scoring (separate scores)',
      '## 3. Overdue Triage (2 Tasks)',
      "## 4. Today's Directives (Thursday, December 3, 2026)",
      '## 5. Deadline Density Map',
      '## 6. Milestone Countdown (Next 90 Days)'
    ]);

    // Verify exact deploy_daily_objectives.js Section 4 regexes match
    const section4Match = markdown.match(/## 4\. Today's Directives[\s\S]*?(?=## 5\.|$)/i);
    expect(section4Match).not.toBeNull();

    const primaryRegex = /\d+\.\s+\*\*Primary\s+\d+(?:\s+\([^)]+\))?:\s+([^*]+)\*\*\s+-\s+(\d+)\s+mins\s+\|\s+(\w+)\s+load/gi;
    const parsedPrimaries = [];
    let match;
    while ((match = primaryRegex.exec(section4Match[0])) !== null) {
      parsedPrimaries.push({ title: match[1].trim(), minutes: Number(match[2]), load: match[3] });
    }
    expect(parsedPrimaries).toHaveLength(3);
    expect(parsedPrimaries[0].title).toBe('Target University ECE Supervisor Cold Outreach Batch');

    const qwSectionMatch = section4Match[0].match(/### Quick Wins[\s\S]*?(?=### Deliberately Deferred|$)/i);
    expect(qwSectionMatch).not.toBeNull();
    const qwMatch = qwSectionMatch[0].split('\n').map(l => l.trim()).find(l => /^-\s+(.+?)\s+\((\d+)\s*min(?:\s*each)?\)$/i.test(l));
    expect(qwMatch).toContain('Send quick confirmation email to External Agency (5 min)');
  });

  it('parses real PROGRESS.md v2 score rows chronologically after RUBRIC BREAK', () => {
    const sampleProgress = [
      '# Progress Log',
      '',
      'RUBRIC BREAK: v2 starts here, earlier composite scores are v1 and not comparable.',
      '',
      '## Dec 3, 2026 - Matrix Tab-Transition Fix (v1.2.87)',
      '- **What**: Non-audit milestone.',
      '',
      '## Nov 11, 2026 - Daily Polaris Task Audit Report (Rubric v2, Plan Deployment)',
      '- **What**: Audit 22.',
      '- **Scores (scored day 2026-11-10)**: D1 6/20 | D2 7/25 | D3 15/20 | D4 6/15 | D5 14/20',
      '',
      '## Nov 10, 2026 - Daily Polaris Task Audit Report (Rubric v2, Plan Deployment)',
      '- **What**: Audit 21.',
      '- **Scores (scored day 2026-11-09)**: D1 14/20 | D2 7/25 | D3 15/20 | D4 5/15 | D5 17/20',
      '',
      '## Nov 1, 2026 - Old v1 Audit',
      '- **Score**: 78/100 (B+)'
    ].join('\n');

    const rows = parseRecentProgressRows(sampleProgress, 5);
    expect(rows).toEqual([
      { date: 'Nov 10, 2026', scoredDay: '2026-11-09', d1: 14, d2: 7, d3: 15, d4: 5, d5: 17 },
      { date: 'Nov 11, 2026', scoredDay: '2026-11-10', d1: 6, d2: 7, d3: 15, d4: 6, d5: 14 }
    ]);
  });

  it('keeps prompt payload compact under ~3,500 tokens even with many pending tasks', () => {
    const manyTasks = Array.from({ length: 120 }, (_, i) => ({
      id: `t-${i}`,
      title: `Pending Strategic Task Number ${i} With Extra Descriptive Context`,
      deadline: i < 20 ? '2026-12-10' : null,
      quadrant: i < 20 ? 'urgent_important' : null,
      category: 'career',
      mental_load: 'medium',
      estimated_minutes: 30,
      milestone_id: i < 10 ? 'm-1' : null,
      parent_task_id: null
    }));

    const data = makeBaseAuditData();
    data.tasks.pending = manyTasks;
    const rubric = computeRubricScores(data);
    const payload = buildAuditPromptPayload(data, rubric);
    const serialized = JSON.stringify(payload);
    expect(serialized.length).toBeLessThanOrEqual(13000);

    const prompt = buildAuditPrompt(payload);
    expect(prompt).not.toMatch(/[\u2014\u2013]/);
    const schema = getAuditJsonSchema();
    expect(schema.properties.primaries.minItems).toBe(3);
    expect(schema.properties.primaries.maxItems).toBe(3);
  });

  it('generates PROGRESS.md entries and detects context update triggers', () => {
    const data = makeBaseAuditData();
    const rubric = computeRubricScores(data);
    const entry = buildProgressEntry(data, rubric, 128, true);

    expect(entry).toContain('## Dec 3, 2026 - Daily Polaris Task Audit Report (Rubric v2, Plan Deployment)');
    expect(entry).toContain('**Scores (scored day 2026-12-02)**: D1 14/20 | D2 17/25 | D3 15/20 | D4 12/15 | D5 20/20');
    expect(entry).not.toMatch(/[\u2014\u2013]/);

    // Delta >= 5 triggers context update
    expect(shouldUpdateContext(rubric, [{ date: 'Nov 11, 2026', d1: 6, d2: 17, d3: 15, d4: 12, d5: 20 }])).toBe(true);
    // Small delta with no loadCap or warnings does not trigger
    expect(shouldUpdateContext(rubric, [{ date: 'Nov 11, 2026', d1: 12, d2: 16, d3: 15, d4: 12, d5: 19 }])).toBe(false);
  });

  it('enforces Two-Mode Hyperfocus discipline in prompt and normalization', () => {
    // 1. Hyperfocus Day: Primary 1 Anchor (High/Medium), Primaries 2-3 Low load, total <= 180
    const hyperData = makeBaseAuditData({
      day_state: [{ day: '2026-12-03', energy_tier: 'High', unwell: false }]
    });
    const hyperRubric = computeRubricScores(hyperData);
    expect(determineDayMode(hyperData, hyperRubric).dayMode).toBe('hyperfocus');

    const hyperPayload = buildAuditPromptPayload(hyperData, hyperRubric);
    expect(hyperPayload.scored_metrics.day_mode).toBe('hyperfocus');
    const hyperPrompt = buildAuditPrompt(hyperPayload);
    expect(hyperPrompt).toContain('Hyperfocus Anchor');
    expect(hyperPrompt).toContain('0 High load');

    const hyperValidated = validateAndNormalizeLlmOutput({
      diagnoses: { d1: 'Effort 8/12', d2: 'Pace 0.67', d3: 'Off-season', d4: 'Good', d5: 'Clean' },
      overdue_actions: [],
      primaries: [
        { id: 't-1', title: 'Target University ECE Supervisor Cold Outreach Batch', tag: 'P0', minutes: 120, load: 'High', context: 'Anchor.', deliverable: 'Send batch.' },
        { id: 't-2', title: 'Faculty Advisor DAB EMI Simulink FFT Verification', tag: 'P0', minutes: 30, load: 'High', context: 'Small.', deliverable: 'Check.' },
        { id: 't-3', title: 'Draft Fellowship MSc Tailored SOP Outline', tag: 'P0', minutes: 20, load: 'Medium', context: 'Small.', deliverable: 'Outline.' }
      ],
      quick_wins: [],
      deferred: [],
      bottlenecks: []
    }, hyperData, hyperRubric);

    expect(hyperValidated.primaries[0].load).toBe('High');
    expect(hyperValidated.primaries[1].load).toBe('Low');
    expect(hyperValidated.primaries[2].load).toBe('Low');

    // 2. Maintenance Day (burst streak >= 2): 0 High load tasks, total <= 150
    const maintData = makeBaseAuditData({
      focus: { scored_day_minutes: 250, sessions_count: 4, days_over_240_streak: 2 }
    });
    const maintRubric = computeRubricScores(maintData);
    expect(determineDayMode(maintData, maintRubric).dayMode).toBe('maintenance');

    const maintValidated = validateAndNormalizeLlmOutput({
      diagnoses: { d1: 'Effort 12/12', d2: 'Pace 0.67', d3: 'Off-season', d4: 'Good', d5: 'Clean' },
      overdue_actions: [],
      primaries: [
        { id: 't-1', title: 'Target University ECE Supervisor Cold Outreach Batch', tag: 'P0', minutes: 90, load: 'High', context: 'A.', deliverable: 'B.' },
        { id: 't-2', title: 'Faculty Advisor DAB EMI Simulink FFT Verification', tag: 'P0', minutes: 60, load: 'High', context: 'C.', deliverable: 'D.' },
        { id: 't-3', title: 'Draft Fellowship MSc Tailored SOP Outline', tag: 'P0', minutes: 45, load: 'Medium', context: 'E.', deliverable: 'F.' }
      ],
      quick_wins: [],
      deferred: [],
      bottlenecks: []
    }, maintData, maintRubric);

    expect(maintValidated.primaries.every(p => p.load !== 'High')).toBe(true);
    expect(maintValidated.primaries.reduce((s, p) => s + p.minutes, 0)).toBeLessThanOrEqual(150);
  });

  it('respects locked_slot1_task_id in prompt and forces it as Primary 1 under Two-Mode rules', () => {
    const lockedData = makeBaseAuditData({
      locked_slot1_task_id: 't-3',
      day_state: [{ day: '2026-12-03', energy_tier: 'High', unwell: false }]
    });
    const rubric = computeRubricScores(lockedData);
    const payload = buildAuditPromptPayload(lockedData, rubric);
    expect(payload.scored_metrics.locked_slot1_task_id).toBe('t-3');

    const prompt = buildAuditPrompt(payload);
    expect(prompt).toContain('LOCKED SLOT 1 OVERRIDE');
    expect(prompt).toContain('t-3');
    expect(prompt).not.toMatch(/[\u2014\u2013]/);

    // LLM returns primaries without t-3 at slot 1
    const validated = validateAndNormalizeLlmOutput({
      diagnoses: { d1: 'Effort 8/12', d2: 'Pace 0.67', d3: 'Off-season', d4: 'Good', d5: 'Clean' },
      overdue_actions: [],
      primaries: [
        { id: 't-1', title: 'Target University ECE Supervisor Cold Outreach Batch', tag: 'P0', minutes: 90, load: 'High', context: 'A.', deliverable: 'B.' },
        { id: 't-2', title: 'Faculty Advisor DAB EMI Simulink FFT Verification', tag: 'P0', minutes: 30, load: 'High', context: 'C.', deliverable: 'D.' },
        { id: 't-4', title: 'Send quick confirmation email to External Agency', tag: 'P1', minutes: 15, load: 'Low', context: 'E.', deliverable: 'F.' }
      ],
      quick_wins: [],
      deferred: [],
      bottlenecks: []
    }, lockedData, rubric);

    expect(validated.primaries).toHaveLength(3);
    expect(validated.primaries[0].id).toBe('t-3');
    expect(validated.primaries[1].load).toBe('Low');
    expect(validated.primaries[2].load).toBe('Low');
    expect(validated.primaries.reduce((s, p) => s + p.minutes, 0)).toBeLessThanOrEqual(180);
  });
});
