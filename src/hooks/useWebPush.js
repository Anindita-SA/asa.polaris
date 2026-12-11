import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './useAuth';

export const VAPID_PUBLIC_KEY =
  'BJK9vNSgSb6qdmTtVctIvTbI-JrV6zi2CzbjlZo4tfKstviLWHV6f4JgICZtaKNFq7hIj2dY2ayfWdsouwZ3YD0';

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array for PushManager.subscribe.
 */
export function urlBase64ToUint8Array(base64String) {
  if (!base64String || typeof base64String !== 'string') {
    throw new Error('VAPID public key must be a non-empty string.');
  }
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData =
    typeof window !== 'undefined' && typeof window.atob === 'function'
      ? window.atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getBrowserPermission() {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission || 'default';
}

function parseHealthProfile(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') {
    return raw;
  }
  return {};
}

export async function subscribeToPushForUser(userId) {
  if (!userId) {
    throw new Error('You must be signed in to enable phone push notifications.');
  }
  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    throw new Error('Web Push notifications are not supported in this browser.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(`Notification permission was ${permission}. Please allow notifications in browser settings.`);
  }

  const registration = await navigator.serviceWorker.ready;
  if (!registration || !registration.pushManager) {
    throw new Error('Service Worker push manager is not available.');
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  if (!subscription) {
    throw new Error('Push subscription returned null. Check browser push service or VAPID key.');
  }

  const json = typeof subscription.toJSON === 'function' ? subscription.toJSON() : {};
  const endpoint = subscription.endpoint || json.endpoint;
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';

  if (!endpoint) {
    throw new Error('Push subscription did not return a valid endpoint.');
  }

  const { data: existingRow, error: lookupError } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .eq('endpoint', endpoint)
    .maybeSingle();

  if (lookupError) {
    throw new Error(`Failed to check existing push subscription: ${lookupError.message || lookupError}`);
  }

  if (existingRow?.id) {
    const { error: updateError } = await supabase
      .from('push_subscriptions')
      .update({ p256dh, auth })
      .eq('id', existingRow.id)
      .eq('user_id', userId);

    if (updateError) {
      throw new Error(`Failed to update push subscription: ${updateError.message || updateError}`);
    }
  } else {
    const { error: insertError } = await supabase
      .from('push_subscriptions')
      .insert({
        user_id: userId,
        endpoint,
        p256dh,
        auth,
      });

    if (insertError) {
      throw new Error(`Failed to save push subscription: ${insertError.message || insertError}`);
    }
  }

  return {
    permission,
    subscription,
    endpoint,
  };
}

export async function syncReminderScheduleForUser(
  userId,
  { mealReminderTimes = ['09:00', '14:00', '20:00'], eodPopupHour = 21, timezone } = {}
) {
  if (!userId) {
    throw new Error('You must be signed in to sync reminder schedule.');
  }

  const resolvedTimezone =
    timezone ||
    (typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : null) ||
    'Asia/Kolkata';

  const [r1 = '09:00', r2 = '14:00', r3 = '20:00'] = Array.isArray(mealReminderTimes)
    ? mealReminderTimes
    : ['09:00', '14:00', '20:00'];
  const normalizedEodHour = Number.isFinite(Number(eodPopupHour)) ? Number(eodPopupHour) : 21;

  const { data: existing, error: fetchError } = await supabase
    .from('user_settings')
    .select('health_profile, feature_flags')
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    throw new Error(`Failed to read user settings: ${fetchError.message || fetchError}`);
  }

  const prevHealthProfile = parseHealthProfile(existing?.health_profile);
  const nextHealthProfile = {
    ...prevHealthProfile,
    reminder_time_1: r1,
    reminder_time_2: r2,
    reminder_time_3: r3,
    eod_popup_hour: String(normalizedEodHour),
    timezone: resolvedTimezone,
  };

  const prevFeatureFlags =
    existing?.feature_flags && typeof existing.feature_flags === 'object'
      ? existing.feature_flags
      : {};
  const nextFeatureFlags = {
    ...prevFeatureFlags,
    meal_reminder_times: [r1, r2, r3],
    eod_popup_hour: normalizedEodHour,
    timezone: resolvedTimezone,
  };

  const payload = {
    health_profile: JSON.stringify(nextHealthProfile),
    feature_flags: nextFeatureFlags,
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    const { error: updateError } = await supabase
      .from('user_settings')
      .update(payload)
      .eq('user_id', userId);

    if (updateError) {
      throw new Error(`Failed to update reminder schedule: ${updateError.message || updateError}`);
    }
  } else {
    const { error: insertError } = await supabase
      .from('user_settings')
      .insert({
        user_id: userId,
        ...payload,
      });

    if (insertError) {
      throw new Error(`Failed to save reminder schedule: ${insertError.message || insertError}`);
    }
  }

  return {
    healthProfile: nextHealthProfile,
    featureFlags: nextFeatureFlags,
  };
}

export async function sendTestPushForUser(userId) {
  if (!userId) {
    throw new Error('You must be signed in to send a test push.');
  }

  const { data, error } = await supabase.functions.invoke('send-reminders', {
    body: { force: true, user_id: userId },
  });

  if (error) {
    return {
      ok: false,
      error: error.message || String(error),
      data: data || null,
    };
  }

  return {
    ok: true,
    error: null,
    data: data || null,
  };
}

export function useWebPush() {
  const { user } = useAuth();
  const [permission, setPermission] = useState(getBrowserPermission);
  const [subscription, setSubscription] = useState(null);
  const [subscribing, setSubscribing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState(null);
  const [lastTestResult, setLastTestResult] = useState(null);

  const refreshSubscriptionStatus = useCallback(async () => {
    setPermission(getBrowserPermission());
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      setSubscription(null);
      return null;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg?.pushManager?.getSubscription();
      setSubscription(existing || null);
      return existing || null;
    } catch {
      setSubscription(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshSubscriptionStatus();
  }, [refreshSubscriptionStatus]);

  const subscribeToPush = useCallback(async () => {
    setSubscribing(true);
    setError(null);
    try {
      const result = await subscribeToPushForUser(user?.id);
      setPermission(result.permission);
      setSubscription(result.subscription);
      return result;
    } catch (err) {
      const message = err?.message || String(err);
      setPermission(getBrowserPermission());
      setError(message);
      throw err;
    } finally {
      setSubscribing(false);
    }
  }, [user?.id]);

  const syncReminderScheduleToProfile = useCallback(
    async (schedule) => {
      setSyncing(true);
      setError(null);
      try {
        return await syncReminderScheduleForUser(user?.id, schedule);
      } catch (err) {
        const message = err?.message || String(err);
        setError(message);
        throw err;
      } finally {
        setSyncing(false);
      }
    },
    [user?.id]
  );

  const sendTestPush = useCallback(async () => {
    setTesting(true);
    setError(null);
    try {
      const res = await sendTestPushForUser(user?.id);
      setLastTestResult(res);
      if (!res.ok) {
        setError(res.error);
      }
      return res;
    } catch (err) {
      const message = err?.message || String(err);
      const res = { ok: false, error: message, data: null };
      setLastTestResult(res);
      setError(message);
      return res;
    } finally {
      setTesting(false);
    }
  }, [user?.id]);

  return {
    permission,
    isSubscribed: Boolean(subscription),
    subscription,
    subscribing,
    syncing,
    testing,
    error,
    lastTestResult,
    subscribeToPush,
    syncReminderScheduleToProfile,
    sendTestPush,
    refreshSubscriptionStatus,
  };
}
