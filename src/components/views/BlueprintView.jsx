import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Calendar,
  Clock,
  Flame,
  ShieldAlert,
  Sparkles,
  Flag,
  BatteryCharging,
  ArrowRightLeft,
  Archive,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import {
  offlineSelect,
  offlineUpdate,
  offlineUpsert,
  generateUUID,
} from '../../lib/offlineApi';
import {
  computeWorkload14Days,
  classifyPillar,
} from '../../lib/workloadRhythm';
import {
  getLocalDateStr,
  formatBlueprintDate,
  calculateDaysRemaining,
} from '../../data/blueprintSchedule';

const SNAPSHOT_STORAGE_KEY = 'polaris_workload_snapshot';

const MODE_STYLES = {
  hyperfocus: {
    label: 'HYPERFOCUS',
    badge: 'border-[#fbbf24]/50 bg-[#fbbf24]/15 text-[#fbbf24]',
    dot: 'bg-[#fbbf24]',
  },
  maintenance: {
    label: 'MAINTENANCE',
    badge: 'border-pulsar/50 bg-pulsar/15 text-nova',
    dot: 'bg-pulsar',
  },
  recovery: {
    label: 'RECOVERY',
    badge: 'border-emerald/50 bg-emerald/15 text-emerald',
    dot: 'bg-emerald',
  },
};

const STATUS_STYLES = {
  light: {
    label: 'LIGHT',
    badge: 'border-emerald/40 bg-emerald/10 text-emerald',
    bar: 'bg-emerald',
  },
  balanced: {
    label: 'BALANCED',
    badge: 'border-pulsar/40 bg-pulsar/10 text-nova',
    bar: 'bg-pulsar',
  },
  heavy: {
    label: 'HEAVY',
    badge: 'border-[#fbbf24]/40 bg-[#fbbf24]/15 text-[#fbbf24]',
    bar: 'bg-[#fbbf24]',
  },
  overloaded: {
    label: 'OVERLOADED',
    badge: 'border-danger/50 bg-danger/15 text-danger',
    bar: 'bg-danger',
  },
  recovery: {
    label: 'RECOVERY',
    badge: 'border-emerald/40 bg-emerald/10 text-emerald',
    bar: 'bg-emerald',
  },
};

const PILLAR_META = [
  { key: 'masters', label: "Master's", barClass: 'bg-[#fbbf24]', textClass: 'text-[#fbbf24]' },
  { key: 'research', label: 'FYP / Research', barClass: 'bg-pulsar', textClass: 'text-nova' },
  { key: 'income', label: 'Income', barClass: 'bg-emerald', textClass: 'text-emerald' },
  { key: 'health', label: 'Health', barClass: 'bg-aurora', textClass: 'text-aurora' },
  { key: 'other', label: 'Other', barClass: 'bg-dim', textClass: 'text-starlight/70' },
];

function formatMinutes(mins) {
  const value = Math.max(0, Math.round(Number(mins) || 0));
  if (value < 60) return `${value}m`;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function readCachedSnapshot() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCachedSnapshot(row) {
  if (!row) return;
  try {
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(row));
  } catch {
    // Safe fallback in storage-restricted environments
  }
}

export default function BlueprintView({ anchorDate = null }) {
  const { user } = useAuth();
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);

  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [dayStates, setDayStates] = useState([]);
  const [pomodoroLogs, setPomodoroLogs] = useState([]);
  const [snapshot, setSnapshot] = useState(() => readCachedSnapshot());

  const effectiveAnchorDate = anchorDate || getLocalDateStr();
  const anchorDisplay = useMemo(
    () => formatBlueprintDate(effectiveAnchorDate, { includeYear: true }),
    [effectiveAnchorDate]
  );

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [
        tasksRes,
        milestonesRes,
        eventsRes,
        dayStateRes,
        pomoRes,
      ] = await Promise.all([
        offlineSelect('tasks', { user_id: user.id }),
        offlineSelect('milestones', { user_id: user.id }),
        offlineSelect('calendar_events', { user_id: user.id }),
        offlineSelect('day_state', { user_id: user.id }),
        offlineSelect('pomodoro_logs', { user_id: user.id }),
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
            setSnapshot(snapRows[0]);
            writeCachedSnapshot(snapRows[0]);
          } else {
            const cached = readCachedSnapshot();
            if (cached) setSnapshot(cached);
          }
        } catch {
          const cached = readCachedSnapshot();
          if (cached) setSnapshot(cached);
        }
      }
    } catch (err) {
      console.error('[BlueprintView] loadData error:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleChanged = (event) => {
      const table = event?.detail?.table;
      if (!table || ['tasks', 'milestones', 'calendar_events', 'day_state', 'pomodoro_logs'].includes(table)) {
        loadData();
      }
    };
    window.addEventListener('polaris-tasks-changed', handleChanged);
    return () => window.removeEventListener('polaris-tasks-changed', handleChanged);
  }, [loadData]);

  const workload = useMemo(() => {
    const rubricFlags = Array.isArray(snapshot?.active_flags) ? snapshot.active_flags : [];
    return computeWorkload14Days({
      startDateStr: effectiveAnchorDate,
      tasks,
      milestones,
      calendarEvents,
      dayStates,
      pomodoroLogs,
      rubricFlags,
    });
  }, [effectiveAnchorDate, tasks, milestones, calendarEvents, dayStates, pomodoroLogs, snapshot]);

  const days = useMemo(() => workload?.days || [], [workload]);
  const todayMode = workload?.todayMode || 'hyperfocus';
  const burstStreak = Math.max(
    Number(workload?.burstStreak || 0),
    Number(snapshot?.burst_streak || 0)
  );
  const modeReason = workload?.reason || (burstStreak >= 2
    ? `${burstStreak} consecutive heavy days detected. Switch to Maintenance or Recovery.`
    : 'Capacity clear for 1 primary anchor task.');

  const activeTasks = useMemo(
    () =>
      (tasks || []).filter(
        (t) => !['done', 'parked', 'archived'].includes(t.status) && !t.parent_task_id
      ),
    [tasks]
  );

  const tasksByDate = useMemo(() => {
    const map = {};
    for (const task of activeTasks) {
      if (!task.deadline) continue;
      if (!map[task.deadline]) map[task.deadline] = [];
      map[task.deadline].push(task);
    }
    return map;
  }, [activeTasks]);

  const milestonesByDate = useMemo(() => {
    const map = {};
    for (const m of milestones || []) {
      if (!m.deadline || m.status === 'done' || m.status === 'completed') continue;
      if (!map[m.deadline]) map[m.deadline] = [];
      map[m.deadline].push(m);
    }
    return map;
  }, [milestones]);

  const upcomingMilestones = useMemo(() => {
    return (milestones || [])
      .filter((m) => m.deadline && m.status !== 'done' && m.status !== 'completed')
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
      .slice(0, 5);
  }, [milestones]);

  const milestonesById = useMemo(() => {
    const map = {};
    for (const m of milestones || []) {
      if (m.id) map[m.id] = m;
    }
    return map;
  }, [milestones]);

  const pillarBreakdown = useMemo(() => {
    const counts = {
      masters: { minutes: 0, count: 0 },
      research: { minutes: 0, count: 0 },
      income: { minutes: 0, count: 0 },
      health: { minutes: 0, count: 0 },
      other: { minutes: 0, count: 0 },
    };

    const computedBalance = workload?.pillarBalance;
    if (computedBalance && typeof computedBalance === 'object') {
      let hasData = false;
      for (const { key } of PILLAR_META) {
        const entry = computedBalance[key];
        if (typeof entry === 'number') {
          counts[key].minutes = entry;
          if (entry > 0) hasData = true;
        } else if (entry && typeof entry === 'object') {
          counts[key].minutes = Number(entry.minutes || entry.scheduledMinutes || 0);
          counts[key].count = Number(entry.count || entry.tasks || 0);
          if (counts[key].minutes > 0 || counts[key].count > 0) hasData = true;
        }
      }
      if (hasData) return counts;
    }

    for (const task of activeTasks) {
      const pillar = classifyPillar(task, milestonesById);
      const bucket = counts[pillar] ? pillar : 'other';
      const mins = Number(task.estimated_minutes ?? task.time_estimate_minutes ?? 30) || 30;
      counts[bucket].minutes += mins;
      counts[bucket].count += 1;
    }
    return counts;
  }, [workload, activeTasks, milestonesById]);

  const totalPillarMinutes = useMemo(
    () => Object.values(pillarBreakdown).reduce((acc, item) => acc + item.minutes, 0),
    [pillarBreakdown]
  );

  const overloadedDaysCount = useMemo(
    () => days.filter((d) => d.status === 'overloaded' || d.heavyCount > 1 || d.pressureRatio > 1.0).length,
    [days]
  );

  const filteredDays = useMemo(() => {
    if (filter === 'overloaded') {
      return days.filter((d) => d.status === 'overloaded' || d.heavyCount > 1 || d.pressureRatio > 1.0);
    }
    if (filter === 'milestones') {
      return days.filter((d) => (milestonesByDate[d.date] || []).length > 0);
    }
    return days;
  }, [days, filter, milestonesByDate]);

  const handleMarkMaintenanceRecovery = async (dateStr) => {
    if (!user?.id) return;
    setBusyAction(`mode-${dateStr}`);
    setActionMessage(null);
    try {
      const existing = (dayStates || []).find((ds) => ds.day === dateStr);
      const isCurrentlyRecovery = Boolean(existing?.unwell) || existing?.energy_tier === 'Low';
      const nextUnwell = !isCurrentlyRecovery;
      const nextTier = nextUnwell ? 'Unwell' : 'Medium';

      const { error } = await offlineUpsert('day_state', {
        id: existing?.id || generateUUID(),
        user_id: user.id,
        day: dateStr,
        energy_tier: nextTier,
        unwell: nextUnwell,
        updated_at: new Date().toISOString(),
      });

      if (error) throw error;
      setActionMessage(
        nextUnwell
          ? `Marked ${dateStr} as Maintenance/Recovery.`
          : `Restored ${dateStr} to standard capacity.`
      );
      await loadData();
    } catch (err) {
      console.error('[BlueprintView] handleMarkMaintenanceRecovery error:', err);
      setActionMessage('Failed to update day state.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSpreadOverloadedDay = async (day) => {
    if (!user?.id) return;
    const dayTasks = tasksByDate[day.date] || [];
    if (dayTasks.length <= 1) return;

    setBusyAction(`spread-${day.date}`);
    setActionMessage(null);
    try {
      // Keep 1 primary anchor task (prefer highest mental_load) on the overloaded day
      const sorted = [...dayTasks].sort((a, b) => {
        const rank = { high: 3, medium: 2, low: 1 };
        return (rank[b.mental_load] || 2) - (rank[a.mental_load] || 2);
      });
      const excessTasks = sorted.slice(1);

      // Build mutable projection of heavyCount and scheduledMinutes across the 14-day window
      const daySlots = days.map((d) => ({
        date: d.date,
        mode: d.mode,
        status: d.status,
        freeMinutes: Number(d.freeMinutes) || 0,
        scheduledMinutes: Number(d.scheduledMinutes) || 0,
        heavyCount: Number(d.heavyCount) || 0,
      }));

      const startIdx = daySlots.findIndex((d) => d.date === day.date);
      let movedCount = 0;

      for (const task of excessTasks) {
        const taskMins = Number(task.estimated_minutes ?? task.time_estimate_minutes ?? 30) || 30;
        const isHeavy = task.mental_load === 'high';

        const target = daySlots.find((candidate, idx) => {
          if (idx <= startIdx) return false;
          if (candidate.mode === 'recovery' || candidate.status === 'recovery') return false;
          if (isHeavy && candidate.heavyCount >= 1) return false;
          if (!isHeavy && candidate.heavyCount >= 1 && candidate.scheduledMinutes + taskMins > candidate.freeMinutes) {
            return false;
          }
          const projectedRatio = candidate.freeMinutes > 0
            ? (candidate.scheduledMinutes + taskMins) / candidate.freeMinutes
            : 2;
          return projectedRatio <= 0.95;
        });

        if (target) {
          const { error } = await offlineUpdate(
            'tasks',
            { id: task.id },
            { deadline: target.date }
          );
          if (!error) {
            target.scheduledMinutes += taskMins;
            if (isHeavy) target.heavyCount += 1;
            movedCount += 1;
          }
        }
      }

      setActionMessage(
        movedCount > 0
          ? `Spread ${movedCount} excess task${movedCount > 1 ? 's' : ''} from ${day.date} to open low-load days.`
          : `No open low-load days available after ${day.date}. Consider parking low-priority items.`
      );
      await loadData();
    } catch (err) {
      console.error('[BlueprintView] handleSpreadOverloadedDay error:', err);
      setActionMessage('Failed to spread overloaded tasks.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleParkTask = async (task) => {
    if (!user?.id || !task?.id) return;
    setBusyAction(`park-${task.id}`);
    setActionMessage(null);
    try {
      const { error } = await offlineUpdate(
        'tasks',
        { id: task.id },
        { status: 'parked', quadrant: null }
      );
      if (error) throw error;
      setActionMessage(`Parked "${task.title}".`);
      await loadData();
    } catch (err) {
      console.error('[BlueprintView] handleParkTask error:', err);
      setActionMessage('Failed to park task.');
    } finally {
      setBusyAction(null);
    }
  };

  const todayModeStyle = MODE_STYLES[todayMode] || MODE_STYLES.hyperfocus;

  return (
    <div className="w-full h-full min-h-0 flex flex-col p-3 sm:p-6 space-y-4 text-starlight font-body bg-void">
      {/* Top Cockpit Header */}
      <div className="bg-nebula border border-cosmic rounded-2xl p-4 shadow-xl shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-base sm:text-lg font-bold text-starlight flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#fbbf24]" />
              <span>14-Day Workload &amp; Rhythm Map</span>
            </h2>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold border ${todayModeStyle.badge}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${todayModeStyle.dot}`} />
              <span>{todayModeStyle.label}</span>
            </span>
            {overloadedDaysCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold border border-danger/50 bg-danger/15 text-danger">
                <ShieldAlert className="w-3 h-3" />
                <span className="tabular-nums">{overloadedDaysCount} Overloaded</span>
              </span>
            )}
          </div>
          <p className="text-xs text-starlight/65 font-mono">
            Anchor: {anchorDisplay} | 1-Primary Anchor / Day Cap Active
          </p>
        </div>

        {/* Filter & Refresh Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-stardust border border-cosmic p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-cosmic text-starlight border border-pulsar/50 font-bold'
                  : 'text-starlight/60 hover:text-starlight'
              }`}
            >
              All Days ({days.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('overloaded')}
              className={`px-3 py-1 rounded-lg text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                filter === 'overloaded'
                  ? 'bg-danger/20 text-danger border border-danger/50 font-bold'
                  : 'text-starlight/60 hover:text-danger'
              }`}
            >
              Overloaded ({overloadedDaysCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('milestones')}
              className={`px-3 py-1 rounded-lg text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1 ${
                filter === 'milestones'
                  ? 'bg-[#fbbf24]/20 text-[#fbbf24] border border-[#fbbf24]/50 font-bold'
                  : 'text-starlight/60 hover:text-[#fbbf24]'
              }`}
            >
              <Flag className="w-3 h-3" />
              <span>Milestones</span>
            </button>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            aria-label="Refresh Rhythm Map"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono bg-stardust border border-cosmic text-starlight/80 hover:text-starlight hover:border-pulsar/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className="bg-nebula border border-pulsar/40 rounded-xl px-3.5 py-2 text-xs font-mono text-nova flex items-center justify-between gap-2 shrink-0">
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-starlight/50 hover:text-starlight cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Burst & Recovery Meter + Life-Pillar Balance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 shrink-0">
        {/* Burst & Recovery Meter */}
        <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BatteryCharging className="w-4 h-4 text-emerald" />
              <h3 className="text-xs font-mono uppercase tracking-wider text-starlight/80 font-bold">
                Burst &amp; Recovery Meter
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums px-2 py-0.5 rounded-md bg-stardust border border-cosmic text-[#fbbf24] font-bold">
              {burstStreak}d heavy streak
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className={`h-2.5 flex-1 rounded-sm border border-cosmic ${
                  idx < burstStreak
                    ? burstStreak >= 2
                      ? 'bg-danger'
                      : 'bg-[#fbbf24]'
                    : 'bg-stardust'
                }`}
              />
            ))}
          </div>

          <p className="text-xs text-starlight/75 leading-relaxed">
            {modeReason}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-cosmic">
            <span className="text-[11px] font-mono text-starlight/60">
              {burstStreak >= 2
                ? 'Recommendation: Trigger Recovery or Maintenance mode today.'
                : 'Recommendation: Maintain 1 heavy anchor + recovery buffer.'}
            </span>
            <button
              type="button"
              onClick={() => handleMarkMaintenanceRecovery(effectiveAnchorDate)}
              disabled={busyAction === `mode-${effectiveAnchorDate}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-emerald/15 text-emerald border border-emerald/40 hover:bg-emerald/25 transition-colors cursor-pointer disabled:opacity-50"
            >
              <BatteryCharging className="w-3.5 h-3.5" />
              <span>Mark Maintenance/Recovery</span>
            </button>
          </div>
        </div>

        {/* Life-Pillar Balance */}
        <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-pulsar" />
              <h3 className="text-xs font-mono uppercase tracking-wider text-starlight/80 font-bold">
                Life-Pillar Balance
              </h3>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-starlight/60">
              {formatMinutes(totalPillarMinutes)} active load
            </span>
          </div>

          <div className="space-y-2">
            {PILLAR_META.map((pillar) => {
              const entry = pillarBreakdown[pillar.key] || { minutes: 0, count: 0 };
              const pct = totalPillarMinutes > 0
                ? Math.round((entry.minutes / totalPillarMinutes) * 100)
                : 0;
              return (
                <div key={pillar.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className={`font-semibold ${pillar.textClass}`}>{pillar.label}</span>
                    <span className="tabular-nums text-starlight/75">
                      {formatMinutes(entry.minutes)} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-stardust rounded-full overflow-hidden border border-cosmic">
                    <div
                      className={`h-full ${pillar.barClass}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Upcoming Milestones Strip (from live milestones table) */}
      {upcomingMilestones.length > 0 && (
        <div className="bg-nebula border border-cosmic rounded-2xl p-3.5 shrink-0">
          <div className="flex items-center gap-2 mb-2.5">
            <Clock className="w-3.5 h-3.5 text-nova" />
            <h3 className="text-xs font-mono uppercase tracking-wider text-starlight/80 font-bold">
              Active Milestones
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {upcomingMilestones.map((m) => {
              const daysLeft = calculateDaysRemaining(m.deadline, effectiveAnchorDate);
              const countLabel =
                daysLeft === 0
                  ? 'TODAY'
                  : daysLeft === 1
                  ? 'TOMORROW'
                  : daysLeft > 1
                  ? `${daysLeft}d left`
                  : `${Math.abs(daysLeft)}d overdue`;
              return (
                <div
                  key={m.id || m.title}
                  className="bg-stardust border border-cosmic rounded-xl p-2.5 flex flex-col justify-between gap-1"
                >
                  <span className="text-xs font-semibold text-starlight truncate">{m.title}</span>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-starlight/50">{m.deadline}</span>
                    <span className={daysLeft <= 2 ? 'text-danger font-bold' : 'text-[#fbbf24]'}>
                      {countLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 14-Day Calendar-Aware Pressure Map */}
      <div className="flex-1 min-h-0 space-y-3 overflow-y-auto pr-1">
        {filteredDays.length === 0 && (
          <div className="bg-nebula border border-dashed border-cosmic rounded-2xl p-8 text-center text-xs font-mono text-starlight/60">
            No days match the selected filter.
          </div>
        )}

        {filteredDays.map((day) => {
          const isToday = day.date === effectiveAnchorDate;
          const modeStyle = MODE_STYLES[day.mode] || MODE_STYLES.hyperfocus;
          const statusStyle = STATUS_STYLES[day.status] || STATUS_STYLES.balanced;
          const dayTasks = tasksByDate[day.date] || [];
          const dayMilestones = milestonesByDate[day.date] || [];
          const isOverloaded =
            day.status === 'overloaded' || day.heavyCount > 1 || day.pressureRatio > 1.0;
          const fillPct = day.freeMinutes > 0
            ? Math.min(100, Math.round((day.scheduledMinutes / day.freeMinutes) * 100))
            : day.scheduledMinutes > 0
            ? 100
            : 0;

          return (
            <div
              key={day.date}
              data-testid={`blueprint-day-${day.date}`}
              className={`rounded-2xl p-4 border transition-colors ${
                isToday
                  ? 'bg-nebula border-[#fbbf24]/60'
                  : isOverloaded
                  ? 'bg-nebula border-danger/50'
                  : 'bg-nebula border-cosmic'
              }`}
            >
              {/* Day Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-cosmic">
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar className={`w-3.5 h-3.5 ${isToday ? 'text-[#fbbf24]' : 'text-starlight/50'}`} />
                  <span className="font-display font-bold text-sm sm:text-base text-starlight">
                    {formatBlueprintDate(day.date)}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-starlight/50">
                    {day.date}
                  </span>
                  {isToday && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#fbbf24] text-void">
                      TODAY
                    </span>
                  )}
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${modeStyle.badge}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${modeStyle.dot}`} />
                    {modeStyle.label}
                  </span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${statusStyle.badge}`}>
                    {statusStyle.label}
                  </span>
                  {dayMilestones.map((m) => (
                    <span
                      key={m.id || m.title}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-danger/15 text-danger border border-danger/40"
                    >
                      <Flame className="w-3 h-3" />
                      {m.title}
                    </span>
                  ))}
                </div>

                {/* Day-level Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleMarkMaintenanceRecovery(day.date)}
                    disabled={busyAction === `mode-${day.date}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono bg-stardust border border-cosmic text-emerald hover:border-emerald/50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <BatteryCharging className="w-3 h-3" />
                    <span>Mark Maintenance/Recovery</span>
                  </button>

                  {isOverloaded && dayTasks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleSpreadOverloadedDay(day)}
                      disabled={busyAction === `spread-${day.date}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold bg-[#fbbf24]/15 border border-[#fbbf24]/50 text-[#fbbf24] hover:bg-[#fbbf24]/25 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Spread Overloaded Day</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Free vs Scheduled Minutes Bar & Counts */}
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <div className="flex items-center gap-3">
                    <span className="text-starlight">
                      Scheduled: <strong className="text-[#fbbf24]">{formatMinutes(day.scheduledMinutes)}</strong>
                    </span>
                    <span className="text-starlight/60">
                      Free Window: <strong className="text-emerald">{formatMinutes(day.freeMinutes)}</strong>
                    </span>
                    <span className="text-starlight/60">
                      Longest Block: {formatMinutes(day.longestWindowMin)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={day.heavyCount > 1 ? 'text-danger font-bold' : 'text-starlight/80'}>
                      Heavy: {day.heavyCount}
                    </span>
                    <span className="text-starlight/60">
                      Low/Med: {day.lowCount}
                    </span>
                    <span className={`font-bold ${day.pressureRatio > 1.0 ? 'text-danger' : 'text-nova'}`}>
                      {Number(day.pressureRatio || 0).toFixed(2)}x
                    </span>
                  </div>
                </div>

                <div className="w-full h-2 bg-stardust rounded-full overflow-hidden border border-cosmic">
                  <div
                    className={`h-full transition-all ${statusStyle.bar}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              </div>

              {/* Overload Warning */}
              {isOverloaded && (
                <div className="mt-3 px-3 py-2 rounded-xl bg-danger/10 border border-danger/40 flex items-start gap-2 text-xs text-danger">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-mono font-bold">
                      Overload Warning: {day.heavyCount > 1 ? `${day.heavyCount} heavy tasks (>1 anchor cap)` : 'Scheduled load exceeds free calendar window'}
                    </span>
                    {Array.isArray(day.overloadReasons) && day.overloadReasons.length > 0 && (
                      <p className="text-[11px] text-danger/90 font-mono">
                        {day.overloadReasons.join(' | ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Scheduled Tasks for this Day */}
              {dayTasks.length > 0 ? (
                <div className="mt-3 space-y-1.5">
                  {dayTasks.map((task) => {
                    const mins = task.estimated_minutes ?? task.time_estimate_minutes ?? 30;
                    const load = task.mental_load || 'medium';
                    return (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stardust border border-cosmic"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase font-bold shrink-0 ${
                              load === 'high'
                                ? 'bg-danger/15 text-danger border border-danger/40'
                                : load === 'low'
                                ? 'bg-emerald/15 text-emerald border border-emerald/40'
                                : 'bg-pulsar/15 text-nova border border-pulsar/40'
                            }`}
                          >
                            {load}
                          </span>
                          <span className="text-xs text-starlight truncate">{task.title}</span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono tabular-nums text-starlight/60">
                            {mins}m
                          </span>
                          <button
                            type="button"
                            onClick={() => handleParkTask(task)}
                            disabled={busyAction === `park-${task.id}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-void border border-cosmic text-starlight/75 hover:text-[#fbbf24] hover:border-[#fbbf24]/50 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Archive className="w-3 h-3" />
                            <span>Park</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 px-3 py-1.5 rounded-xl bg-stardust/60 border border-cosmic flex items-center gap-2 text-[11px] font-mono text-starlight/50">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald/70" />
                  <span>No tasks scheduled on this date.</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
