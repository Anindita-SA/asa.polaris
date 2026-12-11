import React, { useState, useEffect, useMemo } from 'react';
import { X, Flame, Shield, BatteryCharging, Target, Plus, Check, Terminal } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { offlineSelect, offlineInsert, offlineUpsert, generateUUID } from '../../lib/offlineApi';
import { getLocalDateStr } from '../../data/blueprintSchedule';
import { isOpenTask } from '../../lib/taskState';

const RUNNER_BASE_URL = 'http://127.0.0.1:4177';

const MODES = [
  {
    id: 'hyperfocus',
    label: 'Hyperfocus',
    energyTier: 'High',
    desc: '1 deep-work anchor + 2 small support tasks',
    icon: Flame,
    activeClass: 'border-[#fbbf24] bg-[#fbbf24]/15 text-[#fbbf24]'
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    energyTier: 'Low',
    desc: 'Low-load admin & upkeep sweeps only',
    icon: Shield,
    activeClass: 'border-pulsar bg-pulsar/15 text-nova'
  },
  {
    id: 'recovery',
    label: 'Recovery',
    energyTier: 'Unwell',
    desc: 'Rest mode active, light restorative pace',
    icon: BatteryCharging,
    activeClass: 'border-emerald bg-emerald/15 text-emerald'
  }
];

const PILLARS = [
  { id: 'masters', label: "Master's" },
  { id: 'research', label: 'Research' },
  { id: 'income', label: 'Income' },
  { id: 'health', label: 'Health' },
  { id: 'other', label: 'Other' }
];

async function probeLocalRunner(timeoutMs = 800) {
  if (typeof fetch !== 'function') return false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${RUNNER_BASE_URL}/api/status`, {
      method: 'GET',
      signal: controller?.signal
    });
    return Boolean(res && res.ok);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export default function MorningFocusPopup({ onDismiss, onComplete }) {
  const { user } = useAuth();
  const today = useMemo(() => getLocalDateStr(), []);

  const [mode, setMode] = useState('hyperfocus');
  const [pillar, setPillar] = useState('');
  const [tasks, setTasks] = useState([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [runnerStatus, setRunnerStatus] = useState('');

  useEffect(() => {
    let active = true;
    const loadTasks = async () => {
      if (!user?.id) {
        setLoadingTasks(false);
        return;
      }
      try {
        const { data } = await offlineSelect('tasks', { user_id: user.id });
        if (!active) return;
        const open = (data || [])
          .filter((t) => isOpenTask(t) && !t.parent_task_id)
          .sort((a, b) => {
            const quadOrder = {
              urgent_important: 0,
              important_not_urgent: 1,
              urgent_not_important: 2,
              neither: 3
            };
            const qa = quadOrder[a.quadrant] ?? 4;
            const qb = quadOrder[b.quadrant] ?? 4;
            if (qa !== qb) return qa - qb;
            const da = a.deadline || '9999-12-31';
            const db = b.deadline || '9999-12-31';
            return da.localeCompare(db);
          })
          .slice(0, 8);
        setTasks(open);
        if (open.length > 0) {
          setSelectedTaskId(open[0].id);
        }
      } catch (err) {
        console.error('[MorningFocusPopup] Failed to load tasks:', err);
      } finally {
        if (active) setLoadingTasks(false);
      }
    };
    loadTasks();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleDismiss = () => {
    try {
      localStorage.setItem('polaris_morning_focus_date', today);
    } catch {}
    onDismiss?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user?.id || submitting) return;

    setSubmitting(true);
    setErrorMsg('');

    try {
      const selectedModeMeta = MODES.find((m) => m.id === mode) || MODES[0];
      const energyTier = selectedModeMeta.energyTier;
      const isUnwell = mode === 'recovery';

      // 1. Resolve or create Hyperfocus Anchor task
      let anchorTaskId = selectedTaskId || null;
      const trimmedTitle = newTaskTitle.trim();
      if (trimmedTitle) {
        const newId = generateUUID();
        const { data: inserted, error: insertErr } = await offlineInsert('tasks', {
          id: newId,
          user_id: user.id,
          title: trimmedTitle,
          status: 'active',
          quadrant: 'urgent_important',
          mental_load: mode === 'hyperfocus' ? 'high' : 'low',
          estimated_minutes: mode === 'hyperfocus' ? 60 : 25,
          deadline: today,
          deadline_source: 'manual',
          category: 'normal',
          notes: pillar ? `Pillar: ${pillar}` : null
        });
        if (insertErr) throw insertErr;
        anchorTaskId = inserted?.[0]?.id || newId;
      }

      // 2. Upsert day_state for today
      const { data: existingStates } = await offlineSelect('day_state', {
        user_id: user.id,
        day: today
      });
      const existingState = existingStates?.[0];

      const { error: stateErr } = await offlineUpsert('day_state', {
        id: existingState?.id || generateUUID(),
        user_id: user.id,
        day: today,
        energy_tier: energyTier,
        unwell: isUnwell,
        updated_at: new Date().toISOString()
      });
      if (stateErr) throw stateErr;

      // 3. Lock Slot 1 in daily_plan
      if (anchorTaskId) {
        const { data: existingPlans } = await offlineSelect('daily_plan', {
          user_id: user.id,
          plan_date: today,
          slot: 1
        });
        const existingSlot1 = existingPlans?.[0];

        const { error: planErr } = await offlineUpsert('daily_plan', {
          id: existingSlot1?.id || generateUUID(),
          user_id: user.id,
          plan_date: today,
          slot: 1,
          task_id: anchorTaskId,
          unit: existingSlot1?.unit || 'min',
          target_boxes: existingSlot1?.target_boxes || 1,
          done_boxes: existingSlot1?.done_boxes || 0,
          source: 'manual',
          locked: true,
          status: 'planned',
          energy_tier: energyTier,
          updated_at: new Date().toISOString()
        });
        if (planErr) throw planErr;
      }

      try {
        localStorage.setItem('polaris_morning_focus_date', today);
      } catch {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('polaris-tasks-changed'));
      }

      // 4. Probe local runner on laptop (non-blocking if offline/tablet)
      const reachable = await probeLocalRunner(800);
      if (reachable) {
        setRunnerStatus('Local Agent Runner detected. Triggering full pipeline...');
        try {
          const runRes = await fetch(`${RUNNER_BASE_URL}/api/run?stream=0`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pipeline: 'full_pipeline' })
          });
          if (runRes.ok) {
            setRunnerStatus('Pipeline triggered on local runner.');
          } else if (runRes.status === 409) {
            setRunnerStatus('Local runner is already running a pipeline.');
          } else {
            setRunnerStatus('Saved to Polaris. Local runner returned status ' + runRes.status);
          }
        } catch {
          setRunnerStatus('Saved to Polaris. Local runner unreachable.');
        }
      }

      onComplete?.({ mode, anchorTaskId, pillar });
      onDismiss?.();
    } catch (err) {
      console.error('[MorningFocusPopup] Submit failed:', err);
      setErrorMsg(err?.message || 'Could not save morning focus. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-void/85 backdrop-blur-sm p-3 sm:p-4"
      onClick={handleDismiss}
      role="dialog"
      aria-modal="true"
      aria-labelledby="morning-focus-title"
    >
      <div
        className="relative w-full max-w-xl bg-nebula border border-cosmic rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[90dvh] overflow-y-auto scrollbar-hide text-starlight"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-cosmic pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#fbbf24]/15 border border-[#fbbf24]/40 flex items-center justify-center shrink-0">
              <Target className="w-5 h-5 text-[#fbbf24]" />
            </div>
            <div>
              <h2 id="morning-focus-title" className="font-display text-base sm:text-lg font-bold text-starlight">
                What do you want to focus on today?
              </h2>
              <p className="text-xs font-mono text-starlight/65 mt-0.5">
                {today} | Lock Slot 1 &amp; calibrate energy rhythm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close morning focus"
            className="p-2 rounded-xl bg-stardust border border-cosmic text-starlight/70 hover:text-starlight transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Day Mode */}
          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold">
              1. Today&apos;s Rhythm Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {MODES.map((m) => {
                const Icon = m.icon;
                const isSelected = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? m.activeClass
                        : 'bg-stardust border-cosmic text-starlight/80 hover:border-starlight/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-mono text-xs font-bold">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{m.label}</span>
                    </div>
                    <p className="text-[11px] text-starlight/65 mt-1 leading-snug">{m.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hyperfocus Anchor Picker */}
          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold">
              2. Hyperfocus Anchor (Locks Slot 1)
            </label>
            {loadingTasks ? (
              <div className="text-xs font-mono text-starlight/60 py-2">Loading pending tasks...</div>
            ) : tasks.length > 0 ? (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {tasks.map((t) => {
                  const selected = selectedTaskId === t.id && !newTaskTitle.trim();
                  const mins = t.estimated_minutes ?? t.time_estimate_minutes ?? 30;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTaskId(t.id);
                        setNewTaskTitle('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#fbbf24]/15 border-[#fbbf24] text-starlight'
                          : 'bg-stardust border-cosmic text-starlight/80 hover:border-starlight/30'
                      }`}
                    >
                      <span className="truncate font-medium">{t.title}</span>
                      <span className="font-mono text-[11px] text-starlight/60 shrink-0 tabular-nums">
                        {mins}m
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs font-mono text-starlight/60">No open tasks found. Create one below.</p>
            )}

            <div className="pt-1">
              <div className="flex items-center gap-2 bg-stardust border border-cosmic rounded-xl px-3 py-2 focus-within:border-[#fbbf24]">
                <Plus className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" />
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Or type a new Hyperfocus Anchor task..."
                  className="w-full bg-transparent text-xs text-starlight placeholder:text-starlight/40 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Optional Life Pillar */}
          <div className="space-y-2">
            <label className="block text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold">
              3. Life Pillar (Optional)
            </label>
            <div className="flex flex-wrap gap-2">
              {PILLARS.map((p) => {
                const active = pillar === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPillar(active ? '' : p.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#fbbf24]/15 border-[#fbbf24] text-[#fbbf24] font-bold'
                        : 'bg-stardust border-cosmic text-starlight/70 hover:text-starlight'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {runnerStatus && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-stardust border border-cosmic text-xs font-mono text-emerald">
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>{runnerStatus}</span>
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-danger/15 border border-danger/40 text-xs font-mono text-danger">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-cosmic">
            <button
              type="button"
              onClick={handleDismiss}
              className="px-4 py-2 rounded-xl bg-stardust border border-cosmic text-xs font-mono text-starlight/75 hover:text-starlight cursor-pointer"
            >
              Skip for Today
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#fbbf24] hover:bg-[#fbbf24]/90 text-void text-xs font-mono font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{submitting ? 'Locking Focus...' : 'Lock Today Focus'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
