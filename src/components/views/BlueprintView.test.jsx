// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import BlueprintView from './BlueprintView';
import * as offlineApi from '../../lib/offlineApi';

const { mockUser, mockSupabaseState } = vi.hoisted(() => ({
  mockUser: { id: 'user-blueprint-1' },
  mockSupabaseState: {
    rows: [],
    error: null,
  },
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => {
      const chain = {
        select: vi.fn(() => chain),
        eq: vi.fn(() => chain),
        order: vi.fn(() => chain),
        limit: vi.fn(async () => ({
          data: mockSupabaseState.rows,
          error: mockSupabaseState.error,
        })),
      };
      return chain;
    }),
  },
}));

vi.mock('../../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineUpsert: vi.fn(),
  generateUUID: vi.fn(() => 'uuid-day-state-1'),
}));

describe('BlueprintView (14-Day Workload & Rhythm Map)', () => {
  const anchor = '2026-12-08';
  let dbTasks = [];
  let dbMilestones = [];
  let dbEvents = [];
  let dbDayStates = [];
  let dbPomodoros = [];

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockSupabaseState.rows = [];
    mockSupabaseState.error = null;

    dbTasks = [
      {
        id: 'task-heavy-1',
        user_id: mockUser.id,
        title: 'Target MSc SOP Final Draft',
        status: 'active',
        mental_load: 'high',
        estimated_minutes: 120,
        deadline: '2026-12-08',
        milestone_id: 'ms-1',
      },
      {
        id: 'task-heavy-2',
        user_id: mockUser.id,
        title: 'DAB Converter EMC Simulation',
        status: 'scheduled',
        mental_load: 'high',
        estimated_minutes: 120,
        deadline: '2026-12-08',
        milestone_id: 'ms-2',
      },
      {
        id: 'task-low-1',
        user_id: mockUser.id,
        title: 'Log gym session and protein intake',
        status: 'active',
        mental_load: 'low',
        estimated_minutes: 30,
        deadline: '2026-12-09',
      },
    ];

    dbMilestones = [
      { id: 'ms-1', user_id: mockUser.id, title: 'Target MSc Application', deadline: '2026-12-15', status: 'active' },
      { id: 'ms-2', user_id: mockUser.id, title: 'Power Electronics Paper', deadline: '2026-12-18', status: 'active' },
    ];

    dbEvents = [
      {
        id: 'evt-1',
        user_id: mockUser.id,
        summary: 'Lab & Lecture Block',
        start_time: '2026-12-08T03:30:00.000Z', // 09:00 IST
        end_time: '2026-12-08T09:30:00.000Z',   // 15:00 IST
        is_all_day: false,
      },
    ];

    dbDayStates = [];
    dbPomodoros = [
      { id: 'pomo-1', user_id: mockUser.id, date: '2026-12-07', duration_minutes: 180 },
      { id: 'pomo-2', user_id: mockUser.id, date: '2026-12-06', duration_minutes: 160 },
    ];

    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') return { data: JSON.parse(JSON.stringify(dbTasks)), error: null };
      if (table === 'milestones') return { data: JSON.parse(JSON.stringify(dbMilestones)), error: null };
      if (table === 'calendar_events') return { data: JSON.parse(JSON.stringify(dbEvents)), error: null };
      if (table === 'day_state') return { data: JSON.parse(JSON.stringify(dbDayStates)), error: null };
      if (table === 'pomodoro_logs') return { data: JSON.parse(JSON.stringify(dbPomodoros)), error: null };
      return { data: [], error: null };
    });
    offlineApi.offlineUpdate.mockResolvedValue({ data: [], error: null });
    offlineApi.offlineUpsert.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders 14-Day Workload & Rhythm Map, Burst & Recovery Meter, and Life-Pillar Balance', async () => {
    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByText(/14-Day Workload & Rhythm Map/i)).toBeVisible();
    });

    expect(screen.getByText(/Burst & Recovery Meter/i)).toBeVisible();
    expect(screen.getByText(/Life-Pillar Balance/i)).toBeVisible();
    expect(screen.getByText("Master's")).toBeVisible();
    expect(screen.getByText('FYP / Research')).toBeVisible();
    expect(screen.getByText('Health')).toBeVisible();

    // 14 days rendered from 2026-12-08 to 2026-12-21
    expect(screen.getByTestId('blueprint-day-2026-12-08')).toBeVisible();
    expect(screen.getByTestId('blueprint-day-2026-12-21')).toBeVisible();
    expect(screen.getByText('All Days (14)')).toBeVisible();
  });

  it('calculates live pressure and shows overload warning when >1 heavy task or pressure > 1.0', async () => {
    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByTestId('blueprint-day-2026-12-08')).toBeVisible();
    });

    const todayCard = screen.getByTestId('blueprint-day-2026-12-08');
    expect(todayCard).toHaveTextContent(/Overload Warning/i);
    expect(todayCard).toHaveTextContent(/Heavy: 2/i);
    expect(todayCard).toHaveTextContent(/OVERLOADED/i);
  });

  it('upserts day_state when Mark Maintenance/Recovery is clicked', async () => {
    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByTestId('blueprint-day-2026-12-08')).toBeVisible();
    });

    const buttons = screen.getAllByRole('button', { name: /Mark Maintenance\/Recovery/i });
    fireEvent.click(buttons[0]);

    await waitFor(() => {
      expect(offlineApi.offlineUpsert).toHaveBeenCalledWith(
        'day_state',
        expect.objectContaining({
          user_id: mockUser.id,
          day: anchor,
          unwell: true,
        })
      );
    });
  });

  it('spreads excess tasks from an overloaded day to the next open low-load day', async () => {
    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Spread Overloaded Day/i })).toBeVisible();
    });

    fireEvent.click(screen.getByRole('button', { name: /Spread Overloaded Day/i }));

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-heavy-2' },
        { deadline: '2026-12-09' }
      );
    });
  });

  it('parks a task with status=parked and quadrant=null when Park is clicked', async () => {
    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByText('Target MSc SOP Final Draft')).toBeVisible();
    });

    const parkButtons = screen.getAllByRole('button', { name: /^Park$/i });
    fireEvent.click(parkButtons[0]);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-heavy-1' },
        { status: 'parked', quadrant: null }
      );
    });
  });

  it('filters by Overloaded and Milestones and falls back to localStorage snapshot', async () => {
    localStorage.setItem(
      'polaris_workload_snapshot',
      JSON.stringify({
        snapshot_date: '2026-12-08',
        burst_streak: 3,
        active_flags: ['Overload: 3d >=150m streak'],
      })
    );
    mockSupabaseState.error = new Error('offline');

    render(<BlueprintView anchorDate={anchor} />);

    await waitFor(() => {
      expect(screen.getByText(/3d heavy streak/i)).toBeVisible();
    });

    fireEvent.click(screen.getByRole('button', { name: /Overloaded \(/i }));
    expect(screen.getByTestId('blueprint-day-2026-12-08')).toBeVisible();
    expect(screen.queryByTestId('blueprint-day-2026-12-09')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Milestones/i }));
    expect(screen.getByTestId('blueprint-day-2026-12-15')).toBeVisible();
    expect(screen.queryByTestId('blueprint-day-2026-12-08')).toBeNull();
  });
});
