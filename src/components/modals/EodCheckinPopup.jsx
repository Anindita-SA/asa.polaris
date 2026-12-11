import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Moon,
  Check,
  Footprints,
  CheckSquare,
  Square,
  Utensils,
  Flame,
  Shield,
  BatteryCharging,
  Target
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { offlineSelect, offlineInsert, offlineUpdate, offlineUpsert, generateUUID } from '../../lib/offlineApi';
import { getLocalDateStr } from '../../data/blueprintSchedule';

const MEAL_TAGS = ['breakfast', 'lunch', 'dinner', 'snack'];

const TOMORROW_MODES = [
  { id: 'hyperfocus', label: 'Hyperfocus', energyTier: 'High', icon: Flame },
  { id: 'maintenance', label: 'Maintenance', energyTier: 'Low', icon: Shield },
  { id: 'recovery', label: 'Recovery', energyTier: 'Unwell', icon: BatteryCharging }
];

function getTomorrowDateStr(todayStr) {
  const [y, m, d] = todayStr.split('-').map(Number);
  return getLocalDateStr(new Date(y, m - 1, d + 1));
}

export default function EodCheckinPopup({ onDismiss, onComplete }) {
  const { user } = useAuth();
  const today = useMemo(() => getLocalDateStr(), []);
  const tomorrow = useMemo(() => getTomorrowDateStr(today), [today]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Walk/Movement
  const [walkDone, setWalkDone] = useState(false);
  const [existingWorkoutLog, setExistingWorkoutLog] = useState(null);

  // Habits
  const [habits, setHabits] = useState([]);
  const [habitLogsByHabitId, setHabitLogsByHabitId] = useState({});
  const [habitChecked, setHabitChecked] = useState({});

  // Slot 1 Hyperfocus Anchor
  const [slot1Plan, setSlot1Plan] = useState(null);
  const [slot1Task, setSlot1Task] = useState(null);
  const [anchorDone, setAnchorDone] = useState(false);

  // Tomorrow Mode
  const [tomorrowMode, setTomorrowMode] = useState('hyperfocus');
  const [existingTomorrowState, setExistingTomorrowState] = useState(null);

  // Missed Meals Batch Logger
  const [loggedMealTags, setLoggedMealTags] = useState(new Set());
  const [mealDrafts, setMealDrafts] = useState({});

  useEffect(() => {
    let active = true;
    const loadEodData = async () => {
      if (!user?.id) {
        setLoading(false);
        return;
      }
      try {
        const [
          habitsRes,
          habitLogsRes,
          workoutRes,
          planRes,
          tasksRes,
          mealsRes,
          tomorrowStateRes
        ] = await Promise.all([
          offlineSelect('habits', { user_id: user.id }),
          offlineSelect('habit_logs', { user_id: user.id, date: today }),
          offlineSelect('workout_logs', { user_id: user.id, log_date: today }),
          offlineSelect('daily_plan', { user_id: user.id, plan_date: today, slot: 1 }),
          offlineSelect('tasks', { user_id: user.id }),
          offlineSelect('meal_logs', { user_id: user.id, log_date: today }),
          offlineSelect('day_state', { user_id: user.id, day: tomorrow })
        ]);

        if (!active) return;

        // Habits & today's habit_logs (uses column `date`)
        const loadedHabits = habitsRes?.data || [];
        const logsMap = {};
        const checkedMap = {};
        for (const hl of habitLogsRes?.data || []) {
          if (hl.habit_id) {
            logsMap[hl.habit_id] = hl;
            checkedMap[hl.habit_id] = Boolean(hl.completed);
          }
        }
        setHabits(loadedHabits);
        setHabitLogsByHabitId(logsMap);
        setHabitChecked(checkedMap);

        // Workout / Walk log (uses column `log_date`)
        const todayWorkouts = workoutRes?.data || [];
        const walkRow =
          todayWorkouts.find((w) => String(w.day_type || '').toLowerCase() === 'walk') ||
          todayWorkouts[0] ||
          null;
        setExistingWorkoutLog(walkRow);
        setWalkDone(Boolean(walkRow?.done));

        // Slot 1 Hyperfocus Anchor
        const slot1 = (planRes?.data || [])[0] || null;
        setSlot1Plan(slot1);
        const linkedTask = slot1?.task_id
          ? (tasksRes?.data || []).find((t) => t.id === slot1.task_id) || null
          : null;
        setSlot1Task(linkedTask);
        setAnchorDone(slot1?.status === 'cleared' || linkedTask?.status === 'done');

        // Tomorrow day_state
        const tState = (tomorrowStateRes?.data || [])[0] || null;
        setExistingTomorrowState(tState);
        if (tState?.unwell || tState?.energy_tier === 'Unwell') {
          setTomorrowMode('recovery');
        } else if (tState?.energy_tier === 'Low') {
          setTomorrowMode('maintenance');
        } else {
          setTomorrowMode('hyperfocus');
        }

        // Meal logs (uses column `log_date`)
        const loggedSet = new Set();
        for (const m of mealsRes?.data || []) {
          if (m.meal_tag) {
            loggedSet.add(String(m.meal_tag).toLowerCase());
          }
        }
        setLoggedMealTags(loggedSet);

        const initialDrafts = {};
        for (const tag of MEAL_TAGS) {
          if (!loggedSet.has(tag)) {
            initialDrafts[tag] = { food_name: '', kcal: '', protein: '' };
          }
        }
        setMealDrafts(initialDrafts);
      } catch (err) {
        console.error('[EodCheckinPopup] Error loading EOD data:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadEodData();
    return () => {
      active = false;
    };
  }, [user?.id, today, tomorrow]);

  const handleDismiss = () => {
    try {
      localStorage.setItem('polaris_eod_checkin_date', today);
    } catch {}
    onDismiss?.();
  };

  const updateMealDraft = (tag, field, value) => {
    setMealDrafts((prev) => ({
      ...prev,
      [tag]: {
        ...(prev[tag] || { food_name: '', kcal: '', protein: '' }),
        [field]: value
      }
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user?.id || submitting) return;
    setSubmitting(true);
    setErrorMsg('');

    try {
      // 1. Walk / Movement toggle -> workout_logs (log_date)
      if (existingWorkoutLog?.id) {
        if (Boolean(existingWorkoutLog.done) !== walkDone) {
          const { error } = await offlineUpdate(
            'workout_logs',
            { id: existingWorkoutLog.id, user_id: user.id },
            { done: walkDone }
          );
          if (error) throw error;
        }
      } else if (walkDone) {
        const { error } = await offlineInsert('workout_logs', {
          id: generateUUID(),
          user_id: user.id,
          log_date: today,
          day_type: 'walk',
          done: true,
          logged_at: new Date().toISOString()
        });
        if (error) throw error;
      }

      // 2. Habits -> habit_logs (date)
      for (const h of habits) {
        const isChecked = Boolean(habitChecked[h.id]);
        const existingLog = habitLogsByHabitId[h.id];
        if (existingLog?.id) {
          if (Boolean(existingLog.completed) !== isChecked) {
            const { error } = await offlineUpdate(
              'habit_logs',
              { id: existingLog.id, user_id: user.id },
              { completed: isChecked }
            );
            if (error) throw error;
          }
        } else if (isChecked) {
          const { error } = await offlineInsert('habit_logs', {
            id: generateUUID(),
            user_id: user.id,
            habit_id: h.id,
            date: today,
            completed: true
          });
          if (error) throw error;
        }
      }

      // 3. Slot 1 Hyperfocus Anchor done toggle
      if (slot1Plan?.id) {
        const nextStatus = anchorDone ? 'cleared' : 'planned';
        if (slot1Plan.status !== nextStatus) {
          const { error } = await offlineUpdate(
            'daily_plan',
            { id: slot1Plan.id, user_id: user.id },
            { status: nextStatus, updated_at: new Date().toISOString() }
          );
          if (error) throw error;
        }
      }
      if (slot1Task?.id) {
        const nextTaskStatus = anchorDone ? 'done' : 'active';
        if (slot1Task.status !== nextTaskStatus) {
          const { error } = await offlineUpdate(
            'tasks',
            { id: slot1Task.id, user_id: user.id },
            { status: nextTaskStatus }
          );
          if (error) throw error;
        }
      }

      // 4. Tomorrow Mode pre-set -> day_state for tomorrow
      const tMeta = TOMORROW_MODES.find((m) => m.id === tomorrowMode) || TOMORROW_MODES[0];
      const { error: tStateErr } = await offlineUpsert('day_state', {
        id: existingTomorrowState?.id || generateUUID(),
        user_id: user.id,
        day: tomorrow,
        energy_tier: tMeta.energyTier,
        unwell: tomorrowMode === 'recovery',
        updated_at: new Date().toISOString()
      });
      if (tStateErr) throw tStateErr;

      // 5. Missed Meals Batch Logger -> meal_logs (log_date)
      for (const tag of MEAL_TAGS) {
        if (loggedMealTags.has(tag)) continue;
        const draft = mealDrafts[tag];
        const foodName = String(draft?.food_name || '').trim();
        if (!foodName) continue;

        const kcal = Number(draft?.kcal) || 0;
        const protein = Number(draft?.protein) || 0;
        const { error: mealErr } = await offlineInsert('meal_logs', {
          id: generateUUID(),
          user_id: user.id,
          log_date: today,
          logged_at: new Date().toISOString(),
          food_name: foodName,
          kcal,
          protein,
          carbs: 0,
          fat: 0,
          meal_tag: tag
        });
        if (mealErr) throw mealErr;
      }

      try {
        localStorage.setItem('polaris_eod_checkin_date', today);
      } catch {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('polaris-tasks-changed'));
      }

      onComplete?.({ walkDone, anchorDone, tomorrowMode });
      onDismiss?.();
    } catch (err) {
      console.error('[EodCheckinPopup] Submit failed:', err);
      setErrorMsg(err?.message || 'Could not save EOD check-in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const unloggedTags = MEAL_TAGS.filter((tag) => !loggedMealTags.has(tag));

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-void/85 backdrop-blur-sm p-3 sm:p-4"
      onClick={handleDismiss}
      role="dialog"
      aria-modal="true"
      aria-labelledby="eod-checkin-title"
    >
      <div
        className="relative w-full max-w-2xl bg-nebula border border-cosmic rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[90dvh] overflow-y-auto scrollbar-hide text-starlight"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-cosmic pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#fbbf24]/15 border border-[#fbbf24]/40 flex items-center justify-center shrink-0">
              <Moon className="w-5 h-5 text-[#fbbf24]" />
            </div>
            <div>
              <h2 id="eod-checkin-title" className="font-display text-base sm:text-lg font-bold text-starlight">
                EOD Daily Goal &amp; Meal Wrap
              </h2>
              <p className="text-xs font-mono text-starlight/65 mt-0.5">
                {today} | Close out movement, habits, anchor, and missed meals
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close EOD check-in"
            className="p-2 rounded-xl bg-stardust border border-cosmic text-starlight/70 hover:text-starlight transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs font-mono text-starlight/60">
            Loading today&apos;s logs...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Walk & Anchor Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setWalkDone((v) => !v)}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  walkDone
                    ? 'bg-emerald/15 border-emerald text-emerald'
                    : 'bg-stardust border-cosmic text-starlight/80 hover:border-starlight/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Footprints className="w-4 h-4 shrink-0" />
                  <div>
                    <div className="text-xs font-mono font-bold">Walk / Movement</div>
                    <div className="text-[11px] opacity-75">Today&apos;s movement check</div>
                  </div>
                </div>
                {walkDone ? <CheckSquare className="w-4 h-4 shrink-0" /> : <Square className="w-4 h-4 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => setAnchorDone((v) => !v)}
                disabled={!slot1Plan && !slot1Task}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50 ${
                  anchorDone
                    ? 'bg-[#fbbf24]/15 border-[#fbbf24] text-[#fbbf24]'
                    : 'bg-stardust border-cosmic text-starlight/80 hover:border-starlight/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Target className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-bold">Hyperfocus Anchor</div>
                    <div className="text-[11px] opacity-75 truncate">
                      {slot1Task?.title || (slot1Plan ? 'Slot 1 Planned' : 'No Slot 1 locked')}
                    </div>
                  </div>
                </div>
                {anchorDone ? <CheckSquare className="w-4 h-4 shrink-0" /> : <Square className="w-4 h-4 shrink-0" />}
              </button>
            </div>

            {/* Habits */}
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold">
                Today&apos;s Habits
              </div>
              {habits.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {habits.map((h) => {
                    const checked = Boolean(habitChecked[h.id]);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() =>
                          setHabitChecked((prev) => ({ ...prev, [h.id]: !prev[h.id] }))
                        }
                        className={`px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          checked
                            ? 'bg-emerald/15 border-emerald text-emerald'
                            : 'bg-stardust border-cosmic text-starlight/80 hover:border-starlight/30'
                        }`}
                      >
                        <span className="truncate font-medium">{h.title}</span>
                        {checked ? <CheckSquare className="w-4 h-4 shrink-0" /> : <Square className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs font-mono text-starlight/55">No active habits configured.</p>
              )}
            </div>

            {/* Missed Meals Batch Logger */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold flex items-center gap-1.5">
                  <Utensils className="w-3.5 h-3.5 text-[#fbbf24]" />
                  <span>Missed Meals Batch Logger</span>
                </span>
                <span className="text-[11px] font-mono text-starlight/55">
                  {MEAL_TAGS.length - unloggedTags.length}/{MEAL_TAGS.length} logged today
                </span>
              </div>

              {unloggedTags.length === 0 ? (
                <div className="px-3 py-2.5 rounded-xl bg-emerald/10 border border-emerald/30 text-xs font-mono text-emerald">
                  All meal slots (breakfast, lunch, dinner, snack) logged today.
                </div>
              ) : (
                <div className="space-y-2">
                  {unloggedTags.map((tag) => {
                    const draft = mealDrafts[tag] || { food_name: '', kcal: '', protein: '' };
                    return (
                      <div
                        key={tag}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-stardust border border-cosmic rounded-xl p-2.5"
                      >
                        <div className="sm:col-span-2 text-xs font-mono font-bold uppercase text-[#fbbf24]">
                          {tag}
                        </div>
                        <input
                          type="text"
                          value={draft.food_name}
                          onChange={(e) => updateMealDraft(tag, 'food_name', e.target.value)}
                          placeholder={`Quick ${tag} food...`}
                          aria-label={`${tag} food name`}
                          className="sm:col-span-6 bg-void border border-cosmic rounded-lg px-2.5 py-1.5 text-xs text-starlight placeholder:text-starlight/40 focus:outline-none focus:border-[#fbbf24]"
                        />
                        <input
                          type="number"
                          min="0"
                          value={draft.kcal}
                          onChange={(e) => updateMealDraft(tag, 'kcal', e.target.value)}
                          placeholder="kcal"
                          aria-label={`${tag} kcal`}
                          className="sm:col-span-2 bg-void border border-cosmic rounded-lg px-2 py-1.5 text-xs font-mono text-starlight placeholder:text-starlight/40 focus:outline-none focus:border-[#fbbf24]"
                        />
                        <input
                          type="number"
                          min="0"
                          value={draft.protein}
                          onChange={(e) => updateMealDraft(tag, 'protein', e.target.value)}
                          placeholder="protein g"
                          aria-label={`${tag} protein`}
                          className="sm:col-span-2 bg-void border border-cosmic rounded-lg px-2 py-1.5 text-xs font-mono text-starlight placeholder:text-starlight/40 focus:outline-none focus:border-[#fbbf24]"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Tomorrow Mode Pre-set */}
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-starlight/75 font-bold">
                Tomorrow Mode Pre-set ({tomorrow})
              </div>
              <div className="grid grid-cols-3 gap-2">
                {TOMORROW_MODES.map((m) => {
                  const Icon = m.icon;
                  const active = tomorrowMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTomorrowMode(m.id)}
                      className={`px-3 py-2 rounded-xl border text-xs font-mono flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#fbbf24]/15 border-[#fbbf24] text-[#fbbf24] font-bold'
                          : 'bg-stardust border-cosmic text-starlight/75 hover:text-starlight'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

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
                Dismiss
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#fbbf24] hover:bg-[#fbbf24]/90 text-void text-xs font-mono font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{submitting ? 'Saving Wrap...' : 'Save EOD Wrap'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
