// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Dashboard from './Dashboard';
import * as offlineApi from '../lib/offlineApi';

const { mockUser, dashboardTestControl } = vi.hoisted(() => ({
  mockUser: { id: 'test-user-123' },
  dashboardTestControl: {
    throwCalendarChunkError: false,
    suspendFocusView: false
  }
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    profile: { id: mockUser.id, xp: 100 },
    updateProfile: vi.fn(),
    signOut: vi.fn()
  })
}));

vi.mock('../hooks/useRecurringTasks', () => ({
  useRecurringTasks: vi.fn()
}));

vi.mock('../hooks/useMorningBrief', () => ({
  useMorningBrief: () => ({ generateBrief: vi.fn(), isGenerating: false })
}));

vi.mock('../hooks/useMorningSequence', () => ({
  useMorningSequence: () => ({ stage: 'done', briefItems: [], markSparkSeen: vi.fn() })
}));

vi.mock('../lib/supabase', () => {
  const channelObj = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis()
  };
  return {
    supabase: {
      channel: vi.fn(() => channelObj),
      removeChannel: vi.fn(),
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: mockUser } } }),
        getUser: vi.fn().mockResolvedValue({ data: { user: mockUser } })
      }
    }
  };
});

vi.mock('../lib/llm', () => ({
  generateLlmResponse: vi.fn().mockResolvedValue({ choices: [{ message: { content: '{}' } }] }),
  getGroqKey: vi.fn().mockReturnValue('mock-key')
}));

vi.mock('../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineInsert: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineDelete: vi.fn(),
  offlineUpsert: vi.fn(),
  generateUUID: vi.fn(() => '00000000-0000-4000-8000-000000000001')
}));

vi.mock('../components/layout/Starfield', () => ({
  default: () => <div data-testid="starfield" />
}));

vi.mock('../components/graph/ConstellationGraph', () => ({
  default: React.forwardRef(({ isActive }, _ref) => (
    <div data-testid="constellation-graph" data-active={String(isActive)}>
      Constellation Graph
    </div>
  ))
}));

vi.mock('../components/layout/HUD', () => ({
  default: ({ activeView, setActiveView }) => (
    <nav data-testid="mock-hud" data-active-view={activeView}>
      <button type="button" onClick={() => setActiveView('graph')}>Constellation</button>
      <button type="button" onClick={() => setActiveView('day_guide')}>Day Guide</button>
      <button type="button" onClick={() => setActiveView('calendar')}>Calendar</button>
      <button type="button" onClick={() => setActiveView('focus')}>Focus</button>
    </nav>
  )
}));

vi.mock('../components/layout/BottomNav', () => ({
  default: () => null
}));

vi.mock('../components/layout/BottomSheet', () => ({
  default: () => null
}));

vi.mock('../components/panels/NodePanel', () => ({
  default: () => null
}));

vi.mock('../components/anchor/AnchorPanel', () => ({
  default: () => null
}));

vi.mock('../components/widgets/ProgressDashboard', () => ({
  default: () => null
}));

vi.mock('../components/widgets/PomodoroTimer', () => ({
  default: () => null
}));

vi.mock('../components/panels/RemindersPanel', () => ({
  default: () => null
}));

vi.mock('../components/widgets/SparkPopup', () => ({
  default: () => null
}));

vi.mock('../components/panels/CalendarView', () => ({
  default: () => {
    if (dashboardTestControl.throwCalendarChunkError) {
      throw new Error('Failed to fetch dynamically imported module');
    }
    if (dashboardTestControl.suspendFocusView) {
      throw new Promise(() => {});
    }
    return <div data-testid="calendar-view">Calendar View Content</div>;
  }
}));

vi.mock('../components/panels/FocusBoard', () => ({
  default: () => {
    if (dashboardTestControl.suspendFocusView) {
      throw new Promise(() => {});
    }
    return <div data-testid="focus-view">Focus Board Content</div>;
  }
}));

vi.mock('../components/TodaysTasksShuffle', () => ({
  default: () => <div data-testid="picks-subview">Today Picks Content</div>
}));

vi.mock('../components/views/DayBriefView', () => ({
  default: () => <div data-testid="brief-subview">Day Brief Content</div>
}));

vi.mock('../components/panels/FitnessBridge', () => ({
  default: () => <div data-testid="fitness-view">Fitness Bridge Content</div>
}));

describe('Dashboard Top-Level Navigation to Day Guide Matrix', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    dashboardTestControl.throwCalendarChunkError = false;
    dashboardTestControl.suspendFocusView = false;

    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') {
        return {
          data: [
            {
              id: 'task-1',
              user_id: mockUser.id,
              title: 'Matrix Integration Task',
              status: 'active',
              quadrant: 'urgent_important',
              estimated_minutes: 30,
              deadline: '2026-12-10'
            }
          ],
          error: null
        };
      }
      return { data: [], error: null };
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  const expectDayGuideMatrixVisible = async () => {
    await waitFor(
      () => {
        expect(screen.getByText('Urgent & Important')).toBeVisible();
        expect(screen.getByText('Important, Not Urgent')).toBeVisible();
        expect(screen.getByText('Matrix Integration Task')).toBeVisible();
      },
      { timeout: 20000 }
    );
  };

  it('switches from graph -> calendar -> day_guide and renders Matrix quadrants visibly', async () => {
    render(<Dashboard />);

    expect(screen.getByTestId('constellation-graph')).toHaveAttribute('data-active', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    await waitFor(
      () => {
        expect(screen.getByTestId('calendar-view')).toBeVisible();
      },
      { timeout: 10000 }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Day Guide' }));
    await expectDayGuideMatrixVisible();
  }, 25000);

  it('switches from initial calendar view -> day_guide and renders Matrix quadrants visibly', async () => {
    localStorage.setItem('polaris_active_view', 'calendar');
    render(<Dashboard />);

    await waitFor(
      () => {
        expect(screen.getByTestId('calendar-view')).toBeVisible();
      },
      { timeout: 10000 }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Day Guide' }));
    await expectDayGuideMatrixVisible();
  }, 25000);

  it('switches from graph -> day_guide and renders Matrix quadrants visibly', async () => {
    render(<Dashboard />);

    fireEvent.click(screen.getByRole('button', { name: 'Day Guide' }));
    await expectDayGuideMatrixVisible();
  }, 25000);

  it('recovers cleanly into day_guide when an earlier view triggered a chunk error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dashboardTestControl.throwCalendarChunkError = true;

    render(<Dashboard />);

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    await waitFor(
      () => {
        expect(screen.getByText('Updating Feature View...')).toBeVisible();
      },
      { timeout: 10000 }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Day Guide' }));
    await expectDayGuideMatrixVisible();
    expect(screen.queryByText('Updating Feature View...')).toBeNull();

    consoleSpy.mockRestore();
  }, 25000);

  it('isolates pending Suspense from another view when switching to day_guide', async () => {
    dashboardTestControl.suspendFocusView = true;

    render(<Dashboard />);

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    await waitFor(
      () => {
        expect(screen.getByText('Loading view...')).toBeVisible();
      },
      { timeout: 10000 }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Day Guide' }));
    await expectDayGuideMatrixVisible();
    expect(screen.queryByText('Loading view...')).toBeNull();
  }, 25000);

  it('opens EodCheckinPopup immediately on ?eod=1 and switches to fitness on ?tab=fuel without stacking modals', async () => {
    const originalUrl = window.location.href;
    window.history.pushState({}, '', '/?eod=1&tab=fuel');

    render(<Dashboard />);

    await waitFor(() => {
      expect(screen.getByTestId('fitness-view')).toBeVisible();
      expect(screen.getByText(/EOD Daily Goal & Meal Wrap/i)).toBeVisible();
    });
    expect(screen.queryByText('What do you want to focus on today?')).toBeNull();

    window.history.pushState({}, '', originalUrl);
  }, 25000);

  it('opens MorningFocusPopup and EodCheckinPopup via window events without stacking', async () => {
    const today = new Date().toLocaleDateString('en-CA');
    localStorage.setItem('polaris_morning_focus_date', today);
    localStorage.setItem('polaris_eod_checkin_date', today);

    render(<Dashboard />);

    expect(screen.queryByText('What do you want to focus on today?')).toBeNull();
    expect(screen.queryByText(/EOD Daily Goal & Meal Wrap/i)).toBeNull();

    fireEvent(window, new CustomEvent('open-morning-focus'));
    await waitFor(() => {
      expect(screen.getByText('What do you want to focus on today?')).toBeVisible();
    });
    expect(screen.queryByText(/EOD Daily Goal & Meal Wrap/i)).toBeNull();

    fireEvent(window, new CustomEvent('open-eod-checkin'));
    await waitFor(() => {
      expect(screen.getByText(/EOD Daily Goal & Meal Wrap/i)).toBeVisible();
    });
    expect(screen.queryByText('What do you want to focus on today?')).toBeNull();
  }, 25000);
});
