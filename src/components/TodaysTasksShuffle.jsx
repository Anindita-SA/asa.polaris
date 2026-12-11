import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  CheckCircle2,
  Clock,
  Calendar,
  CalendarPlus,
  Zap,
  Shield,
  BatteryCharging,
  Flame,
  Archive,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  Sparkles,
  Target,
  Moon
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useGoogleCalendarSync } from '../hooks/useGoogleCalendarSync';
import { computeWSJFScore } from '../hooks/useWSJFScore';
import { supabase } from '../lib/supabase';
import { offlineSelect, offlineUpdate, offlineUpsert } from '../lib/offlineApi';
import { isOpenTask } from '../lib/taskState';
import {
  DEFAULT_WAKING_WINDOW,
  classifyPillar,
  computeDayFreeWindows,
  computeBurstAndMode
} from '../lib/workloadRhythm';

const SNAPSHOT_STORAGE_KEY = 'polaris_latest_workload_snapshot';

const TINY_FIRST_STEPS = [
  'Open the file and read the first paragraph or heading.',
  'Put your hands on the keyboard and write one rough line.',
  'Open only the single tab or tool required for this task.',
  'Set a 2-minute commitment and touch the work surface.',
  'Review the last note you left and define the next micro-action.',
  'Clear everything off your desk except what this block needs.'
];

const PILLAR_STYLES = {
  masters: { label: 'Masters', className: 'bg-pulsar/15 text-nova border-pulsar/40' },
  research: { label: 'Research', className: 'bg-aurora/15 text-aurora border-aurora/40' },
  income: { label: 'Income', className: 'bg-gold/15 text-gold border-gold/40' },
  health: { label: 'Health', className: 'bg-emerald/15 text-emerald border-emerald/40' },
  other: { label: 'Admin', className: 'bg-cosmic text-starlight border-cosmic' }
};

const MODE_META = {
  hyperfocus: {
    label: 'Hyperfocus Day',
    badgeClass: 'bg-gold/15 text-gold border-gold',
    icon: Flame,
    description: '1 primary deep-work anchor (~80% focus) + 2 small support tasks.'
  },
  maintenance: {
    label: 'Maintenance Day',
    badgeClass: 'bg-pulsar/15 text-nova border-pulsar',
    icon: Shield,
    description: 'Deep-work anchor paused. Clear 3 low-load admin or upkeep sweeps.'
  },
  recovery: {
    label: 'Recovery Day',
    badgeClass: 'bg-emerald/15 text-emerald border-emerald',
    icon: BatteryCharging,
    description: 'Rest and recovery active. Keep commitments light and restorative.'
  }
};

function toLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowDateStr(todayStr) {
  const [y, m, d] = todayStr.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1);
  return toLocalDateStr(next);
}

function formatMinutesToClock(totalMin) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMin)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDuration(mins) {
  const safe = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function getTaskMinutes(task) {
  const val = task?.estimated_minutes ?? task?.time_estimate_minutes ?? 30;
  return typeof val === 'number' && val > 0 ? val : 30;
}

function formatTimer(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildFocusWindowRange(todayStr, windows, durationMin) {
  const safeDuration = Math.max(25, Math.min(180, durationMin || 60));
  const matching = (windows || []).find((w) => w.durationMin >= safeDuration);
  const fallbackLongest = (windows || []).reduce(
    (best, w) => (!best || w.durationMin > best.durationMin ? w : best),
    null
  );
  const chosen = matching || fallbackLongest;

  const [y, m, d] = todayStr.split('-').map(Number);
  const startMin = chosen ? chosen.startMin : 9 * 60;
  const actualDuration = chosen && chosen.durationMin < safeDuration
    ? Math.max(25, chosen.durationMin)
    : safeDuration;

  const startDate = new Date(y, m - 1, d, Math.floor(startMin / 60), startMin % 60, 0, 0);
  const endDate = new Date(startDate.getTime() + actualDuration * 60 * 1000);

  return {
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    label: `${formatMinutesToClock(startMin)} - ${formatMinutesToClock(startMin + actualDuration)}`
  };
}

function readSnapshotFallback() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function TodaysTasksShuffle() {
  const { user } = useAuth();
  const {
    syncedEvents,
    isSyncing,
    lastSyncedAt,
    syncNow,
    createPolarisFocusBlock
  } = useGoogleCalendarSync();

  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [dayStates, setDayStates] = useState([]);
  const [pomodoroLogs, setPomodoroLogs] = useState([]);
  const [latestSnapshot, setLatestSnapshot] = useState(() => readSnapshotFallback());
  const [loading, setLoading] = useState(true);

  const [activeTask, setActiveTask] = useState(null);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [activeCue, setActiveCue] = useState('');

  const [gcalStatus, setGcalStatus] = useState(null);
  const [isBlockingGcal, setIsBlockingGcal] = useState(false);
  const [isUpdatingMode, setIsUpdatingMode] = useState(false);
  const [mutatingTaskId, setMutatingTaskId] = useState(null);

  const todayStr = useMemo(() => toLocalDateStr(new Date()), []);
  const tomorrowStr = useMemo(() => getTomorrowDateStr(todayStr), [todayStr]);

  const loadCockpitData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    try {
      const [
        tasksRes,
        milestonesRes,
        eventsRes,
        dayStateRes,
        pomoRes
      ] = await Promise.all([
        offlineSelect('tasks', { user_id: user.id }),
        offlineSelect('milestones', { user_id: user.id }),
        offlineSelect('calendar_events', { user_id: user.id }),
        offlineSelect('day_state', { user_id: user.id }),
        offlineSelect('pomodoro_logs', { user_id: user.id })
      ]);

      setTasks(tasksRes?.data || []);
      setMilestones(milestonesRes?.data || []);
      setCalendarEvents(eventsRes?.data || []);
      setDayStates(dayStateRes?.data || []);
      setPomodoroLogs(pomoRes?.data || []);

      if (supabase?.from) {
        try {
          const { data: snapRows, error: snapErr } = await supabase
            .from('workload_snapshots')
            .select('*')
            .eq('user_id', user.id)
            .order('snapshot_date', { ascending: false })
            .limit(1);

          if (!snapErr && Array.isArray(snapRows) && snapRows.length > 0) {
            setLatestSnapshot(snapRows[0]);
            try {
              localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapRows[0]));
            } catch {
              // ignore storage quota issues
            }
          }
        } catch {
          // keep localStorage fallback
        }
      }
    } catch (err) {
      console.error('[TodaysTasksShuffle] Failed to load cockpit data:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadCockpitData();
  }, [loadCockpitData]);

  useEffect(() => {
    const handleChanged = () => {
      loadCockpitData();
    };
    window.addEventListener('polaris-tasks-changed', handleChanged);
    return () => window.removeEventListener('polaris-tasks-changed', handleChanged);
  }, [loadCockpitData]);

  useEffect(() => {
    if (!isTimerRunning) return undefined;
    const interval = setInterval(() => {
      setTimerSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isTimerRunning]);

  const effectiveEvents = useMemo(() => {
    return calendarEvents.length > 0 ? calendarEvents : (syncedEvents || []);
  }, [calendarEvents, syncedEvents]);

  const milestonesById = useMemo(() => {
    const map = {};
    for (const m of milestones) {
      if (m?.id) map[m.id] = m;
    }
    return map;
  }, [milestones]);

  const todayDayState = useMemo(() => {
    return (dayStates || []).find((row) => row.day === todayStr) || null;
  }, [dayStates, todayStr]);

  const freeWindowInfo = useMemo(() => {
    return computeDayFreeWindows({
      dateStr: todayStr,
      calendarEvents: effectiveEvents,
      focusStartHour: DEFAULT_WAKING_WINDOW.startHour,
      focusEndHour: DEFAULT_WAKING_WINDOW.endHour,
      entryBufferMin: DEFAULT_WAKING_WINDOW.entryBufferMin,
      exitBufferMin: DEFAULT_WAKING_WINDOW.exitBufferMin
    });
  }, [todayStr, effectiveEvents]);

  const burstAndMode = useMemo(() => {
    const completedTasks = tasks.filter((t) => t.status === 'done');
    const rubricFlags = Array.isArray(latestSnapshot?.active_flags)
      ? latestSnapshot.active_flags
      : [];

    return computeBurstAndMode({
      todayStr,
      pomodoroLogs,
      completedTasks,
      dayStateRow: todayDayState,
      rubricFlags
    });
  }, [todayStr, pomodoroLogs, tasks, todayDayState, latestSnapshot]);

  const { anchorTask, supportTasks } = useMemo(() => {
    const openTopLevel = tasks.filter(
      (t) => isOpenTask(t) && !t.parent_task_id && t.status !== 'parked'
    );

    const ranked = openTopLevel
      .map((t) => {
        const wsjf = computeWSJFScore(t).score;
        let boost = 0;
        if (t.deadline && t.deadline <= todayStr) boost += 3;
        else if (t.deadline && t.deadline === tomorrowStr) boost += 1.5;
        if (t.status === 'in_progress') boost += 1;
        return {
          ...t,
          rankScore: wsjf + boost,
          durationMin: getTaskMinutes(t),
          pillar: classifyPillar(t, milestonesById)
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore);

    if (burstAndMode.dayMode === 'maintenance' || burstAndMode.dayMode === 'recovery') {
      const sweepPool = [...ranked].sort((a, b) => {
        const aIsLow = a.mental_load === 'low' || a.durationMin <= 30 || a.category === 'reminders' || a.category === 'upkeep';
        const bIsLow = b.mental_load === 'low' || b.durationMin <= 30 || b.category === 'reminders' || b.category === 'upkeep';
        if (aIsLow !== bIsLow) return aIsLow ? -1 : 1;
        return b.rankScore - a.rankScore;
      });
      return {
        anchorTask: null,
        supportTasks: sweepPool.slice(0, 3)
      };
    }

    const anchorCandidates = ranked.filter(
      (t) => t.mental_load === 'high' || t.mental_load === 'medium' || t.durationMin >= 45
    );
    const chosenAnchor = anchorCandidates[0] || ranked[0] || null;

    const remaining = ranked.filter((t) => !chosenAnchor || t.id !== chosenAnchor.id);
    const adminCandidates = remaining.filter(
      (t) => t.mental_load === 'low' || t.durationMin <= 30 || t.category === 'reminders' || t.category === 'upkeep'
    );
    const chosenSupport = [...adminCandidates];
    for (const candidate of remaining) {
      if (chosenSupport.length >= 2) break;
      if (!chosenSupport.some((item) => item.id === candidate.id)) {
        chosenSupport.push(candidate);
      }
    }

    return {
      anchorTask: chosenAnchor,
      supportTasks: chosenSupport.slice(0, 2)
    };
  }, [tasks, todayStr, tomorrowStr, milestonesById, burstAndMode.dayMode]);

  const suggestedAnchorWindow = useMemo(() => {
    if (!anchorTask) return null;
    return buildFocusWindowRange(todayStr, freeWindowInfo.windows, anchorTask.durationMin);
  }, [anchorTask, todayStr, freeWindowInfo.windows]);

  const handleSetDayMode = async (targetMode) => {
    if (!user?.id || isUpdatingMode) return;
    setIsUpdatingMode(true);
    try {
      const payload = {
        ...(todayDayState?.id ? { id: todayDayState.id } : {}),
        user_id: user.id,
        day: todayStr,
        energy_tier: targetMode === 'recovery' ? 'Unwell' : targetMode === 'maintenance' ? 'Low' : 'High',
        unwell: targetMode === 'recovery',
        updated_at: new Date().toISOString()
      };
      await offlineUpsert('day_state', payload);
      await loadCockpitData();
    } catch (err) {
      console.error('[TodaysTasksShuffle] Failed to update day_state:', err);
    } finally {
      setIsUpdatingMode(false);
    }
  };

  const handleStartFocus = (task) => {
    setActiveTask(task);
    setTimerSeconds(0);
    setIsTimerRunning(true);
    setActiveCue(TINY_FIRST_STEPS[Math.floor(Math.random() * TINY_FIRST_STEPS.length)]);
  };

  const handleMarkDone = async (task) => {
    if (!user?.id || !task?.id) return;
    setMutatingTaskId(task.id);
    try {
      const { error } = await offlineUpdate(
        'tasks',
        { id: task.id, user_id: user.id },
        { status: 'done' }
      );
      if (error) throw error;

      if (activeTask?.id === task.id) {
        setActiveTask(null);
        setIsTimerRunning(false);
      }
      await loadCockpitData();
    } catch (err) {
      console.error('[TodaysTasksShuffle] Error marking task done:', err);
    } finally {
      setMutatingTaskId(null);
    }
  };

  const handleDeferTomorrow = async (task) => {
    if (!user?.id || !task?.id) return;
    setMutatingTaskId(task.id);
    try {
      const { error } = await offlineUpdate(
        'tasks',
        { id: task.id, user_id: user.id },
        { deadline: tomorrowStr }
      );
      if (error) throw error;
      await loadCockpitData();
    } catch (err) {
      console.error('[TodaysTasksShuffle] Error deferring task:', err);
    } finally {
      setMutatingTaskId(null);
    }
  };

  const handleParkTask = async (task) => {
    if (!user?.id || !task?.id) return;
    setMutatingTaskId(task.id);
    try {
      const { error } = await offlineUpdate(
        'tasks',
        { id: task.id, user_id: user.id },
        { status: 'parked', quadrant: null }
      );
      if (error) throw error;

      if (activeTask?.id === task.id) {
        setActiveTask(null);
        setIsTimerRunning(false);
      }
      await loadCockpitData();
    } catch (err) {
      console.error('[TodaysTasksShuffle] Error parking task:', err);
    } finally {
      setMutatingTaskId(null);
    }
  };

  const handleBlockInGCal = async (task) => {
    if (!task || isBlockingGcal) return;
    setIsBlockingGcal(true);
    setGcalStatus(null);
    try {
      const windowRange = buildFocusWindowRange(todayStr, freeWindowInfo.windows, task.durationMin);
      const result = await createPolarisFocusBlock({
        title: task.title,
        startIso: windowRange.startIso,
        endIso: windowRange.endIso,
        description: `Polaris Hyperfocus Anchor (${task.pillar || 'focus'})`
      });

      if (result?.error) {
        setGcalStatus({ type: 'error', message: result.error });
      } else {
        setGcalStatus({
          type: 'success',
          message: `Blocked on Polaris calendar (${windowRange.label})`
        });
        await loadCockpitData();
      }
    } catch (err) {
      setGcalStatus({
        type: 'error',
        message: err?.message || 'Unable to create Google Calendar focus block.'
      });
    } finally {
      setIsBlockingGcal(false);
    }
  };

  const modeInfo = MODE_META[burstAndMode.dayMode] || MODE_META.hyperfocus;
  const ModeIcon = modeInfo.icon;

  const wakingTotalMin = Math.max(
    1,
    Math.round((DEFAULT_WAKING_WINDOW.endHour - DEFAULT_WAKING_WINDOW.startHour) * 60)
  );
  const freePct = Math.min(100, Math.max(0, Math.round((freeWindowInfo.freeMinutes / wakingTotalMin) * 100)));
  const busyPct = 100 - freePct;

  const longestWindowObj = useMemo(() => {
    if (!freeWindowInfo.windows || freeWindowInfo.windows.length === 0) return null;
    return freeWindowInfo.windows.reduce(
      (best, w) => (!best || w.durationMin > best.durationMin ? w : best),
      null
    );
  }, [freeWindowInfo.windows]);

  return (
    <div className="w-full min-h-full bg-void text-starlight font-body p-4 sm:p-6 md:p-8 pb-32 selection:bg-gold selection:text-void">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Cockpit Header & Rhythm Mode */}
        <header className="bg-nebula border border-cosmic rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-mono font-bold ${modeInfo.badgeClass}`}>
                <ModeIcon className="w-3.5 h-3.5" />
                <span>{modeInfo.label}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stardust border border-cosmic text-xs font-mono text-starlight">
                Burst: {burstAndMode.burstStreak}d
              </span>
              <span className="text-xs font-mono text-dim">{todayStr}</span>
            </div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-starlight">
              Today&apos;s Hyperfocus Anchor &amp; Rhythm
            </h1>
            <p className="text-xs text-dim">
              {burstAndMode.reason || modeInfo.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-stardust border border-cosmic rounded-lg p-1 gap-1">
              {['hyperfocus', 'maintenance', 'recovery'].map((modeKey) => {
                const active = burstAndMode.dayMode === modeKey;
                const label = modeKey === 'hyperfocus' ? 'Hyperfocus' : modeKey === 'maintenance' ? 'Maintenance' : 'Recovery';
                return (
                  <button
                    key={modeKey}
                    type="button"
                    disabled={isUpdatingMode}
                    onClick={() => handleSetDayMode(modeKey)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                      active
                        ? modeKey === 'hyperfocus'
                          ? 'bg-gold text-void font-bold'
                          : modeKey === 'maintenance'
                          ? 'bg-pulsar text-void font-bold'
                          : 'bg-emerald text-void font-bold'
                        : 'text-dim hover:text-starlight'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-morning-focus'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stardust border border-cosmic text-xs font-mono text-[#fbbf24] hover:border-[#fbbf24] transition-colors cursor-pointer"
            >
              <Target className="w-3.5 h-3.5" />
              <span>Set Today&apos;s Focus</span>
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-eod-checkin'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stardust border border-cosmic text-xs font-mono text-starlight hover:border-[#fbbf24] transition-colors cursor-pointer"
            >
              <Moon className="w-3.5 h-3.5 text-[#fbbf24]" />
              <span>EOD Wrap</span>
            </button>

            <button
              type="button"
              onClick={() => syncNow()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stardust border border-cosmic text-xs font-mono text-starlight hover:border-gold transition-colors cursor-pointer disabled:opacity-50"
              title={lastSyncedAt ? `Last synced at ${lastSyncedAt}` : 'Sync Google Calendar'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-gold' : 'text-nova'}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync GCal'}</span>
            </button>
          </div>
        </header>

        {/* True Free Window Bar */}
        <section className="bg-nebula border border-cosmic rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald" />
              <h2 className="text-xs font-mono uppercase tracking-wider text-starlight font-bold">
                Today&apos;s True Free Window
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <span className="text-emerald font-bold">
                {formatDuration(freeWindowInfo.freeMinutes)} free
              </span>
              <span className="text-dim">
                {formatDuration(freeWindowInfo.busyMinutes)} busy + buffers
              </span>
              <span className="text-dim">
                Buffers: {DEFAULT_WAKING_WINDOW.entryBufferMin}m entry / {DEFAULT_WAKING_WINDOW.exitBufferMin}m exit
              </span>
            </div>
          </div>

          <div className="w-full h-3 rounded-full bg-stardust border border-cosmic overflow-hidden flex">
            <div
              className="h-full bg-emerald transition-all duration-300"
              style={{ width: `${freePct}%` }}
            />
            <div
              className="h-full bg-cosmic transition-all duration-300"
              style={{ width: `${busyPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="text-starlight">
              Longest uninterrupted:{' '}
              <strong className="text-gold">
                {longestWindowObj
                  ? `${formatMinutesToClock(longestWindowObj.startMin)} - ${formatMinutesToClock(longestWindowObj.endMin)} (${formatDuration(longestWindowObj.durationMin)})`
                  : `${formatDuration(freeWindowInfo.longestWindowMin)}`}
              </strong>
            </span>
            <span className="text-dim">
              Waking window: {formatMinutesToClock(DEFAULT_WAKING_WINDOW.startHour * 60)} - {formatMinutesToClock(DEFAULT_WAKING_WINDOW.endHour * 60)}
            </span>
          </div>
        </section>

        {/* Inline Active Focus Timer Banner */}
        {activeTask && (
          <section className="bg-stardust border-2 border-gold rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-gold animate-pulse" />
                  <span className="text-xs font-mono uppercase tracking-wider text-gold font-bold">
                    Focus Active
                  </span>
                </div>
                <h3 className="text-base font-bold text-starlight">{activeTask.title}</h3>
                {activeCue && (
                  <p className="text-xs text-starlight bg-void border border-cosmic rounded-lg px-3 py-1.5 flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-gold shrink-0" />
                    <span>{activeCue}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right font-mono">
                  <div className="text-2xl font-bold text-gold">{formatTimer(timerSeconds)}</div>
                  <div className="text-[11px] text-dim">Est: {getTaskMinutes(activeTask)}m</div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTimerRunning((r) => !r)}
                  className="p-2.5 rounded-lg bg-void border border-cosmic text-starlight hover:border-gold cursor-pointer"
                  aria-label={isTimerRunning ? 'Pause focus timer' : 'Resume focus timer'}
                >
                  {isTimerRunning ? <Pause className="w-4 h-4 text-gold" /> : <Play className="w-4 h-4 text-emerald" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleMarkDone(activeTask)}
                  className="px-3.5 py-2 rounded-lg bg-emerald text-void font-mono text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Mark Done</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Main Cockpit Slots */}
        {loading ? (
          <div className="bg-nebula border border-cosmic rounded-xl p-8 text-center text-xs font-mono text-dim">
            Loading today&apos;s rhythm cockpit...
          </div>
        ) : (
          <div className="space-y-5">
            {/* Slot 1: Hyperfocus Anchor (or Maintenance/Recovery Notice) */}
            {burstAndMode.dayMode === 'hyperfocus' ? (
              <section className="bg-nebula border-2 border-gold rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-gold" />
                    <span className="text-xs font-mono uppercase tracking-wider text-gold font-bold">
                      Slot 1 - Hyperfocus Anchor (~80% Focus)
                    </span>
                  </div>
                  {suggestedAnchorWindow && (
                    <span className="text-xs font-mono text-gold bg-void border border-gold/40 px-2.5 py-0.5 rounded-md">
                      Window: {suggestedAnchorWindow.label}
                    </span>
                  )}
                </div>

                {anchorTask ? (
                  <>
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-display font-bold text-starlight">
                          {anchorTask.title}
                        </h3>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${
                            (PILLAR_STYLES[anchorTask.pillar] || PILLAR_STYLES.other).className
                          }`}
                        >
                          {(PILLAR_STYLES[anchorTask.pillar] || PILLAR_STYLES.other).label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-dim">
                        <span className="bg-stardust border border-cosmic px-2.5 py-1 rounded-md text-starlight">
                          {anchorTask.durationMin}m
                        </span>
                        <span className="bg-stardust border border-cosmic px-2.5 py-1 rounded-md capitalize">
                          Load: {anchorTask.mental_load || 'medium'}
                        </span>
                        {anchorTask.deadline && (
                          <span className="bg-stardust border border-cosmic px-2.5 py-1 rounded-md flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-gold" />
                            <span>Due {anchorTask.deadline}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {gcalStatus && (
                      <div
                        className={`text-xs font-mono px-3 py-2 rounded-lg border flex items-center gap-2 ${
                          gcalStatus.type === 'error'
                            ? 'bg-danger/10 border-danger text-danger'
                            : 'bg-emerald/10 border-emerald text-emerald'
                        }`}
                      >
                        {gcalStatus.type === 'error' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>{gcalStatus.message}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleBlockInGCal(anchorTask)}
                        disabled={isBlockingGcal}
                        className="px-3.5 py-2 rounded-lg bg-stardust border border-gold text-gold hover:bg-gold hover:text-void font-mono text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>{isBlockingGcal ? 'Blocking...' : 'Block in GCal'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartFocus(anchorTask)}
                        className="px-3.5 py-2 rounded-lg bg-gold text-void hover:bg-gold-dim font-mono text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Start Focus</span>
                      </button>

                      <button
                        type="button"
                        disabled={mutatingTaskId === anchorTask.id}
                        onClick={() => handleMarkDone(anchorTask)}
                        className="px-3 py-2 rounded-lg bg-emerald/15 border border-emerald text-emerald hover:bg-emerald hover:text-void font-mono text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Done</span>
                      </button>

                      <button
                        type="button"
                        disabled={mutatingTaskId === anchorTask.id}
                        onClick={() => handleDeferTomorrow(anchorTask)}
                        className="px-3 py-2 rounded-lg bg-stardust border border-cosmic text-starlight hover:border-nova font-mono text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5 text-nova" />
                        <span>Defer Tomorrow</span>
                      </button>

                      <button
                        type="button"
                        disabled={mutatingTaskId === anchorTask.id}
                        onClick={() => handleParkTask(anchorTask)}
                        className="px-3 py-2 rounded-lg bg-stardust border border-cosmic text-dim hover:text-starlight hover:border-danger font-mono text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Park</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-xs font-mono text-dim">
                    No open tasks available for today&apos;s Hyperfocus Anchor. Add or unpark a task to begin.
                  </p>
                )}
              </section>
            ) : (
              <section className="bg-nebula border border-pulsar/50 rounded-xl p-4 sm:p-5 flex items-start gap-3">
                <ModeIcon className="w-5 h-5 text-nova shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-sm font-display font-bold text-starlight">
                    {modeInfo.label} Active - Heavy Anchor Paused
                  </h2>
                  <p className="text-xs text-dim">
                    {modeInfo.description} Switch to Hyperfocus above if you intentionally want a deep-work anchor.
                  </p>
                </div>
              </section>
            )}

            {/* Slots 2-3 (or 3 Maintenance Sweep Tasks) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-mono uppercase tracking-wider text-starlight font-bold">
                  {burstAndMode.dayMode === 'hyperfocus'
                    ? 'Slots 2-3 - Admin & Support Tasks'
                    : 'Maintenance Sweep (3 Low-Load Tasks)'}
                </h2>
                <span className="text-xs font-mono text-dim">
                  {supportTasks.length} {supportTasks.length === 1 ? 'task' : 'tasks'}
                </span>
              </div>

              {supportTasks.length === 0 ? (
                <div className="bg-nebula border border-cosmic rounded-xl p-6 text-center text-xs font-mono text-dim">
                  No open support or maintenance tasks queued right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {supportTasks.map((task, idx) => {
                    const pillarStyle = PILLAR_STYLES[task.pillar] || PILLAR_STYLES.other;
                    const slotLabel = burstAndMode.dayMode === 'hyperfocus'
                      ? `Slot ${idx + 2}`
                      : `Sweep ${idx + 1}`;
                    return (
                      <div
                        key={task.id}
                        className="bg-nebula border border-cosmic rounded-xl p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono text-dim uppercase">{slotLabel}</span>
                            <span className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${pillarStyle.className}`}>
                              {pillarStyle.label}
                            </span>
                          </div>
                          <h3 className="text-sm font-semibold text-starlight">{task.title}</h3>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-dim">
                            <span className="bg-stardust border border-cosmic px-2 py-0.5 rounded">
                              {task.durationMin}m
                            </span>
                            {task.deadline && (
                              <span className="bg-stardust border border-cosmic px-2 py-0.5 rounded">
                                {task.deadline}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={mutatingTaskId === task.id}
                            onClick={() => handleMarkDone(task)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald/15 border border-emerald text-emerald hover:bg-emerald hover:text-void font-mono text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Done</span>
                          </button>
                          <button
                            type="button"
                            disabled={mutatingTaskId === task.id}
                            onClick={() => handleDeferTomorrow(task)}
                            className="px-2.5 py-1.5 rounded-lg bg-stardust border border-cosmic text-starlight hover:border-nova font-mono text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRight className="w-3.5 h-3.5 text-nova" />
                            <span>Defer</span>
                          </button>
                          <button
                            type="button"
                            disabled={mutatingTaskId === task.id}
                            onClick={() => handleParkTask(task)}
                            className="px-2.5 py-1.5 rounded-lg bg-stardust border border-cosmic text-dim hover:text-starlight hover:border-danger font-mono text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>Park</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
