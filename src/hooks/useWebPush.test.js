// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  VAPID_PUBLIC_KEY,
  urlBase64ToUint8Array,
  subscribeToPushForUser,
  syncReminderScheduleForUser,
  sendTestPushForUser,
} from './useWebPush';
import { supabase } from '../lib/supabase';

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    functions: {
      invoke: vi.fn(),
    },
  },
}));

vi.mock('./useAuth', () => ({
  useAuth: () => ({
    user: { id: 'user-123' },
  }),
}));

describe('useWebPush helpers', () => {
  let originalNotification;
  let originalPushManager;
  let originalServiceWorker;

  beforeEach(() => {
    vi.clearAllMocks();
    originalNotification = window.Notification;
    originalPushManager = window.PushManager;
    originalServiceWorker = navigator.serviceWorker;
  });

  afterEach(() => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: originalNotification,
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: originalPushManager,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: originalServiceWorker,
    });
  });

  it('urlBase64ToUint8Array converts VAPID_PUBLIC_KEY to 65-byte Uint8Array', () => {
    const bytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(4); // Uncompressed EC point prefix 0x04
  });

  it('urlBase64ToUint8Array throws on empty input', () => {
    expect(() => urlBase64ToUint8Array('')).toThrow();
  });

  it('subscribeToPushForUser fails clearly when Notification permission is denied', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'denied',
        requestPermission: vi.fn().mockResolvedValue('denied'),
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: { ready: Promise.resolve({}) },
    });

    await expect(subscribeToPushForUser('user-123')).rejects.toThrow(/denied/i);
  });

  it('subscribeToPushForUser fails clearly when pushManager.subscribe returns null', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(null),
            subscribe: vi.fn().mockResolvedValue(null),
          },
        }),
      },
    });

    await expect(subscribeToPushForUser('user-123')).rejects.toThrow(/returned null/i);
  });

  it('subscribeToPushForUser subscribes with VAPID key and inserts into push_subscriptions', async () => {
    const mockSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      }),
    };
    const subscribeMock = vi.fn().mockResolvedValue(mockSub);

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(null),
            subscribe: subscribeMock,
          },
        }),
      },
    });

    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const maybeSingleMock = vi.fn().mockResolvedValue({ data: null, error: null });
    const eqMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock }),
    });

    supabase.from.mockImplementation((table) => {
      if (table === 'push_subscriptions') {
        return {
          select: vi.fn().mockReturnValue({ eq: eqMock }),
          insert: insertMock,
        };
      }
      return {};
    });

    const result = await subscribeToPushForUser('user-123');
    expect(result.endpoint).toBe('https://fcm.googleapis.com/fcm/send/abc');
    expect(subscribeMock).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    expect(insertMock).toHaveBeenCalledWith({
      user_id: 'user-123',
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      p256dh: 'p256dh-key',
      auth: 'auth-key',
    });
  });

  it('subscribeToPushForUser reuses existing subscription and updates existing row', async () => {
    const existingSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/existing',
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/existing',
        keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
      }),
    };
    const subscribeMock = vi.fn();

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(existingSub),
            subscribe: subscribeMock,
          },
        }),
      },
    });

    const updateEqUserMock = vi.fn().mockResolvedValue({ error: null });
    const updateEqIdMock = vi.fn().mockReturnValue({ eq: updateEqUserMock });
    const updateMock = vi.fn().mockReturnValue({ eq: updateEqIdMock });
    const maybeSingleMock = vi.fn().mockResolvedValue({ data: { id: 'sub-row-1' }, error: null });
    const eqMock = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock }),
    });

    supabase.from.mockImplementation(() => ({
      select: vi.fn().mockReturnValue({ eq: eqMock }),
      update: updateMock,
    }));

    const result = await subscribeToPushForUser('user-123');
    expect(subscribeMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith({ p256dh: 'new-p256dh', auth: 'new-auth' });
    expect(updateEqIdMock).toHaveBeenCalledWith('id', 'sub-row-1');
    expect(updateEqUserMock).toHaveBeenCalledWith('user_id', 'user-123');
    expect(result.endpoint).toBe('https://fcm.googleapis.com/fcm/send/existing');
  });

  it('syncReminderScheduleForUser preserves existing health_profile and feature_flags', async () => {
    const existingRow = {
      health_profile: JSON.stringify({ protein_target_g: 85, calorie_target: 1800 }),
      feature_flags: { nudges_enabled: true, ambient_audio_default: 'rain' },
    };

    const updateEqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: updateEqMock });

    supabase.from.mockImplementation((table) => {
      if (table === 'user_settings') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: existingRow, error: null }),
            }),
          }),
          update: updateMock,
        };
      }
      return {};
    });

    const res = await syncReminderScheduleForUser('user-123', {
      mealReminderTimes: ['08:30', '13:30', '20:30'],
      eodPopupHour: 22,
      timezone: 'Asia/Kolkata',
    });

    expect(res.healthProfile).toEqual({
      protein_target_g: 85,
      calorie_target: 1800,
      reminder_time_1: '08:30',
      reminder_time_2: '13:30',
      reminder_time_3: '20:30',
      eod_popup_hour: '22',
      timezone: 'Asia/Kolkata',
    });
    expect(res.featureFlags).toEqual({
      nudges_enabled: true,
      ambient_audio_default: 'rain',
      meal_reminder_times: ['08:30', '13:30', '20:30'],
      eod_popup_hour: 22,
      timezone: 'Asia/Kolkata',
    });
    expect(updateEqMock).toHaveBeenCalledWith('user_id', 'user-123');
  });

  it('sendTestPushForUser invokes send-reminders edge function and returns detailed result', async () => {
    supabase.functions.invoke.mockResolvedValue({
      data: { sent: 1, subs_count: 1, timezone: 'Asia/Kolkata' },
      error: null,
    });

    const res = await sendTestPushForUser('user-123');
    expect(supabase.functions.invoke).toHaveBeenCalledWith('send-reminders', {
      body: { force: true, user_id: 'user-123' },
    });
    expect(res).toEqual({
      ok: true,
      error: null,
      data: { sent: 1, subs_count: 1, timezone: 'Asia/Kolkata' },
    });
  });

  it('sendTestPushForUser returns error details when edge function fails', async () => {
    supabase.functions.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Edge function returned 500' },
    });

    const res = await sendTestPushForUser('user-123');
    expect(res).toEqual({
      ok: false,
      error: 'Edge function returned 500',
      data: null,
    });
  });
});
