// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import TodaysTasksShuffle from './TodaysTasksShuffle';
import * as offlineApi from '../lib/offlineApi';

const mockUser = { id: 'user-polaris-1' };
const mockCreatePolarisFocusBlock = vi.fn();
const mockSyncNow = vi.fn();

let mockCalendarSyncState = {
  syncedEvents: [],
  isSyncing: false,
  lastSyncedAt: null,
  syncNow: mockSyncNow,
  createPolarisFocusBlock: mockCreatePolarisFocusBlock
};

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    providerToken: 'mock-google-token'
  })
}));

vi.mock('../hooks/useGoogleCalendarSync', () => ({
  useGoogleCalendarSync: () => mockCalendarSyncState
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({ data: [], error: null })
          }))
        }))
      }))
    }))
  }
}));

vi.mock('../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineUpsert: vi.fn(),
  offlineInsert: vi.fn(),
  offlineDelete: vi.fn()
}));

function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowStr() {
  const now = new Date();
  return getLocalDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

describe('TodaysTasksShuffle', () => {
  const todayStr = getLocalDateStr();
  const tomorrowStr = getTomorrowStr();

  const sampleTasks = [
    {
      id: 'task-anchor',
      user_id: mockUser.id,
      title: 'Draft Target MSc IPD Motivation Letter',
      status: 'active',
      quadrant: 'urgent_important',
      mental_load: 'high',
      estimated_minutes: 90,
      deadline: todayStr,
      parent_task_id: null,
      milestone_id: 'ms-1'
    },
    {
      id: 'task-admin-1',
      user_id: mockUser.id,
      title: 'Email registrar for transcript stamp',
      status: 'active',
      quadrant: 'urgent_not_important',
      mental_load: 'low',
      estimated_minutes: 15,
      category: 'reminders',
      deadline: todayStr,
      parent_task_id: null
    },
    {
      id: 'task-admin-2',
      user_id: mockUser.id,
      title: 'Pay hostel mess bill',
      status: 'active',
      quadrant: 'important_not_urgent',
      mental_load: 'low',
      estimated_minutes: 10,
      category: 'upkeep',
      deadline: null,
      parent_task_id: null
    },
    {
      id: 'task-admin-3',
      user_id: mockUser.id,
      title: 'Organize desk cables',
      status: 'active',
      quadrant: 'neither',
      mental_load: 'low',
      estimated_minutes: 20,
      category: 'upkeep',
      deadline: null,
      parent_task_id: null
    }
  ];

  const sampleMilestones = [
    { id: 'ms-1', user_id: mockUser.id, title: 'Target MSc Application Submission' }
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    mockCreatePolarisFocusBlock.mockResolvedValue({
      event: { id: 'gcal-focus-1', summary: 'Draft Target MSc IPD Motivation Letter' },
      calendarId: 'polaris-cal-id',
      error: null
    });

    offlineApi.offlineUpdate.mockResolvedValue({ data: [{}], error: null });
    offlineApi.offlineUpsert.mockResolvedValue({ data: [{}], error: null });

    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') return { data: sampleTasks, error: null };
      if (table === 'milestones') return { data: sampleMilestones, error: null };
      if (table === 'calendar_events') return { data: [], error: null };
      if (table === 'day_state') return { data: [], error: null };
      if (table === 'pomodoro_logs') return { data: [], error: null };
      return { data: [], error: null };
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Hyperfocus Anchor + 2 small support tasks and True Free Window bar', async () => {
    render(<TodaysTasksShuffle />);

    await waitFor(() => {
      expect(screen.getByText('Hyperfocus Day')).toBeInTheDocument();
    });

    expect(screen.getByText("Today's True Free Window")).toBeInTheDocument();
    expect(screen.getByText('Slot 1 - Hyperfocus Anchor (~80% Focus)')).toBeInTheDocument();
    expect(screen.getByText('Draft Target MSc IPD Motivation Letter')).toBeInTheDocument();
    expect(screen.getByText('Slots 2-3 - Admin & Support Tasks')).toBeInTheDocument();
    expect(screen.getByText('Email registrar for transcript stamp')).toBeInTheDocument();
    expect(screen.getByText('Pay hostel mess bill')).toBeInTheDocument();
    expect(screen.queryByText('Organize desk cables')).not.toBeInTheDocument();
  });

  it('renders Maintenance mode with 3 sweep tasks when day_state is Low energy', async () => {
    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') return { data: sampleTasks, error: null };
      if (table === 'milestones') return { data: sampleMilestones, error: null };
      if (table === 'day_state') {
        return {
          data: [{ id: 'ds-1', user_id: mockUser.id, day: todayStr, energy_tier: 'Low', unwell: false }],
          error: null
        };
      }
      return { data: [], error: null };
    });

    render(<TodaysTasksShuffle />);

    await waitFor(() => {
      expect(screen.getByText('Maintenance Day')).toBeInTheDocument();
    });

    expect(screen.getByText('Maintenance Day Active - Heavy Anchor Paused')).toBeInTheDocument();
    expect(screen.getByText('Maintenance Sweep (3 Low-Load Tasks)')).toBeInTheDocument();
    expect(screen.getByText('Email registrar for transcript stamp')).toBeInTheDocument();
    expect(screen.getByText('Pay hostel mess bill')).toBeInTheDocument();
    expect(screen.getByText('Organize desk cables')).toBeInTheDocument();
  });

  it('updates day_state when toggling Maintenance mode', async () => {
    render(<TodaysTasksShuffle />);

    await waitFor(() => {
      expect(screen.getByText('Hyperfocus Day')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Maintenance' }));

    await waitFor(() => {
      expect(offlineApi.offlineUpsert).toHaveBeenCalledWith(
        'day_state',
        expect.objectContaining({
          user_id: mockUser.id,
          day: todayStr,
          energy_tier: 'Low',
          unwell: false
        })
      );
    });
  });

  it('defers and parks tasks with explicit user_id filter', async () => {
    render(<TodaysTasksShuffle />);

    await waitFor(() => {
      expect(screen.getByText('Draft Target MSc IPD Motivation Letter')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Defer Tomorrow' }));

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-anchor', user_id: mockUser.id },
        { deadline: tomorrowStr }
      );
    });

    const parkButtons = screen.getAllByRole('button', { name: 'Park' });
    fireEvent.click(parkButtons[0]);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-anchor', user_id: mockUser.id },
        { status: 'parked', quadrant: null }
      );
    });
  });

  it('calls createPolarisFocusBlock when clicking Block in GCal', async () => {
    render(<TodaysTasksShuffle />);

    await waitFor(() => {
      expect(screen.getByText('Draft Target MSc IPD Motivation Letter')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Block in GCal' }));

    await waitFor(() => {
      expect(mockCreatePolarisFocusBlock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Draft Target MSc IPD Motivation Letter',
          startIso: expect.any(String),
          endIso: expect.any(String)
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText(/Blocked on Polaris calendar/i)).toBeInTheDocument();
    });
  });
});
