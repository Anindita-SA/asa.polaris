// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import DayGuideView from './DayGuideView';
import { getFloatDuration } from './MatrixCanvasView';
import * as offlineApi from '../../lib/offlineApi';

const { mockUser, control, mockSnapshotState } = vi.hoisted(() => ({
  mockUser: { id: 'test-user-123' },
  control: {
    suspendBlueprint: false
  },
  mockSnapshotState: {
    rows: [],
    error: null
  }
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser })
}));

vi.mock('../../lib/supabase', () => {
  const channelObj = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis()
  };
  return {
    supabase: {
      channel: vi.fn(() => channelObj),
      removeChannel: vi.fn(),
      from: vi.fn(() => {
        const chain = {
          select: vi.fn(() => chain),
          eq: vi.fn(() => chain),
          order: vi.fn(() => chain),
          limit: vi.fn(async () => ({
            data: mockSnapshotState.rows,
            error: mockSnapshotState.error
          }))
        };
        return chain;
      }),
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: mockUser } } }),
        getUser: vi.fn().mockResolvedValue({ data: { user: mockUser } })
      }
    }
  };
});

vi.mock('../../lib/llm', () => ({
  generateLlmResponse: vi.fn().mockResolvedValue({ choices: [{ message: { content: '{}' } }] }),
  getGroqKey: vi.fn().mockReturnValue('mock-key')
}));

vi.mock('../../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineInsert: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineDelete: vi.fn(),
  offlineUpsert: vi.fn(),
  generateUUID: vi.fn(() => '00000000-0000-4000-8000-000000000001')
}));

vi.mock('../TodaysTasksShuffle', () => ({
  default: () => <div data-testid="picks-subview">Today Picks Content</div>
}));

vi.mock('./BlueprintView', () => ({
  default: () => {
    if (control.suspendBlueprint) {
      throw new Promise(() => {});
    }
    return <div data-testid="blueprint-subview">Reality Blueprint Content</div>;
  }
}));

vi.mock('./DayBriefView', () => ({
  default: () => <div data-testid="brief-subview">Day Brief Content</div>
}));

describe('DayGuideView & Matrix Tab Transitions', () => {
  let dbTasks = [];

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    control.suspendBlueprint = false;
    mockSnapshotState.rows = [];
    mockSnapshotState.error = null;

    dbTasks = [
      {
        id: 'task-1',
        user_id: mockUser.id,
        title: 'Deploy Polaris Alpha',
        status: 'active',
        quadrant: 'urgent_important',
        notes: 'Crucial release notes',
        estimated_minutes: 45,
        category: 'normal',
        deadline: '2026-12-10'
      },
      {
        id: 'task-2',
        user_id: mockUser.id,
        title: 'Write RL Survey Outline',
        status: 'active',
        quadrant: 'important_not_urgent',
        notes: 'Academic roadmap',
        estimated_minutes: 60,
        category: 'normal',
        deadline: '2026-12-14'
      }
    ];

    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') {
        return { data: JSON.parse(JSON.stringify(dbTasks)), error: null };
      }
      return { data: [], error: null };
    });
    offlineApi.offlineInsert.mockResolvedValue({ data: [], error: null });
    offlineApi.offlineUpdate.mockResolvedValue({ data: [], error: null });
    offlineApi.offlineDelete.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  const expectMatrixVisible = async () => {
    await waitFor(
      () => {
        expect(screen.getByText('Urgent & Important')).toBeVisible();
        expect(screen.getByText('Important, Not Urgent')).toBeVisible();
        expect(screen.getByText('Urgent, Not Important')).toBeVisible();
        expect(screen.getByText('Neither Urgent nor Important')).toBeVisible();
        expect(screen.getByText('Deploy Polaris Alpha')).toBeVisible();
      },
      { timeout: 4000 }
    );
    expect(screen.queryByText('Loading...')).toBeNull();
  };

  const getDesktopTabButton = (title) => screen.getByTitle(title);

  it('cold mount renders Matrix quadrants visibly and synchronously without Suspense fallback', async () => {
    render(<DayGuideView />);

    expect(screen.getByText('Urgent & Important')).toBeVisible();
    expect(screen.queryByText('Loading...')).toBeNull();

    await expectMatrixVisible();
  });

  it('recovers Matrix visibility across MATRIX -> PICKS -> MATRIX transitions', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton("TODAY'S PICKS"));
    await waitFor(() => {
      expect(screen.getByTestId('picks-subview')).toBeVisible();
    });

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('recovers Matrix visibility across MATRIX -> BLUEPRINT -> MATRIX transitions', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton('REALITY BLUEPRINT'));
    await waitFor(() => {
      expect(screen.getByTestId('blueprint-subview')).toBeVisible();
    });

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('recovers Matrix visibility across MATRIX -> BRIEF -> MATRIX transitions', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton('DAY BRIEF'));
    await waitFor(() => {
      expect(screen.getByTestId('brief-subview')).toBeVisible();
    });

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('recovers Matrix visibility across MATRIX -> AUDITOR -> MATRIX transitions', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton('AI AUDITOR'));
    await waitFor(() => {
      expect(screen.getByText(/Audit & Sustainability Pulse/i)).toBeVisible();
    });

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('renders Rubric v2 D1-D5 cards, live task health, flags, trajectory, pillar summary, and refreshes snapshot', async () => {
    dbTasks.push({
      id: 'task-3',
      user_id: mockUser.id,
      title: 'Unestimated Inbox Task',
      status: 'inbox',
      quadrant: null,
      deadline: '2020-01-01',
      category: 'normal'
    });

    mockSnapshotState.rows = [
      {
        snapshot_date: '2026-12-08',
        day_mode: 'maintenance',
        burst_streak: 2,
        rubric_scores: {
          dimensions: {
            d1: { score: 16, max: 20, status: 'Good', metricsSummary: '180 min focus' },
            d2: { score: 18, max: 25, status: 'Fair', metricsSummary: '2 milestones on pace' },
            d3: { score: 15, max: 20, status: 'Fair', metricsSummary: '1 overdue task' },
            d4: { score: 12, max: 15, status: 'Good', metricsSummary: 'Protein on target' },
            d5: { score: 14, max: 20, status: 'Fair', metricsSummary: '85% estimated' }
          }
        },
        active_flags: [
          'Sustainability partly measured: no sleep, mood or workout data.',
          'Output at cost: lower tomorrow primaries to max 1 High load.'
        ],
        pillar_balance: {
          masters: 120,
          research: 90,
          income: 30,
          health: 45,
          other: 15
        }
      }
    ];

    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton('AI AUDITOR'));

    await waitFor(() => {
      expect(screen.getByText(/Audit & Sustainability Pulse/i)).toBeVisible();
      expect(screen.getByTestId('rubric-card-d1')).toHaveTextContent('16');
    });

    expect(screen.getByTestId('rubric-card-d2')).toHaveTextContent('18');
    expect(screen.getByTestId('rubric-card-d3')).toHaveTextContent('15');
    expect(screen.getByTestId('rubric-card-d4')).toHaveTextContent('12');
    expect(screen.getByTestId('rubric-card-d5')).toHaveTextContent('14');
    expect(screen.getByText('Unestimated')).toBeVisible();
    expect(screen.getByText('Inbox Leakage')).toBeVisible();
    expect(screen.getByText('Overdue')).toBeVisible();
    expect(screen.getByText('Active Burst Streak')).toBeVisible();
    expect(screen.getAllByText(/Output at cost/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/5-Day Rubric Trajectory/i)).toBeVisible();
    expect(screen.getByText(/Pillar Summary/i)).toBeVisible();

    const refreshBtn = screen.getByRole('button', { name: /Refresh Snapshot/i });
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(screen.getByTestId('rubric-card-d1')).toHaveTextContent('16');
    });
  });

  it('handles rapid sub-tab switches back to MATRIX without getting stuck hidden or blank', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton("TODAY'S PICKS"));
    fireEvent.click(getDesktopTabButton('REALITY BLUEPRINT'));
    fireEvent.click(getDesktopTabButton('AI AUDITOR'));
    fireEvent.click(getDesktopTabButton('DAY BRIEF'));
    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));

    await expectMatrixVisible();
  });

  it('switches cleanly to MATRIX even when a lazy sub-tab is still suspended', async () => {
    control.suspendBlueprint = true;
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent.click(getDesktopTabButton('REALITY BLUEPRINT'));
    await waitFor(() => {
      expect(screen.getByText('Loading...')).toBeVisible();
    });

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('starts on brief when polaris_pending_day_guide_tab is set and switches cleanly to MATRIX', async () => {
    sessionStorage.setItem('polaris_pending_day_guide_tab', 'brief');
    render(<DayGuideView />);

    await waitFor(() => {
      expect(screen.getByTestId('brief-subview')).toBeVisible();
    });
    expect(sessionStorage.getItem('polaris_pending_day_guide_tab')).toBeNull();

    fireEvent.click(getDesktopTabButton('CONSTELLATION MATRIX'));
    await expectMatrixVisible();
  });

  it('handles nav-day-brief and nav-task-details events cleanly', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    fireEvent(window, new CustomEvent('nav-day-brief'));
    await waitFor(() => {
      expect(screen.getByTestId('brief-subview')).toBeVisible();
    });

    fireEvent(window, new CustomEvent('nav-task-details', { detail: { taskId: 'task-1' } }));
    await expectMatrixVisible();
  });

  it('filters polaris-tasks-changed events by table while preserving no-detail compatibility', async () => {
    render(<DayGuideView />);
    await expectMatrixVisible();

    const initialTaskSelectCalls = offlineApi.offlineSelect.mock.calls.filter(
      ([table]) => table === 'tasks'
    ).length;

    // Non-matrix tables should be ignored
    fireEvent(window, new CustomEvent('polaris-tasks-changed', { detail: { table: 'morning_briefs' } }));
    fireEvent(window, new CustomEvent('polaris-tasks-changed', { detail: { table: 'daily_tasks' } }));
    expect(
      offlineApi.offlineSelect.mock.calls.filter(([table]) => table === 'tasks').length
    ).toBe(initialTaskSelectCalls);

    // Relevant tables should trigger fetchTasks
    fireEvent(window, new CustomEvent('polaris-tasks-changed', { detail: { table: 'tasks' } }));
    await waitFor(() => {
      expect(
        offlineApi.offlineSelect.mock.calls.filter(([table]) => table === 'tasks').length
      ).toBe(initialTaskSelectCalls + 1);
    });

    fireEvent(window, new CustomEvent('polaris-tasks-changed', { detail: { table: 'milestones' } }));
    await waitFor(() => {
      expect(
        offlineApi.offlineSelect.mock.calls.filter(([table]) => table === 'tasks').length
      ).toBe(initialTaskSelectCalls + 2);
    });

    // Backward-compatible dispatch without detail.table should still trigger fetchTasks
    fireEvent(window, new CustomEvent('polaris-tasks-changed'));
    await waitFor(() => {
      expect(
        offlineApi.offlineSelect.mock.calls.filter(([table]) => table === 'tasks').length
      ).toBe(initialTaskSelectCalls + 3);
    });
  });

  it('keeps Matrix canvas min-h-0 min-w-0 and caps mobile sidebar height', async () => {
    const { container } = render(<DayGuideView />);
    await expectMatrixVisible();

    const canvasSurface = container.querySelector('[data-role="canvas"]');
    expect(canvasSurface.parentElement.className).toContain('min-h-0');
    expect(canvasSurface.parentElement.className).toContain('min-w-0');

    const aside = container.querySelector('aside');
    expect(aside.className).toContain('max-h-[45vh]');
    expect(aside.className).toContain('md:max-h-none');
  });

  it('computes deterministic float animation durations from task id', () => {
    const d1 = getFloatDuration('task-alpha', 1.5);
    const d2 = getFloatDuration('task-alpha', 1.5);
    expect(d1).toBe(d2);
    expect(d1).toBeGreaterThanOrEqual(1.5);
    expect(d1).toBeLessThan(2.0);

    const d3 = getFloatDuration('task-beta', 1.8);
    expect(d3).toBeGreaterThanOrEqual(1.8);
    expect(d3).toBeLessThan(2.3);
  });

  it('shows Offline / Tablet Mode fallback in AuditorPanel when local runner is unreachable', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Connection refused'));

    render(<DayGuideView />);
    fireEvent.click(screen.getByRole('button', { name: 'AUDITOR' }));

    await waitFor(() => {
      expect(screen.getByTestId('local-agent-runner-bar')).toBeInTheDocument();
      expect(screen.getByText('Offline / Tablet Mode')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Run Audit & Workload/i })).toBeNull();

    globalThis.fetch = origFetch;
  });

  it('shows Local Agent Runner controls, streams logs, and toggles report viewer when reachable', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('/api/status')) {
        return { ok: true, status: 200, json: async () => ({ running: false }) };
      }
      if (s.includes('/api/report')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ report_markdown: '# Daily Audit Report\nAll systems nominal.' })
        };
      }
      if (s.includes('/api/run')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ output: 'Audit + Workload completed cleanly.' })
        };
      }
      return { ok: false, status: 404 };
    });

    render(<DayGuideView />);
    fireEvent.click(screen.getByRole('button', { name: 'AUDITOR' }));

    await waitFor(() => {
      expect(screen.getByText('Connected (127.0.0.1:4177)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Run Audit & Workload/i })).toBeInTheDocument();
      expect(screen.getByTestId('task-audit-report-viewer')).toHaveTextContent('Daily Audit Report');
    });

    expect(JSON.parse(localStorage.getItem('polaris_local_audit_report_v1')).markdown).toContain('Daily Audit Report');

    fireEvent.click(screen.getByRole('button', { name: /Hide Report/i }));
    expect(screen.queryByTestId('task-audit-report-viewer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /View Report/i }));
    expect(screen.getByTestId('task-audit-report-viewer')).toHaveTextContent('Daily Audit Report');

    fireEvent.click(screen.getByRole('button', { name: /Run Audit & Workload/i }));
    await waitFor(() => {
      expect(screen.getByTestId('runner-log-viewer')).toHaveTextContent('Audit + Workload completed cleanly.');
    });

    globalThis.fetch = origFetch;
  });

  it('loads a local task_audit_report.md file into browser-only cache when runner is offline', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 503 }));

    render(<DayGuideView />);
    fireEvent.click(screen.getByRole('button', { name: 'AUDITOR' }));

    await waitFor(() => {
      expect(screen.getByText('Offline / Tablet Mode')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Open Local Report \(\.md\)/i })).toBeInTheDocument();
    });

    const input = screen.getByTestId('local-report-file-input');
    const file = {
      name: 'task_audit_report.md',
      text: async () => '# Daily Polaris Task Audit Report\n## 1. Executive Summary\n- Capacity: 45%'
    };
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByTestId('task-audit-report-viewer')).toHaveTextContent('Daily Polaris Task Audit Report');
      expect(screen.getByTestId('task-audit-report-viewer')).toHaveTextContent('Capacity: 45%');
    });

    expect(JSON.parse(localStorage.getItem('polaris_local_audit_report_v1')).source).toBe('Local File (task_audit_report.md)');
    globalThis.fetch = origFetch;
  });
});
