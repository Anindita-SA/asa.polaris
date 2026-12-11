// @vitest-environment jsdom
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  useUserSettings,
  USER_SETTINGS_STORAGE_KEY,
  USER_SETTINGS_EVENT,
  DEFAULT_FEATURE_FLAGS
} from './useUserSettings';
import {
  NOTIFICATION_SETTINGS_STORAGE_KEY,
  NOTIFICATION_SETTINGS_EVENT,
  DEFAULT_NOTIFICATION_SETTINGS
} from './useNotificationSettings';
import { supabase } from '../lib/supabase';

const mockUser = { id: 'test-user-123' };

vi.mock('./useAuth', () => ({
  useAuth: () => ({ user: mockUser })
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn()
  }
}));

describe('useUserSettings hook', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    supabase.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
        })
      }),
      upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
      insert: vi.fn().mockResolvedValue({ data: null, error: null })
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('provides default feature flags and notification settings when localStorage is empty', () => {
    const { result } = renderHook(() => useUserSettings());

    expect(result.current.featureFlags).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(result.current.featureFlags.opportunity_scout_paused).toBe(false);
    expect(result.current.featureFlags.morning_brief_scout_paused).toBe(false);
    expect(result.current.notificationSettings).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  });

  it('updates feature flag, saves to localStorage, and dispatches custom event', () => {
    const listener = vi.fn();
    window.addEventListener(USER_SETTINGS_EVENT, listener);

    const { result } = renderHook(() => useUserSettings());

    act(() => {
      result.current.updateFeatureFlag('auto_quadrant_suggest', true);
    });

    expect(result.current.featureFlags.auto_quadrant_suggest).toBe(true);

    const stored = JSON.parse(localStorage.getItem(USER_SETTINGS_STORAGE_KEY) || '{}');
    expect(stored.featureFlags.auto_quadrant_suggest).toBe(true);

    expect(listener).toHaveBeenCalled();
    window.removeEventListener(USER_SETTINGS_EVENT, listener);
  });

  it('updates notification settings and syncs to both storage keys and events', () => {
    const userSettingsListener = vi.fn();
    const notifSettingsListener = vi.fn();
    window.addEventListener(USER_SETTINGS_EVENT, userSettingsListener);
    window.addEventListener(NOTIFICATION_SETTINGS_EVENT, notifSettingsListener);

    const { result } = renderHook(() => useUserSettings());

    act(() => {
      result.current.updateNotificationSettings({ taskMode: 'consolidated', masterMuted: true });
    });

    expect(result.current.notificationSettings.taskMode).toBe('consolidated');
    expect(result.current.notificationSettings.masterMuted).toBe(true);

    const storedUser = JSON.parse(localStorage.getItem(USER_SETTINGS_STORAGE_KEY) || '{}');
    expect(storedUser.notificationSettings.taskMode).toBe('consolidated');

    const storedNotif = JSON.parse(localStorage.getItem(NOTIFICATION_SETTINGS_STORAGE_KEY) || '{}');
    expect(storedNotif.taskMode).toBe('consolidated');

    expect(userSettingsListener).toHaveBeenCalled();
    expect(notifSettingsListener).toHaveBeenCalled();

    window.removeEventListener(USER_SETTINGS_EVENT, userSettingsListener);
    window.removeEventListener(NOTIFICATION_SETTINGS_EVENT, notifSettingsListener);
  });

  it('resets settings to default', () => {
    const { result } = renderHook(() => useUserSettings());

    act(() => {
      result.current.updateFeatureFlag('auto_quadrant_suggest', true);
      result.current.updateNotificationSettings({ taskMode: 'off' });
    });

    expect(result.current.featureFlags.auto_quadrant_suggest).toBe(true);
    expect(result.current.notificationSettings.taskMode).toBe('off');

    act(() => {
      result.current.resetSettings();
    });

    expect(result.current.featureFlags).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(result.current.notificationSettings).toEqual(DEFAULT_NOTIFICATION_SETTINGS);

    const stored = JSON.parse(localStorage.getItem(USER_SETTINGS_STORAGE_KEY) || '{}');
    expect(stored.featureFlags.auto_quadrant_suggest).toBe(false);
  });

  it('handles remote fetch error gracefully without corrupting state', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    supabase.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: new Error('Network error') })
        })
      })
    });

    const { result } = renderHook(() => useUserSettings());

    expect(result.current.featureFlags).toEqual(DEFAULT_FEATURE_FLAGS);
    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        'Could not fetch user_settings from Supabase (offline or table pending):',
        'Network error'
      );
    });
    warnSpy.mockRestore();
  });

  it('handles Supabase upsert error gracefully when updating feature flag', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    supabase.from.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ data: null, error: { message: 'RLS error' } })
    });

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      await result.current.updateFeatureFlag('auto_quadrant_suggest', true);
    });

    expect(result.current.featureFlags.auto_quadrant_suggest).toBe(true);
    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        'Supabase feature_flags sync warning:',
        'RLS error'
      );
    });
    warnSpy.mockRestore();
  });

  it('preserves all flags across rapid consecutive updateFeatureFlag calls', async () => {
    const upsertMock = vi.fn().mockResolvedValue({ data: null, error: null });
    supabase.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      }),
      upsert: upsertMock,
      insert: vi.fn().mockResolvedValue({ data: null, error: null })
    });

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      result.current.updateFeatureFlag('opportunity_scout_paused', true);
      result.current.updateFeatureFlag('morning_brief_scout_paused', true);
    });

    expect(result.current.featureFlags.opportunity_scout_paused).toBe(true);
    expect(result.current.featureFlags.morning_brief_scout_paused).toBe(true);

    const stored = JSON.parse(localStorage.getItem(USER_SETTINGS_STORAGE_KEY) || '{}');
    expect(stored.featureFlags.opportunity_scout_paused).toBe(true);
    expect(stored.featureFlags.morning_brief_scout_paused).toBe(true);

    expect(upsertMock).toHaveBeenCalledTimes(2);
    expect(upsertMock.mock.calls[1][0].feature_flags).toEqual(expect.objectContaining({
      opportunity_scout_paused: true,
      morning_brief_scout_paused: true
    }));
  });

  it('syncs DEFAULT_FEATURE_FLAGS to Supabase when resetSettings is called', async () => {
    const upsertMock = vi.fn().mockResolvedValue({ data: null, error: null });
    supabase.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      }),
      upsert: upsertMock,
      insert: vi.fn().mockResolvedValue({ data: null, error: null })
    });

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      await result.current.updateFeatureFlag('opportunity_scout_paused', true);
    });

    await act(async () => {
      await result.current.resetSettings();
    });

    expect(upsertMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        user_id: mockUser.id,
        feature_flags: DEFAULT_FEATURE_FLAGS
      }),
      { onConflict: 'user_id' }
    );
  });
});
