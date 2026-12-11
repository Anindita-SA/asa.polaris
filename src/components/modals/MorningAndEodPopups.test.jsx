// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import MorningFocusPopup from './MorningFocusPopup';
import EodCheckinPopup from './EodCheckinPopup';
import * as offlineApi from '../../lib/offlineApi';
import { getLocalDateStr } from '../../data/blueprintSchedule';

const mockUser = { id: 'user-test-1' };

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser })
}));

vi.mock('../../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineInsert: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineUpsert: vi.fn(),
  generateUUID: vi.fn(() => '00000000-0000-4000-8000-000000000099')
}));

describe('MorningFocusPopup & EodCheckinPopup', () => {
  const today = getLocalDateStr();
  let originalFetch;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline'));

    offlineApi.offlineInsert.mockResolvedValue({ data: [{ id: 'new-id-1' }], error: null });
    offlineApi.offlineUpdate.mockResolvedValue({ data: [{}], error: null });
    offlineApi.offlineUpsert.mockResolvedValue({ data: [{}], error: null });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    globalThis.fetch = originalFetch;
  });

  it('MorningFocusPopup locks Slot 1, upserts day_state, sets localStorage, and saves cleanly when runner is offline', async () => {
    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') {
        return {
          data: [
            {
              id: 'task-anchor-1',
              user_id: mockUser.id,
              title: 'Finish Target MSc Portfolio',
              status: 'active',
              quadrant: 'urgent_important',
              estimated_minutes: 90
            }
          ],
          error: null
        };
      }
      return { data: [], error: null };
    });

    const events = [];
    const onChanged = () => events.push('polaris-tasks-changed');
    window.addEventListener('polaris-tasks-changed', onChanged);

    const onDismiss = vi.fn();
    render(<MorningFocusPopup onDismiss={onDismiss} />);

    expect(screen.getByText('What do you want to focus on today?')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Finish Target MSc Portfolio')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Maintenance/i }));
    fireEvent.click(screen.getByRole('button', { name: /Lock Today Focus/i }));

    await waitFor(() => {
      expect(offlineApi.offlineUpsert).toHaveBeenCalledWith(
        'day_state',
        expect.objectContaining({
          user_id: mockUser.id,
          day: today,
          energy_tier: 'Low',
          unwell: false
        })
      );
      expect(offlineApi.offlineUpsert).toHaveBeenCalledWith(
        'daily_plan',
        expect.objectContaining({
          user_id: mockUser.id,
          plan_date: today,
          slot: 1,
          task_id: 'task-anchor-1',
          locked: true,
          source: 'manual'
        })
      );
      expect(onDismiss).toHaveBeenCalled();
    });

    expect(localStorage.getItem('polaris_morning_focus_date')).toBe(today);
    expect(events).toContain('polaris-tasks-changed');
    window.removeEventListener('polaris-tasks-changed', onChanged);
  });

  it('MorningFocusPopup creates new task via offlineInsert and triggers local runner when reachable', async () => {
    offlineApi.offlineSelect.mockResolvedValue({ data: [], error: null });
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/status')) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (String(url).includes('/api/run')) {
        return { ok: true, status: 200, json: async () => ({ started: true }) };
      }
      return { ok: false, status: 404 };
    });

    const onDismiss = vi.fn();
    render(<MorningFocusPopup onDismiss={onDismiss} />);

    const input = screen.getByPlaceholderText(/Or type a new Hyperfocus Anchor task/i);
    fireEvent.change(input, { target: { value: 'Draft DAB Converter Paper' } });
    fireEvent.click(screen.getByRole('button', { name: /Lock Today Focus/i }));

    await waitFor(() => {
      expect(offlineApi.offlineInsert).toHaveBeenCalledWith(
        'tasks',
        expect.objectContaining({
          user_id: mockUser.id,
          title: 'Draft DAB Converter Paper'
        })
      );
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('http://127.0.0.1:4177/api/run'),
        expect.objectContaining({ method: 'POST' })
      );
      expect(onDismiss).toHaveBeenCalled();
    });
  });

  it('EodCheckinPopup loads logs with correct date columns and batch-saves habits, walk, anchor, tomorrow mode, and missed meals', async () => {
    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'habits') {
        return {
          data: [{ id: 'hab-1', user_id: mockUser.id, title: 'Read 20m' }],
          error: null
        };
      }
      if (table === 'habit_logs') {
        return { data: [], error: null };
      }
      if (table === 'workout_logs') {
        return { data: [], error: null };
      }
      if (table === 'daily_plan') {
        return {
          data: [{ id: 'plan-1', user_id: mockUser.id, plan_date: today, slot: 1, task_id: 't-1', status: 'planned' }],
          error: null
        };
      }
      if (table === 'tasks') {
        return {
          data: [{ id: 't-1', user_id: mockUser.id, title: 'Submit IELTS Prep', status: 'active' }],
          error: null
        };
      }
      if (table === 'meal_logs') {
        return {
          data: [{ id: 'meal-1', user_id: mockUser.id, log_date: today, meal_tag: 'breakfast', food_name: 'Oats' }],
          error: null
        };
      }
      return { data: [], error: null };
    });

    const onDismiss = vi.fn();
    render(<EodCheckinPopup onDismiss={onDismiss} />);

    await waitFor(() => {
      expect(screen.getByText('Read 20m')).toBeInTheDocument();
      expect(screen.getByText('Submit IELTS Prep')).toBeInTheDocument();
    });

    // Verify habit_logs queried with `date`, meal_logs & workout_logs with `log_date`
    expect(offlineApi.offlineSelect).toHaveBeenCalledWith('habit_logs', { user_id: mockUser.id, date: today });
    expect(offlineApi.offlineSelect).toHaveBeenCalledWith('meal_logs', { user_id: mockUser.id, log_date: today });
    expect(offlineApi.offlineSelect).toHaveBeenCalledWith('workout_logs', { user_id: mockUser.id, log_date: today });

    // Breakfast is already logged, so breakfast input should not appear; lunch should
    expect(screen.queryByLabelText('breakfast food name')).toBeNull();
    const lunchFood = screen.getByLabelText('lunch food name');
    const lunchKcal = screen.getByLabelText('lunch kcal');
    const lunchProtein = screen.getByLabelText('lunch protein');

    fireEvent.click(screen.getByRole('button', { name: /Walk \/ Movement/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hyperfocus Anchor/i }));
    fireEvent.click(screen.getByRole('button', { name: /Read 20m/i }));
    fireEvent.change(lunchFood, { target: { value: 'Dal Rice & Eggs' } });
    fireEvent.change(lunchKcal, { target: { value: '550' } });
    fireEvent.change(lunchProtein, { target: { value: '24' } });

    fireEvent.click(screen.getByRole('button', { name: /Save EOD Wrap/i }));

    await waitFor(() => {
      expect(offlineApi.offlineInsert).toHaveBeenCalledWith(
        'workout_logs',
        expect.objectContaining({
          user_id: mockUser.id,
          log_date: today,
          done: true
        })
      );
      expect(offlineApi.offlineInsert).toHaveBeenCalledWith(
        'habit_logs',
        expect.objectContaining({
          user_id: mockUser.id,
          habit_id: 'hab-1',
          date: today,
          completed: true
        })
      );
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'daily_plan',
        { id: 'plan-1', user_id: mockUser.id },
        expect.objectContaining({ status: 'cleared' })
      );
      expect(offlineApi.offlineInsert).toHaveBeenCalledWith(
        'meal_logs',
        expect.objectContaining({
          user_id: mockUser.id,
          log_date: today,
          meal_tag: 'lunch',
          food_name: 'Dal Rice & Eggs',
          kcal: 550,
          protein: 24,
          carbs: 0,
          fat: 0
        })
      );
      expect(onDismiss).toHaveBeenCalled();
    });

    expect(localStorage.getItem('polaris_eod_checkin_date')).toBe(today);
  });
});
