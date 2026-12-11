import React, { useState, useCallback, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { offlineSelect } from '../../lib/offlineApi';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { computeBurstAndMode, classifyPillar } from '../../lib/workloadRhythm';
import { getLocalDateStr } from '../../data/blueprintSchedule';
import {
  Sparkles, Star, Network, Bot, Clock, AlertTriangle,
  Zap, Target, Flame, RefreshCw, ChevronDown, Map,
  ShieldAlert, BatteryCharging, Layers, Activity,
  Terminal, Play, FileText, Upload, Trash2
} from 'lucide-react';
import MatrixCanvasView from './MatrixCanvasView';

const TodaysTasksShuffle = lazy(() => import('../TodaysTasksShuffle'));
const DayBriefView = lazy(() => import('./DayBriefView'));
const BlueprintView = lazy(() => import('./BlueprintView'));

const TabFallback = () => (
  <div className="flex items-center justify-center h-full w-full p-8">
    <div className="text-center space-y-2">
      <div className="w-2 h-2 rounded-full bg-gold mx-auto animate-ping" />
      <p className="font-display text-nova/60 text-xs tracking-wider">Loading...</p>
    </div>
  </div>
);

const SNAPSHOT_STORAGE_KEY = 'polaris_workload_snapshot';
const SNAPSHOT_HISTORY_KEY = 'polaris_workload_snapshots_history';
const LOCAL_REPORT_CACHE_KEY = 'polaris_local_audit_report_v1';
const LOCAL_RUNNER_URL = 'http://127.0.0.1:4177';

function readCachedLocalReport() {
  try {
    const raw = localStorage.getItem(LOCAL_REPORT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.markdown === 'string' && parsed.markdown.trim()) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeCachedLocalReport(markdown, source) {
  try {
    if (!markdown || !String(markdown).trim()) {
      localStorage.removeItem(LOCAL_REPORT_CACHE_KEY);
      return null;
    }
    const payload = {
      markdown: String(markdown),
      source: String(source || 'Local Cache'),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(LOCAL_REPORT_CACHE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

const RUBRIC_DIMENSIONS = [
  { key: 'd1', code: 'D1', label: 'Output & Focus', max: 20 },
  { key: 'd2', code: 'D2', label: 'Milestone Pace', max: 25 },
  { key: 'd3', code: 'D3', label: 'Horizon & Backlog Health', max: 20 },
  { key: 'd4', code: 'D4', label: 'Nourishment & Fuel', max: 15 },
  { key: 'd5', code: 'D5', label: 'Realistic Capacity & Calibration', max: 20 },
];

const STATUS_BADGE = {
  Good: 'border-emerald/50 bg-emerald/15 text-emerald',
  Fair: 'border-pulsar/50 bg-pulsar/15 text-nova',
  Poor: 'border-[#fbbf24]/50 bg-[#fbbf24]/15 text-[#fbbf24]',
  Critical: 'border-danger/50 bg-danger/15 text-danger',
  Pending: 'border-cosmic bg-stardust text-starlight/60',
};

const PILLAR_LABELS = [
  { key: 'masters', label: "Master's", color: 'text-[#fbbf24]', bar: 'bg-[#fbbf24]' },
  { key: 'research', label: 'FYP / Research', color: 'text-nova', bar: 'bg-pulsar' },
  { key: 'income', label: 'Income', color: 'text-emerald', bar: 'bg-emerald' },
  { key: 'health', label: 'Health', color: 'text-aurora', bar: 'bg-aurora' },
  { key: 'other', label: 'Other', color: 'text-starlight/75', bar: 'bg-dim' },
];

function readLocalSnapshotHistory() {
  try {
    const rawHistory = localStorage.getItem(SNAPSHOT_HISTORY_KEY);
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    const rawSingle = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (rawSingle) {
      const single = JSON.parse(rawSingle);
      if (single && typeof single === 'object') return [single];
    }
  } catch {
    // Safe fallback in storage-restricted environments
  }
  return [];
}

function writeLocalSnapshotHistory(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  try {
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(rows[0]));
    localStorage.setItem(SNAPSHOT_HISTORY_KEY, JSON.stringify(rows.slice(0, 5)));
  } catch {
    // Safe fallback
  }
}

function extractDimensionEntry(rubricScores, dimKey, defaultMax) {
  if (!rubricScores || typeof rubricScores !== 'object') return null;
  const source = rubricScores.dimensions || rubricScores;
  const raw = source[dimKey] || source[dimKey.toUpperCase()];
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return { score: raw, max: defaultMax, status: 'Fair', metricsSummary: '' };
  }
  if (typeof raw === 'object') {
    return {
      score: raw.score ?? null,
      max: raw.max ?? defaultMax,
      status: raw.status || 'Fair',
      metricsSummary: raw.metricsSummary || raw.summary || '',
    };
  }
  return null;
}

// Connected Audit & Sustainability Pulse Panel
function AuditorPanel({ onAuditDone }) {
  const { user } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [dayStates, setDayStates] = useState([]);
  const [pomodoroLogs, setPomodoroLogs] = useState([]);
  const [snapshots, setSnapshots] = useState(() => readLocalSnapshotHistory());
  const [loading, setLoading] = useState(true);

  // Local Agent Runner & local-only report state (never uploaded to Supabase)
  const initialCachedReport = useMemo(() => readCachedLocalReport(), []);
  const fileInputRef = useRef(null);
  const [runnerOnline, setRunnerOnline] = useState(false);
  const [runnerRunning, setRunnerRunning] = useState(false);
  const [runnerLogs, setRunnerLogs] = useState([]);
  const [runnerError, setRunnerError] = useState('');
  const [reportText, setReportText] = useState(() => initialCachedReport?.markdown || '');
  const [reportSource, setReportSource] = useState(() => initialCachedReport?.source || '');
  const [reportOpen, setReportOpen] = useState(() => Boolean(initialCachedReport?.markdown));

  const todayStr = useMemo(() => getLocalDateStr(), []);

  const probeLocalRunner = useCallback(async () => {
    if (typeof fetch !== 'function') {
      setRunnerOnline(false);
      return;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 800) : null;
    try {
      const res = await fetch(`${LOCAL_RUNNER_URL}/api/status`, {
        method: 'GET',
        signal: controller?.signal
      });
      if (res && res.ok) {
        const statusData = await res.json().catch(() => ({}));
        setRunnerOnline(true);
        setRunnerRunning(Boolean(statusData?.running));
        try {
          const repRes = await fetch(`${LOCAL_RUNNER_URL}/api/report`, { method: 'GET' });
          if (repRes && repRes.ok) {
            const repData = await repRes.json().catch(() => ({}));
            const md = repData?.report_markdown ?? repData?.report ?? repData?.markdown ?? '';
            if (typeof md === 'string' && md.trim()) {
              setReportText(md);
              setReportSource('Local Runner (docs/task_audit_report.md)');
              setReportOpen(true);
              writeCachedLocalReport(md, 'Local Runner (docs/task_audit_report.md)');
            }
          }
        } catch {
          // Report fetch optional
        }
      } else {
        setRunnerOnline(false);
      }
    } catch {
      setRunnerOnline(false);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }, []);

  const handleLocalReportFile = async (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (text && text.trim()) {
        const src = `Local File (${file.name})`;
        setReportText(text);
        setReportSource(src);
        setReportOpen(true);
        writeCachedLocalReport(text, src);
      }
    } catch (err) {
      setRunnerError(err?.message || 'Failed to read local report file.');
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleClearLocalReport = () => {
    setReportText('');
    setReportSource('');
    setReportOpen(false);
    writeCachedLocalReport('', '');
  };

  const loadAuditPulse = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [tasksRes, milestonesRes, dayStateRes, pomoRes] = await Promise.all([
        offlineSelect('tasks', { user_id: user.id }),
        offlineSelect('milestones', { user_id: user.id }),
        offlineSelect('day_state', { user_id: user.id }),
        offlineSelect('pomodoro_logs', { user_id: user.id }),
      ]);

      setTasks(tasksRes?.data || []);
      setMilestones(milestonesRes?.data || []);
      setDayStates(dayStateRes?.data || []);
      setPomodoroLogs(pomoRes?.data || []);

      if (supabase?.from) {
        try {
          const { data: snapRows, error: snapErr } = await supabase
            .from('workload_snapshots')
            .select('*')
            .eq('user_id', user.id)
            .order('snapshot_date', { ascending: false })
            .limit(5);

          if (!snapErr && Array.isArray(snapRows) && snapRows.length > 0) {
            setSnapshots(snapRows);
            writeLocalSnapshotHistory(snapRows);
          } else {
            const cached = readLocalSnapshotHistory();
            if (cached.length > 0) setSnapshots(cached);
          }
        } catch {
          const cached = readLocalSnapshotHistory();
          if (cached.length > 0) setSnapshots(cached);
        }
      }
    } catch (err) {
      console.error('[AuditorPanel] loadAuditPulse error:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadAuditPulse();
    probeLocalRunner();
  }, [loadAuditPulse, probeLocalRunner]);

  const handleRefreshAll = () => {
    loadAuditPulse();
    probeLocalRunner();
  };

  const handleRunAuditAndWorkload = async () => {
    if (runnerRunning || typeof fetch !== 'function') return;
    setRunnerRunning(true);
    setRunnerError('');
    setRunnerLogs(['Starting full_pipeline on Local Agent Runner...']);

    try {
      const res = await fetch(`${LOCAL_RUNNER_URL}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipeline: 'full_pipeline' })
      });

      if (res.status === 409) {
        setRunnerError('Pipeline already running on local runner.');
        return;
      }
      if (!res.ok) {
        setRunnerError(`Runner returned HTTP ${res.status}`);
        return;
      }

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            if (line.startsWith('data:')) {
              const payload = line.slice(5).trim();
              if (!payload) continue;
              try {
                const parsed = JSON.parse(payload);
                const msg = parsed.line || parsed.message || parsed.status || payload;
                setRunnerLogs((prev) => [...prev.slice(-120), String(msg)]);
              } catch {
                setRunnerLogs((prev) => [...prev.slice(-120), payload]);
              }
            }
          }
        }
      } else {
        const data = await res.json().catch(() => ({}));
        if (data?.output) {
          setRunnerLogs((prev) => [...prev, String(data.output)]);
        } else {
          setRunnerLogs((prev) => [...prev, 'Pipeline finished.']);
        }
      }

      await probeLocalRunner();
      await loadAuditPulse();
      onAuditDone?.();
    } catch (err) {
      setRunnerError(err?.message || 'Failed to stream from local runner.');
    } finally {
      setRunnerRunning(false);
    }
  };

  const latestSnapshot = snapshots[0] || null;

  const taskHealth = useMemo(() => {
    const active = (tasks || []).filter(
      (t) => !['done', 'parked', 'archived'].includes(t.status) && !t.parent_task_id
    );
    const unestimated = active.filter(
      (t) => !t.estimated_minutes && !t.time_estimate_minutes
    ).length;
    const inboxLeakage = active.filter(
      (t) => t.status === 'inbox' || !t.quadrant
    ).length;
    const overdue = active.filter(
      (t) => Boolean(t.deadline) && t.deadline < todayStr
    ).length;

    const completedTasks = (tasks || []).filter((t) => t.status === 'done');
    const todayStateRow = (dayStates || []).find((ds) => ds.day === todayStr) || null;
    const burstResult = computeBurstAndMode({
      todayStr,
      pomodoroLogs,
      completedTasks,
      dayStateRow: todayStateRow,
      rubricFlags: Array.isArray(latestSnapshot?.active_flags) ? latestSnapshot.active_flags : [],
    });

    const activeBurstStreak = Math.max(
      Number(burstResult?.burstStreak || 0),
      Number(latestSnapshot?.burst_streak || 0)
    );

    return {
      activeCount: active.length,
      unestimated,
      inboxLeakage,
      overdue,
      activeBurstStreak,
      dayMode: burstResult?.dayMode || latestSnapshot?.day_mode || 'hyperfocus',
      modeReason: burstResult?.reason || '',
    };
  }, [tasks, dayStates, pomodoroLogs, todayStr, latestSnapshot]);

  const activeFlags = useMemo(() => {
    const flags = [];
    const seen = new Set();
    const pushFlag = (text) => {
      const clean = String(text || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      flags.push(clean);
    };

    if (Array.isArray(latestSnapshot?.active_flags)) {
      latestSnapshot.active_flags.forEach(pushFlag);
    }

    if (taskHealth.activeBurstStreak >= 2) {
      pushFlag(
        `Burst Streak: ${taskHealth.activeBurstStreak} consecutive heavy days. Cap tomorrow to <=150m and 1 high-load anchor.`
      );
    }
    if (taskHealth.dayMode === 'recovery' || taskHealth.dayMode === 'maintenance') {
      pushFlag(
        `Sustainability Mode (${taskHealth.dayMode.toUpperCase()}): ${taskHealth.modeReason || 'Protective capacity throttle active.'}`
      );
    }
    if (flags.length === 0) {
      pushFlag('Sustainability Pulse: Burst streak and nourishment signals within nominal range.');
    }

    return flags;
  }, [latestSnapshot, taskHealth]);

  const trajectoryRows = useMemo(() => {
    if (Array.isArray(latestSnapshot?.rubric_scores?.trajectory) && latestSnapshot.rubric_scores.trajectory.length > 0) {
      return latestSnapshot.rubric_scores.trajectory.slice(0, 5);
    }
    if (snapshots.length > 0) {
      return snapshots.slice(0, 5).map((snap) => ({
        date: snap.snapshot_date,
        d1: extractDimensionEntry(snap.rubric_scores, 'd1', 20)?.score ?? '-',
        d2: extractDimensionEntry(snap.rubric_scores, 'd2', 25)?.score ?? '-',
        d3: extractDimensionEntry(snap.rubric_scores, 'd3', 20)?.score ?? '-',
        d4: extractDimensionEntry(snap.rubric_scores, 'd4', 15)?.score ?? '-',
        d5: extractDimensionEntry(snap.rubric_scores, 'd5', 20)?.score ?? '-',
        mode: snap.day_mode || 'hyperfocus',
        burstStreak: snap.burst_streak ?? 0,
      }));
    }
    return [];
  }, [snapshots, latestSnapshot]);

  const pillarSummary = useMemo(() => {
    const stored = latestSnapshot?.pillar_balance;
    const summary = {
      masters: 0,
      research: 0,
      income: 0,
      health: 0,
      other: 0,
    };

    if (stored && typeof stored === 'object') {
      let hasStored = false;
      for (const { key } of PILLAR_LABELS) {
        const val = stored[key];
        const mins = typeof val === 'number' ? val : Number(val?.minutes || val?.scheduledMinutes || 0);
        summary[key] = mins;
        if (mins > 0) hasStored = true;
      }
      if (hasStored) return summary;
    }

    const milestonesById = {};
    for (const m of milestones || []) {
      if (m.id) milestonesById[m.id] = m;
    }
    const active = (tasks || []).filter(
      (t) => !['done', 'parked', 'archived'].includes(t.status) && !t.parent_task_id
    );
    for (const t of active) {
      const p = classifyPillar(t, milestonesById);
      const mins = Number(t.estimated_minutes ?? t.time_estimate_minutes ?? 30) || 30;
      summary[summary[p] !== undefined ? p : 'other'] += mins;
    }
    return summary;
  }, [latestSnapshot, tasks, milestones]);

  const totalPillarMins = useMemo(
    () => Object.values(pillarSummary).reduce((sum, v) => sum + v, 0),
    [pillarSummary]
  );

  return (
    <div className="w-full px-4 sm:px-8 py-6 space-y-6 pb-32 bg-void text-starlight">
      {/* Header row */}
      <div className="bg-nebula border border-cosmic rounded-2xl p-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg text-starlight flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#fbbf24]" />
            <span>Audit &amp; Sustainability Pulse</span>
          </h2>
          <p className="text-xs text-starlight/65 mt-1 font-mono">
            {latestSnapshot?.snapshot_date
              ? `Synced Rubric v2 Snapshot: ${latestSnapshot.snapshot_date}`
              : 'Live Task Health & Rubric v2 Pulse (No synced snapshot yet)'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={loading}
          className="inline-flex items-center gap-2 bg-[#fbbf24] hover:bg-[#fbbf24]/90 disabled:opacity-50 text-void font-mono font-bold text-xs px-4 py-2 rounded-xl transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh Snapshot'}</span>
        </button>
      </div>

      {/* Local Agent Runner Bar */}
      <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-3" data-testid="local-agent-runner-bar">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2.5">
            <Terminal className={`w-4 h-4 ${runnerOnline ? 'text-emerald' : 'text-starlight/45'}`} />
            <div>
              <div className="text-xs font-mono font-bold text-starlight flex items-center gap-2">
                <span>Local Agent Runner</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] border ${
                    runnerOnline
                      ? 'bg-emerald/15 border-emerald/40 text-emerald'
                      : 'bg-stardust border-cosmic text-starlight/55'
                  }`}
                >
                  {runnerOnline ? 'Connected (127.0.0.1:4177)' : 'Offline / Tablet Mode'}
                </span>
              </div>
              {!runnerOnline && (
                <p className="text-[11px] font-mono text-starlight/55 mt-0.5">
                  Local Agent Runner unreachable (laptop only). Showing synced Supabase &amp; local pulse.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.txt,text/markdown,text/plain"
              onChange={handleLocalReportFile}
              className="hidden"
              data-testid="local-report-file-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stardust border border-cosmic text-xs font-mono text-starlight hover:border-[#fbbf24] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#fbbf24]" />
              <span>Open Local Report (.md)</span>
            </button>
            {reportText && (
              <>
                <button
                  type="button"
                  onClick={() => setReportOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stardust border border-cosmic text-xs font-mono text-starlight hover:border-[#fbbf24] transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#fbbf24]" />
                  <span>{reportOpen ? 'Hide Report' : 'View Report'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearLocalReport}
                  title="Clear cached local report"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stardust border border-cosmic text-xs font-mono text-starlight/60 hover:text-danger hover:border-danger/50 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {runnerOnline && (
              <button
                type="button"
                onClick={handleRunAuditAndWorkload}
                disabled={runnerRunning}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#fbbf24] hover:bg-[#fbbf24]/90 disabled:opacity-50 text-void text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{runnerRunning ? 'Running Pipeline...' : 'Run Audit & Workload'}</span>
              </button>
            )}
          </div>
        </div>

        {runnerError && (
          <div className="px-3 py-2 rounded-xl bg-danger/10 border border-danger/40 text-xs font-mono text-danger">
            {runnerError}
          </div>
        )}

        {runnerLogs.length > 0 && (
          <div
            data-testid="runner-log-viewer"
            className="bg-void border border-cosmic rounded-xl p-3 max-h-44 overflow-y-auto font-mono text-[11px] text-starlight/85 space-y-1"
          >
            {runnerLogs.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-words">
                {line}
              </div>
            ))}
          </div>
        )}

        {reportOpen && reportText && (
          <div className="bg-void border border-cosmic rounded-xl p-4 space-y-2" data-testid="task-audit-report-viewer">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-cosmic">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#fbbf24]">
                <FileText className="w-3.5 h-3.5" />
                <span>Local Strategic Audit Report (Browser-Only, Not Synced to Supabase)</span>
              </div>
              {reportSource && (
                <span className="text-[10px] font-mono text-starlight/55">{reportSource}</span>
              )}
            </div>
            <div className="max-h-96 overflow-y-auto space-y-1 pr-1 font-mono text-xs text-starlight/85">
              {reportText.split(/\r?\n/).map((rawLine, idx) => {
                const line = rawLine.trimEnd();
                if (!line.trim()) return <div key={idx} className="h-1.5" />;
                if (line.trim() === '---') return <hr key={idx} className="border-cosmic my-2" />;
                if (line.startsWith('# ')) {
                  return <h3 key={idx} className="text-sm font-display font-bold text-[#fbbf24] pt-1">{line.slice(2)}</h3>;
                }
                if (line.startsWith('## ')) {
                  return <h4 key={idx} className="text-xs font-display font-bold text-starlight pt-2 border-t border-cosmic/60">{line.slice(3)}</h4>;
                }
                if (line.startsWith('### ')) {
                  return <div key={idx} className="text-[11px] font-bold text-nova pt-1">{line.slice(4)}</div>;
                }
                if (line.startsWith('|')) {
                  return <div key={idx} className="text-[11px] text-starlight/80 whitespace-pre overflow-x-auto">{line}</div>;
                }
                return <div key={idx} className="whitespace-pre-wrap break-words leading-relaxed">{line}</div>;
              })}
            </div>
          </div>
        )}
      </div>

      {/* Live Task Health Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Unestimated',
            value: taskHealth.unestimated,
            color: taskHealth.unestimated > 0 ? 'text-[#fbbf24]' : 'text-emerald',
            icon: Clock,
          },
          {
            label: 'Inbox Leakage',
            value: taskHealth.inboxLeakage,
            color: taskHealth.inboxLeakage > 0 ? 'text-nova' : 'text-emerald',
            icon: AlertTriangle,
          },
          {
            label: 'Overdue',
            value: taskHealth.overdue,
            color: taskHealth.overdue > 0 ? 'text-danger' : 'text-emerald',
            icon: ShieldAlert,
          },
          {
            label: 'Active Burst Streak',
            value: `${taskHealth.activeBurstStreak}d`,
            color: taskHealth.activeBurstStreak >= 2 ? 'text-danger' : 'text-emerald',
            icon: Flame,
          },
        ].map(({ label, value, color, icon: Icon }) => (
          <div key={label} className="bg-nebula border border-cosmic rounded-xl p-4 text-center">
            <Icon className={`w-4 h-4 mx-auto mb-1 ${color}`} />
            <div className={`font-mono tabular-nums text-xl font-bold ${color}`}>{value}</div>
            <div className="text-xs font-mono text-starlight/65 mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      {/* D1-D5 Rubric v2 Separate Dimension Score Cards (no composite score, no letter grade) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-mono text-xs uppercase tracking-wider text-starlight/80 font-bold flex items-center gap-2">
            <Bot className="w-4 h-4 text-pulsar" />
            <span>Rubric v2 Dimension Scores</span>
          </h3>
          <span className="text-[11px] font-mono text-starlight/50">
            Separate Dimensions Only
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {RUBRIC_DIMENSIONS.map((dim) => {
            const entry = extractDimensionEntry(latestSnapshot?.rubric_scores, dim.key, dim.max);
            const status = entry?.status || 'Pending';
            const badgeStyle = STATUS_BADGE[status] || STATUS_BADGE.Pending;
            const scoreDisplay = entry?.score !== null && entry?.score !== undefined ? entry.score : '--';

            return (
              <div
                key={dim.key}
                data-testid={`rubric-card-${dim.key}`}
                className="bg-nebula border border-cosmic rounded-xl p-4 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#fbbf24]">{dim.code}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${badgeStyle}`}>
                    {status}
                  </span>
                </div>

                <div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-starlight">
                    {scoreDisplay}
                    <span className="text-xs text-starlight/50 font-normal"> / {entry?.max || dim.max}</span>
                  </div>
                  <div className="text-xs font-semibold text-starlight/85 mt-0.5">{dim.label}</div>
                </div>

                {entry?.metricsSummary && (
                  <p className="text-[11px] font-mono text-starlight/60 leading-snug border-t border-cosmic pt-2">
                    {entry.metricsSummary}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Flags (Always showing sustainability / burst flags) */}
      <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-2.5">
        <h3 className="font-mono text-xs uppercase tracking-wider text-starlight/80 font-bold flex items-center gap-2">
          <BatteryCharging className="w-4 h-4 text-emerald" />
          <span>Active Sustainability &amp; Burst Flags</span>
        </h3>
        <div className="space-y-2">
          {activeFlags.map((flag, idx) => {
            const isWarning = /overload|output at cost|burst|overdue|unestimated|unplanned/i.test(flag);
            return (
              <div
                key={`${idx}-${flag.slice(0, 24)}`}
                className={`px-3 py-2 rounded-xl border text-xs font-mono flex items-start gap-2 ${
                  isWarning
                    ? 'bg-danger/10 border-danger/40 text-danger'
                    : 'bg-stardust border-cosmic text-starlight/85'
                }`}
              >
                <ShieldAlert className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isWarning ? 'text-danger' : 'text-emerald'}`} />
                <span>{flag}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5-Day Trajectory Table (if stored) */}
      {trajectoryRows.length > 0 && (
        <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-3 overflow-x-auto">
          <h3 className="font-mono text-xs uppercase tracking-wider text-starlight/80 font-bold">
            5-Day Rubric Trajectory
          </h3>
          <table className="w-full text-left font-mono text-xs tabular-nums border-collapse">
            <thead>
              <tr className="border-b border-cosmic text-starlight/60">
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 px-2">D1 (/20)</th>
                <th className="py-2 px-2">D2 (/25)</th>
                <th className="py-2 px-2">D3 (/20)</th>
                <th className="py-2 px-2">D4 (/15)</th>
                <th className="py-2 px-2">D5 (/20)</th>
                <th className="py-2 pl-2">Mode</th>
              </tr>
            </thead>
            <tbody>
              {trajectoryRows.map((row, idx) => (
                <tr key={`${row.date || idx}`} className="border-b border-cosmic/60 text-starlight/85">
                  <td className="py-2 pr-3">{row.date || '-'}</td>
                  <td className="py-2 px-2">{row.d1 ?? '-'}</td>
                  <td className="py-2 px-2">{row.d2 ?? '-'}</td>
                  <td className="py-2 px-2">{row.d3 ?? '-'}</td>
                  <td className="py-2 px-2">{row.d4 ?? '-'}</td>
                  <td className="py-2 px-2">{row.d5 ?? '-'}</td>
                  <td className="py-2 pl-2 uppercase text-[11px] text-[#fbbf24]">
                    {row.mode || 'hyperfocus'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pillar Summary */}
      <div className="bg-nebula border border-cosmic rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-mono text-xs uppercase tracking-wider text-starlight/80 font-bold flex items-center gap-2">
            <Layers className="w-4 h-4 text-pulsar" />
            <span>Pillar Summary</span>
          </h3>
          <span className="font-mono text-xs tabular-nums text-starlight/60">
            {totalPillarMins}m total
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {PILLAR_LABELS.map((p) => {
            const mins = pillarSummary[p.key] || 0;
            const pct = totalPillarMins > 0 ? Math.round((mins / totalPillarMins) * 100) : 0;
            return (
              <div key={p.key} className="bg-stardust border border-cosmic rounded-xl p-3 space-y-1.5">
                <div className={`text-xs font-mono font-bold ${p.color}`}>{p.label}</div>
                <div className="font-mono tabular-nums text-sm font-bold text-starlight">
                  {mins}m <span className="text-[11px] text-starlight/50">({pct}%)</span>
                </div>
                <div className="w-full h-1.5 bg-void rounded-full overflow-hidden border border-cosmic">
                  <div className={`h-full ${p.bar}`} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Day Guide View
export default function DayGuideView() {
  const [activeSubTab, setActiveSubTab] = useState(() => {
    try {
      const pending = sessionStorage.getItem('polaris_pending_day_guide_tab');
      if (pending) {
        sessionStorage.removeItem('polaris_pending_day_guide_tab');
        return pending;
      }
    } catch (e) {}
    return 'spatial';
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    const handleNav = () => setActiveSubTab('brief');
    window.addEventListener('nav-day-brief', handleNav);
    const handleNavTaskDetails = (e) => {
      const taskId = e?.detail?.taskId;
      if (taskId) {
        try {
          sessionStorage.setItem('polaris_pending_nav_task_id', taskId);
        } catch (err) {}
      }
      setActiveSubTab('spatial');
    };
    window.addEventListener('nav-task-details', handleNavTaskDetails);
    return () => {
      window.removeEventListener('nav-day-brief', handleNav);
      window.removeEventListener('nav-task-details', handleNavTaskDetails);
    };
  }, []);

  // Shared cross-tab refresh counter - incrementing forces all sub-views to refetch
  const [refreshKey, setRefreshKey] = useState(0);

  const triggerRefresh = useCallback(() => setRefreshKey(k => k + 1), []);

  // Supabase Realtime - any INSERT/UPDATE on tasks table triggers a refresh across all tabs
  useEffect(() => {
    const channelName = `day-guide-${Math.random().toString(36).slice(2, 9)}`
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        triggerRefresh();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [triggerRefresh]);

  const tabs = [
    {
      id: 'spatial',
      label: 'MATRIX',
      fullLabel: 'CONSTELLATION MATRIX',
      icon: Network,
      iconColor: 'text-pulsar',
      activeStyle: 'bg-cosmic border border-pulsar/40 ',
    },
    {
      id: 'picks',
      label: 'PICKS',
      fullLabel: "TODAY'S PICKS",
      icon: Sparkles,
      iconColor: 'text-gold',
      activeStyle: 'bg-cosmic border border-gold/40 ',
    },
    {
      id: 'blueprint',
      label: 'BLUEPRINT',
      fullLabel: 'REALITY BLUEPRINT',
      icon: Map,
      iconColor: 'text-sky-400',
      activeStyle: 'bg-cosmic border border-sky-400/40 ',
    },
    {
      id: 'auditor',
      label: 'AUDITOR',
      fullLabel: 'AI AUDITOR',
      icon: Bot,
      iconColor: 'text-emerald-400',
      activeStyle: 'bg-cosmic border border-emerald-400/40 ',
    },
    {
      id: 'brief',
      label: 'BRIEF',
      fullLabel: 'DAY BRIEF',
      icon: Target,
      iconColor: 'text-amber-500',
      activeStyle: 'bg-cosmic border border-amber-500/40 ',
    },
  ];

  const currentTab = tabs.find(t => t.id === activeSubTab) || tabs[0];
  const CurrentIcon = currentTab.icon;

  return (
    <div className="w-full h-full text-starlight font-body flex flex-col overflow-hidden relative">
      {/* Compact Sub-Header */}
      <div className="glass border-b border-pulsar/30 pl-3 sm:pl-12 pr-3 sm:pr-14 py-2 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between gap-2 shadow-xl shrink-0">
        {/* Title */}
        <div className="flex items-center gap-2 min-w-fit shrink-0">
          <div className="w-7 h-7 rounded-full bg-gold/15 border border-gold/40 flex items-center justify-center text-gold shrink-0">
            <Star className="w-3.5 h-3.5 fill-current" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-starlight truncate">
              Day Guide
            </h1>
            <p className="text-xs text-nova/60 font-body italic truncate hidden md:block">
              Constellation matrix * WSJF picks * AI auditor
            </p>
          </div>
        </div>

        {/* Desktop Pill Sub-Navigation */}
        <div className="hidden md:flex glass border border-pulsar/40 p-0.5 rounded-xl items-center gap-0.5 shrink-0">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSubTab(tab.id)}
                title={tab.fullLabel}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? `text-starlight ${tab.activeStyle} font-bold`
                    : 'text-nova/60 hover:text-starlight hover:bg-pulsar/10'
                }`}
              >
                <Icon className={`w-3 h-3 ${isActive ? tab.iconColor : 'text-nova/60'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile Sub-Nav Popup Menu */}
        <div className="relative flex md:hidden shrink-0">
          <button
            onClick={() => setIsMenuOpen(v => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-mono uppercase tracking-wider glass border border-pulsar/40 text-starlight hover:bg-pulsar/10 transition-all cursor-pointer active:scale-95"
            aria-label="Toggle sub-navigation menu"
          >
            <CurrentIcon className={`w-3.5 h-3.5 ${currentTab.iconColor}`} />
            <span className="font-bold text-[11px]">{currentTab.label}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-nova/60 transition-transform duration-200 ${isMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {isMenuOpen && (
            <>
              <div 
                className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs" 
                onClick={() => setIsMenuOpen(false)} 
              />
              <div className="absolute right-0 top-full mt-2 z-50 w-48 glass border border-pulsar/40 rounded-xl p-1.5 shadow-2xl bg-[#030712]/95 backdrop-blur-xl space-y-1">
                {tabs.map(tab => {
                  const Icon = tab.icon;
                  const isActive = activeSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => {
                        setActiveSubTab(tab.id);
                        setIsMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-mono uppercase tracking-wider text-left transition-all cursor-pointer ${
                        isActive
                          ? 'text-amber-400 font-bold bg-pulsar/20 border border-pulsar/40'
                          : 'text-nova/70 hover:text-starlight hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : tab.iconColor}`} />
                      <span className="truncate">{tab.fullLabel || tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main View Area */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {activeSubTab === 'spatial' && (
          <div className="w-full h-full min-h-0 overflow-hidden">
            <MatrixCanvasView refreshTrigger={refreshKey} onTasksChanged={triggerRefresh} />
          </div>
        )}
        {activeSubTab === 'picks' && (
          <div className="w-full h-full min-h-0 overflow-y-auto scrollbar-hide">
            <Suspense fallback={<TabFallback />}>
              <TodaysTasksShuffle key={`picks-${refreshKey}`} />
            </Suspense>
          </div>
        )}
        {activeSubTab === 'blueprint' && (
          <div className="w-full h-full min-h-0 overflow-y-auto scrollbar-hide">
            <Suspense fallback={<TabFallback />}>
              <BlueprintView />
            </Suspense>
          </div>
        )}
        {activeSubTab === 'auditor' && (
          <div className="w-full h-full min-h-0 overflow-y-auto scrollbar-hide">
            <AuditorPanel key={`auditor-${refreshKey}`} onAuditDone={triggerRefresh} />
          </div>
        )}
        {activeSubTab === 'brief' && (
          <div className="w-full h-full min-h-0 overflow-y-auto scrollbar-hide">
            <Suspense fallback={<TabFallback />}>
              <DayBriefView />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}
