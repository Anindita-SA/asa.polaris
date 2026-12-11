import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WAKING_WINDOW,
  classifyPillar,
  computeBurstAndMode,
  computeDayFreeWindows,
  computeWorkload14Days
} from './workloadRhythm.js';

describe('workloadRhythm', () => {
  it('exports expected DEFAULT_WAKING_WINDOW constants', () => {
    expect(DEFAULT_WAKING_WINDOW).toEqual({
      startHour: 8.5,
      endHour: 22,
      entryBufferMin: 25,
      exitBufferMin: 20
    });
  });

  describe('classifyPillar', () => {
    it('prioritizes linked milestone title over task text and category', () => {
      const milestonesById = {
        m1: { id: 'm1', title: 'Target MSc Masters Application' }
      };
      const task = {
        title: 'Run gym session',
        category: 'health',
        milestone_id: 'm1'
      };
      expect(classifyPillar(task, milestonesById)).toBe('masters');
    });

    it('uses task title and notes keywords when milestone does not match', () => {
      expect(
        classifyPillar({ title: 'Integrate LISN into DAB Simulink model', notes: '' })
      ).toBe('research');
      expect(
        classifyPillar({ title: 'Send invoice to freelance client', notes: '' })
      ).toBe('income');
      expect(
        classifyPillar({ title: 'Evening routine', notes: 'track protein and workout' })
      ).toBe('health');
    });

    it('falls back to category and then other', () => {
      expect(classifyPillar({ title: 'Misc task', category: 'internship' })).toBe('income');
      expect(classifyPillar({ title: 'Buy stationery', category: 'errands' })).toBe('other');
    });
  });

  describe('computeDayFreeWindows', () => {
    it('converts UTC events to IST, applies entry/exit buffers, merges overlaps, and clips to waking window', () => {
      // 2026-12-08 waking window: 08:30 (510) to 22:00 (1320) => 810 min total
      // Event 1: 10:00-11:00 IST = 04:30-05:30 UTC
      //   With 25m entry + 20m exit => 09:35 (575) to 11:20 (680) => 105m busy
      // Event 2: 11:10-12:00 IST = 05:40-06:30 UTC
      //   With 25m entry + 20m exit => 10:45 (645) to 12:20 (740)
      //   Overlaps Event 1 -> merged [575, 740] => 165m busy
      // Event 3: 21:30-23:00 IST = 16:00-17:30 UTC
      //   With 25m entry => 21:05 (1265), clipped end at 22:00 (1320) => 55m busy
      const result = computeDayFreeWindows({
        dateStr: '2026-12-08',
        calendarEvents: [
          {
            start_time: '2026-12-08T04:30:00Z',
            end_time: '2026-12-08T05:30:00Z',
            is_all_day: false,
            raw_payload: { calendar_name: 'College' }
          },
          {
            start_time: '2026-12-08T05:40:00Z',
            end_time: '2026-12-08T06:30:00Z',
            is_all_day: false,
            raw_payload: { calendar_name: 'College' }
          },
          {
            start_time: '2026-12-08T16:00:00Z',
            end_time: '2026-12-08T17:30:00Z',
            is_all_day: false,
            raw_payload: { calendar_name: 'Meetings' }
          }
        ]
      });

      expect(result.busyMinutes).toBe(165 + 55);
      expect(result.freeMinutes).toBe(810 - 220);
      expect(result.windows).toEqual([
        { startMin: 510, endMin: 575, durationMin: 65 },
        { startMin: 740, endMin: 1265, durationMin: 525 }
      ]);
      expect(result.longestWindowMin).toBe(525);
    });

    it('excludes all-day, transparent, and Polaris-calendar events', () => {
      const result = computeDayFreeWindows({
        dateStr: '2026-12-08',
        calendarEvents: [
          {
            start_time: '2026-12-08T00:00:00Z',
            end_time: '2026-12-08T23:59:00Z',
            is_all_day: true,
            raw_payload: { calendar_name: 'Holidays' }
          },
          {
            start_time: '2026-12-08T04:30:00Z',
            end_time: '2026-12-08T06:30:00Z',
            is_all_day: false,
            transparency: 'transparent',
            raw_payload: { calendar_name: 'Personal' }
          },
          {
            start_time: '2026-12-08T07:00:00Z',
            end_time: '2026-12-08T08:00:00Z',
            is_all_day: false,
            raw_payload: { calendar_name: 'Polaris' }
          },
          {
            start_time: '2026-12-08T09:00:00Z',
            end_time: '2026-12-08T10:00:00Z',
            is_all_day: false,
            location: '[Polaris] Desk'
          },
          {
            start_time: '2026-12-08T11:00:00Z',
            end_time: '2026-12-08T12:00:00Z',
            is_all_day: false,
            raw_payload: { transparency: 'transparent', calendar_name: 'Work' }
          }
        ]
      });

      expect(result.busyMinutes).toBe(0);
      expect(result.freeMinutes).toBe(810);
      expect(result.windows).toEqual([{ startMin: 510, endMin: 1320, durationMin: 810 }]);
      expect(result.longestWindowMin).toBe(810);
    });
  });

  describe('computeBurstAndMode', () => {
    it('switches to maintenance after 2 consecutive prior heavy days (capped at 120m/session)', () => {
      const res = computeBurstAndMode({
        todayStr: '2026-12-08',
        pomodoroLogs: [
          // 2026-12-07: single 240m session capped at 120m + 40m = 160m >= 150m (heavy)
          { date: '2026-12-07', duration_minutes: 240 },
          { date: '2026-12-07', duration_minutes: 40 }
        ],
        completedTasks: [
          // 2026-12-06: completed high-load task (heavy)
          {
            id: 't1',
            status: 'done',
            mental_load: 'high',
            completion_dates: ['2026-12-06']
          }
        ]
      });

      expect(res.burstStreak).toBe(2);
      expect(res.dayMode).toBe('maintenance');
    });

    it('does not count a day as heavy when a single pomodoro session is capped at 120m (<150m)', () => {
      const res = computeBurstAndMode({
        todayStr: '2026-12-08',
        pomodoroLogs: [{ date: '2026-12-07', duration_minutes: 300 }],
        completedTasks: []
      });

      expect(res.burstStreak).toBe(0);
      expect(res.dayMode).toBe('hyperfocus');
    });

    it('switches to recovery when unwell and maintenance when Low energy or Overload flag', () => {
      const recovery = computeBurstAndMode({
        todayStr: '2026-12-08',
        dayStateRow: { day: '2026-12-08', unwell: true, energy_tier: 'Low' }
      });
      expect(recovery.dayMode).toBe('recovery');

      const lowEnergy = computeBurstAndMode({
        todayStr: '2026-12-08',
        dayStateRow: { day: '2026-12-08', unwell: false, energy_tier: 'Low' }
      });
      expect(lowEnergy.dayMode).toBe('maintenance');

      const flagged = computeBurstAndMode({
        todayStr: '2026-12-08',
        rubricFlags: ['Output at cost: D1 is strong while D4 Nourishment is weak.']
      });
      expect(flagged.dayMode).toBe('maintenance');
    });
  });

  describe('computeWorkload14Days', () => {
    it('computes 14-day pressure math, includes in_progress tasks, and uses duration fallbacks', () => {
      const result = computeWorkload14Days({
        startDateStr: '2026-12-08',
        milestones: [{ id: 'm-msc', title: 'Target MSc Admission' }],
        tasks: [
          {
            id: 't1',
            title: 'Draft SOP intro',
            status: 'in_progress',
            deadline: '2026-12-08',
            estimated_minutes: 120,
            mental_load: 'high',
            milestone_id: 'm-msc'
          },
          {
            id: 't2',
            title: 'DAB Simulink check',
            status: 'scheduled',
            deadline: '2026-12-08',
            time_estimate_minutes: 90,
            mental_load: 'high'
          },
          {
            id: 't3',
            title: 'Inbox unestimated task',
            status: 'inbox',
            deadline: '2026-12-09',
            mental_load: 'low'
          },
          {
            id: 't4',
            title: 'Completed task ignored',
            status: 'done',
            deadline: '2026-12-08',
            estimated_minutes: 200,
            mental_load: 'high'
          },
          {
            id: 't5',
            title: 'Parked task ignored',
            status: 'parked',
            deadline: '2026-12-08',
            estimated_minutes: 200,
            mental_load: 'high'
          }
        ],
        dayStates: [{ day: '2026-12-10', unwell: true, energy_tier: 'Unwell' }],
        calendarEvents: [
          {
            // 10:00-18:00 IST (480m + 45m buffers = 525m busy -> 285m free)
            start_time: '2026-12-08T04:30:00Z',
            end_time: '2026-12-08T12:30:00Z',
            is_all_day: false,
            raw_payload: { calendar_name: 'Classes' }
          }
        ]
      });

      expect(result.days).toHaveLength(14);
      expect(result.todayMode).toBe('hyperfocus');

      const day0 = result.days[0];
      expect(day0.date).toBe('2026-12-08');
      expect(day0.freeMinutes).toBe(285);
      expect(day0.scheduledMinutes).toBe(210);
      expect(day0.heavyCount).toBe(2);
      expect(day0.pressureRatio).toBe(0.74);
      expect(day0.status).toBe('overloaded');
      expect(day0.overloadReasons.length).toBeGreaterThan(0);

      const day1 = result.days[1];
      expect(day1.date).toBe('2026-12-09');
      expect(day1.scheduledMinutes).toBe(30); // fallback 30m
      expect(day1.lowCount).toBe(1);
      expect(day1.status).toBe('balanced');

      const day2 = result.days[2];
      expect(day2.date).toBe('2026-12-10');
      expect(day2.mode).toBe('recovery');
      expect(day2.status).toBe('recovery');

      expect(result.pillarBalance.masters.minutes).toBe(120);
      expect(result.pillarBalance.research.minutes).toBe(90);
      expect(result.pillarBalance.other.minutes).toBe(30);
      expect(result.summary.overloadedDays).toBe(1);
      expect(result.summary.recoveryDays).toBe(1);
      expect(result.summary.unestimatedCount).toBe(1);
    });
  });
});
