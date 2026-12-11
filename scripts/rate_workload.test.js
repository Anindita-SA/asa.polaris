import { describe, it, expect } from 'vitest';
import {
  buildWorkloadSnapshotRow,
  extractLatestAuditSnapshot,
  mergeCalendarEvents,
  parseIcalEvents
} from './rate_workload.js';
import { collectTaskIdsToActivate } from './deploy_daily_objectives.js';
import { computeRubricScores, determineDayMode, validateAndNormalizeLlmOutput } from './lib/audit_rubric.js';

describe('rate_workload & two-mode script pipeline', () => {
  it('parses iCal VEVENTs with DTSTART, DTEND, SUMMARY, TRANSP, folded lines, and all-day dates', () => {
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-1@google.com',
      'DTSTART:20261208T090000Z',
      'DTEND:20261208T103000Z',
      'SUMMARY:Power Electronics Lab',
      '  Lecture',
      'TRANSP:OPAQUE',
      'LOCATION:EEE Block',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-2@google.com',
      'DTSTART;VALUE=DATE:20261209',
      'DTEND;VALUE=DATE:20261210',
      'SUMMARY:Hostel Maintenance All Day',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-3@google.com',
      'DTSTART:20261208T120000Z',
      'DTEND:20261208T130000Z',
      'SUMMARY:Cancelled Meeting',
      'STATUS:CANCELLED',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const events = parseIcalEvents(sampleIcs, '2026-12-08', '2026-12-21', 'ical_1');
    expect(events).toHaveLength(2);

    expect(events[0]).toMatchObject({
      gcal_event_id: 'ev-1@google.com',
      summary: 'Power Electronics Lab Lecture',
      start_time: '2026-12-08T09:00:00.000Z',
      end_time: '2026-12-08T10:30:00.000Z',
      is_all_day: false,
      transparency: 'opaque',
      location: 'EEE Block'
    });

    expect(events[1]).toMatchObject({
      gcal_event_id: 'ev-2@google.com',
      summary: 'Hostel Maintenance All Day',
      is_all_day: true,
      transparency: 'transparent'
    });
    expect(events[1].raw_payload.transparency).toBe('transparent');
  });

  it('merges iCal events with calendar_events fallback without duplicates', () => {
    const ical = [
      {
        gcal_event_id: 'g-1',
        summary: 'Class from iCal',
        start_time: '2026-12-08T09:00:00.000Z',
        end_time: '2026-12-08T10:00:00.000Z'
      }
    ];
    const db = [
      {
        gcal_event_id: 'g-1',
        summary: 'Class from DB',
        start_time: '2026-12-08T09:00:00.000Z',
        end_time: '2026-12-08T10:00:00.000Z'
      },
      {
        gcal_event_id: 'g-2',
        summary: 'Advisor Sync',
        start_time: '2026-12-08T11:00:00.000Z',
        end_time: '2026-12-08T11:30:00.000Z'
      }
    ];

    const merged = mergeCalendarEvents(db, ical);
    expect(merged).toHaveLength(2);
    expect(merged[0].summary).toBe('Class from iCal');
    expect(merged[1].summary).toBe('Advisor Sync');
  });

  it('enforces Two-Mode Hyperfocus vs Recovery/Maintenance rules', () => {
    const baseData = {
      audit_date: '2026-12-08',
      scored_day: '2026-12-07',
      tasks: {
        pending: [
          { id: 't1', title: 'Anchor Task', mental_load: 'high', estimated_minutes: 100, category: 'career' },
          { id: 't2', title: 'Small Task 1', mental_load: 'low', estimated_minutes: 20, category: 'career' },
          { id: 't3', title: 'Small Task 2', mental_load: 'low', estimated_minutes: 25, category: 'upkeep' }
        ],
        overdue: []
      },
      focus: { scored_day_minutes: 120, sessions_count: 2, days_over_240_streak: 0 },
      outcomes: { scored_day_completions_count: 1, scored_day_wins_count: 0, weighted_points: 2 },
      nutrition: { protein_target_g: 66, protein_floor_g: 51, scored_day_meal_count: 3, scored_day_protein: 68, blackout_days: 0, logged_scored_day: true },
      day_state: [{ day: '2026-12-08', energy_tier: 'Unwell', unwell: true }]
    };

    const rubric = computeRubricScores(baseData);
    const modeInfo = determineDayMode(baseData, rubric);
    expect(modeInfo.dayMode).toBe('recovery');

    const validated = validateAndNormalizeLlmOutput({
      diagnoses: { d1: 'ok', d2: 'ok', d3: 'ok', d4: 'ok', d5: 'ok' },
      overdue_actions: [],
      primaries: [
        { id: 't1', title: 'Anchor Task', tag: 'P0', minutes: 100, load: 'High', context: 'c', deliverable: 'd' },
        { id: 't2', title: 'Small Task 1', tag: 'P0', minutes: 40, load: 'High', context: 'c', deliverable: 'd' },
        { id: 't3', title: 'Small Task 2', tag: 'P2', minutes: 40, load: 'Medium', context: 'c', deliverable: 'd' }
      ],
      quick_wins: [],
      deferred: [],
      bottlenecks: []
    }, baseData, rubric);

    expect(validated.primaries.every(p => p.load !== 'High')).toBe(true);
    expect(validated.primaries.reduce((s, p) => s + p.minutes, 0)).toBeLessThanOrEqual(150);
  });

  it('never overwrites parent_task_id container deadlines when deploying child subtasks', () => {
    const matchedPrimaries = [
      { task: { id: 'child-1', parent_task_id: 'parent-container-1', title: 'Subtask 1' } },
      { task: { id: 'standalone-2', parent_task_id: null, title: 'Standalone 2' } }
    ];
    const matchedQuickWins = [
      { task: { id: 'qw-1', parent_task_id: 'parent-container-2', title: 'QW 1' } }
    ];

    const idsToUpdate = collectTaskIdsToActivate(matchedPrimaries, matchedQuickWins);
    expect(idsToUpdate).toEqual(['child-1', 'standalone-2', 'qw-1']);
    expect(idsToUpdate).not.toContain('parent-container-1');
    expect(idsToUpdate).not.toContain('parent-container-2');
  });

  it('builds a valid public.workload_snapshots upsert payload and extracts latest audit scores', () => {
    const progressMd = [
      'RUBRIC BREAK: v2 starts here',
      '## Dec 8, 2026 - Daily Polaris Task Audit Report (Rubric v2, Plan Deployment)',
      '- **Scores (scored day 2026-12-07)**: D1 14/20 | D2 17/25 | D3 15/20 | D4 12/15 | D5 18/20',
      '- **Flags**: Sustainability partly measured, Unestimated'
    ].join('\n');

    const reportMd = [
      '### Flags:',
      '- Sustainability partly measured: no sleep, mood or workout data.',
      '- Unestimated: 45% of 14d tasks lack time estimates.',
      '### Historical Trajectory (Rubric v2 only):'
    ].join('\n');

    const { rubricScores, activeFlags } = extractLatestAuditSnapshot(progressMd, reportMd);
    expect(rubricScores).toMatchObject({ d1: 14, d2: 17, d3: 15, d4: 12, d5: 18 });
    expect(activeFlags).toHaveLength(2);

    const row = buildWorkloadSnapshotRow({
      userId: '00000000-0000-0000-0000-000000000001',
      snapshotDate: '2026-12-08',
      workloadResult: {
        todayMode: 'hyperfocus',
        burstStreak: 1,
        days: [
          {
            date: '2026-12-08',
            mode: 'hyperfocus',
            freeMinutes: 360,
            scheduledMinutes: 180,
            pressureRatio: 0.5,
            longestWindowMin: 240
          }
        ],
        pillarBalance: { masters: 120, research: 60, income: 0, health: 0, other: 0 }
      },
      rubricScores,
      activeFlags,
      calendarSummary: { total_events: 3, ical_feeds_count: 1 }
    });

    expect(row).toMatchObject({
      user_id: '00000000-0000-0000-0000-000000000001',
      snapshot_date: '2026-12-08',
      day_mode: 'hyperfocus',
      burst_streak: 1,
      available_focus_minutes: 360,
      scheduled_load_minutes: 180,
      pressure_ratio: 0.5
    });
    expect(row.days_14).toHaveLength(1);
    expect(row.pillar_balance).toEqual({ masters: 120, research: 60, income: 0, health: 0, other: 0 });
    expect(row.rubric_scores.d2).toBe(17);
    expect(row.active_flags).toHaveLength(2);
    expect(typeof row.updated_at).toBe('string');
  });
});
