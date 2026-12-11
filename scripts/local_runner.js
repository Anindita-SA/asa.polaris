#!/usr/bin/env node
/**
 * Polaris Local Agent Runner (HTTP + SSE Control Plane)
 *
 * Binds strictly to 127.0.0.1:4177 (never 0.0.0.0) so the Polaris PWA
 * (localhost or GitHub Pages HTTPS with Private Network Access) can trigger
 * whitelisted local pipelines and stream live logs.
 *
 * Usage:
 *   node scripts/local_runner.js
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import './lib/env_loader.js';
import { createClient } from '@supabase/supabase-js';
import { resolveLockedUserId } from './lib/db_schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 4177;

export const ALLOWED_PIPELINES = Object.freeze({
  daily_audit: Object.freeze(['scripts/audit_query.js', 'scripts/run_daily_audit.js']),
  rate_workload: Object.freeze(['scripts/rate_workload.js']),
  full_pipeline: Object.freeze([
    'scripts/task_triage.js',
    'scripts/audit_query.js',
    'scripts/run_daily_audit.js',
    'scripts/rate_workload.js'
  ])
});

export function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed)) return true;
  if (/^https:\/\/anindita-sa\.github\.io$/i.test(trimmed)) return true;
  return false;
}

function applyCorsAndPnaHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (origin) {
    res.setHeader('Vary', 'Origin');
    if (isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
  }
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function defaultFetchWorkloadSnapshot(projectRoot) {
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return null;

    const userId = resolveLockedUserId(projectRoot);
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await supabase
      .from('workload_snapshots')
      .select('snapshot_date, day_mode, burst_streak, available_focus_minutes, scheduled_load_minutes, pressure_ratio, rubric_scores, active_flags, updated_at')
      .eq('user_id', userId)
      .order('snapshot_date', { ascending: false })
      .limit(1);

    if (error || !Array.isArray(data) || data.length === 0) {
      return null;
    }
    return data[0];
  } catch {
    return null;
  }
}

function renderControlPanelHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Polaris Local Agent Runner</title>
  <style>
    :root {
      --bg-void: #06070a;
      --bg-surface: #11131a;
      --bg-surface-2: #171a24;
      --border: rgba(255, 255, 255, 0.1);
      --text-main: #f3f4f6;
      --text-muted: #9ca3af;
      --amber: #f59e0b;
      --amber-dim: rgba(245, 158, 11, 0.14);
      --green: #10b981;
      --red: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: var(--bg-void);
      color: var(--text-main);
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    }
    .wrap { max-width: 1100px; margin: 0 auto; display: grid; gap: 18px; }
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px;
    }
    .header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 18px; letter-spacing: 0.02em; }
    .pill {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--bg-surface-2);
      color: var(--text-muted);
    }
    .pill.running { color: var(--amber); border-color: var(--amber); background: var(--amber-dim); }
    .controls { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
    button {
      background: var(--bg-surface-2);
      color: var(--text-main);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover:not(:disabled) { border-color: var(--amber); color: var(--amber); }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    @media (max-width: 860px) { .grid { grid-template-columns: 1fr; } }
    h2 { margin: 0 0 10px 0; font-size: 14px; color: var(--amber); text-transform: uppercase; letter-spacing: 0.06em; }
    pre {
      margin: 0;
      background: var(--bg-void);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      height: 420px;
      overflow: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .meta { font-size: 12px; color: var(--text-muted); margin-bottom: 10px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="header">
        <h1>Polaris Local Agent Runner</h1>
        <span id="status-pill" class="pill">Idle</span>
      </div>
      <div class="controls">
        <button data-pipeline="daily_audit">Run Daily Audit</button>
        <button data-pipeline="rate_workload">Run Rate Workload</button>
        <button data-pipeline="full_pipeline">Run Full Pipeline</button>
        <button id="refresh-report">Refresh Report</button>
      </div>
    </div>
    <div class="grid">
      <div class="card">
        <h2>Live Pipeline Logs</h2>
        <div id="run-meta" class="meta">Ready on 127.0.0.1</div>
        <pre id="log-box"></pre>
      </div>
      <div class="card">
        <h2>Latest Audit Report</h2>
        <div id="snapshot-meta" class="meta">Loading snapshot...</div>
        <pre id="report-box">Loading...</pre>
      </div>
    </div>
  </div>
  <script>
    const statusPill = document.getElementById('status-pill');
    const logBox = document.getElementById('log-box');
    const reportBox = document.getElementById('report-box');
    const runMeta = document.getElementById('run-meta');
    const snapshotMeta = document.getElementById('snapshot-meta');
    const runButtons = Array.from(document.querySelectorAll('button[data-pipeline]'));

    function setRunning(running, label) {
      statusPill.textContent = running ? ('Running: ' + label) : 'Idle';
      statusPill.className = running ? 'pill running' : 'pill';
      runButtons.forEach(btn => { btn.disabled = running; });
    }

    function appendLog(text) {
      logBox.textContent += text + '\\n';
      logBox.scrollTop = logBox.scrollHeight;
    }

    async function refreshStatus() {
      const res = await fetch('/api/status');
      const data = await res.json();
      setRunning(Boolean(data.running), data.active_run ? data.active_run.pipeline : '');
    }

    async function refreshReport() {
      const res = await fetch('/api/report');
      const data = await res.json();
      reportBox.textContent = data.report_exists ? data.report_markdown : 'No docs/task_audit_report.md found yet.';
      if (data.workload_snapshot) {
        const s = data.workload_snapshot;
        snapshotMeta.textContent = 'Snapshot ' + s.snapshot_date + ' | Mode: ' + s.day_mode + ' | Pressure: ' + s.pressure_ratio + ' | Burst: ' + s.burst_streak;
      } else {
        snapshotMeta.textContent = 'No workload_snapshots summary available.';
      }
    }

    async function runPipeline(pipeline) {
      logBox.textContent = '';
      setRunning(true, pipeline);
      runMeta.textContent = 'Streaming ' + pipeline + '...';
      try {
        const res = await fetch('/api/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pipeline })
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          appendLog('ERROR (' + res.status + '): ' + (err.error || res.statusText));
          await refreshStatus();
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\\n\\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataLine = frame.split('\\n').find(l => l.startsWith('data: '));
            if (!dataLine) continue;
            const evt = JSON.parse(dataLine.slice(6));
            if (evt.line) appendLog('[' + evt.step + '] ' + evt.line);
            else if (evt.step && evt.index !== undefined) appendLog('==> Step ' + (evt.index + 1) + '/' + evt.total + ': ' + evt.step);
            else if (evt.exit_code !== undefined) runMeta.textContent = 'Completed ' + pipeline + ' (exit ' + evt.exit_code + ', ' + evt.duration_ms + 'ms)';
          }
        }
      } catch (err) {
        appendLog('Stream error: ' + err.message);
      } finally {
        await refreshStatus();
        await refreshReport();
      }
    }

    runButtons.forEach(btn => {
      btn.addEventListener('click', () => runPipeline(btn.dataset.pipeline));
    });
    document.getElementById('refresh-report').addEventListener('click', refreshReport);
    refreshStatus();
    refreshReport();
  </script>
</body>
</html>`;
}

function runScriptStep(spawnFn, scriptRelPath, args, cwd, onLine) {
  return new Promise(resolve => {
    const child = spawnFn('node', [scriptRelPath, ...args], {
      cwd,
      env: process.env,
      shell: false
    });

    const handleChunk = (streamName, chunk) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        if (line.length > 0) {
          onLine(streamName, line);
        }
      }
    };

    if (child.stdout) {
      child.stdout.on('data', chunk => handleChunk('stdout', chunk));
    }
    if (child.stderr) {
      child.stderr.on('data', chunk => handleChunk('stderr', chunk));
    }

    child.on('error', err => {
      onLine('stderr', err.message || 'Failed to spawn process');
      resolve(1);
    });

    child.on('close', code => {
      resolve(typeof code === 'number' ? code : 1);
    });
  });
}

export function createRunnerServer(options = {}) {
  const projectRoot = options.projectRoot || DEFAULT_PROJECT_ROOT;
  const spawnFn = options.spawnFn || spawn;
  const fetchWorkloadSnapshotFn = options.fetchWorkloadSnapshotFn || defaultFetchWorkloadSnapshot;
  const port = Number(options.port || DEFAULT_PORT);

  let activeRun = null;
  let lastRun = null;

  const server = http.createServer(async (req, res) => {
    applyCorsAndPnaHeaders(req, res);

    if (req.method === 'OPTIONS') {
      if (req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
        sendJson(res, 403, { ok: false, error: 'Origin not allowed' });
        return;
      }
      res.statusCode = 204;
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://${DEFAULT_HOST}:${port}`);
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(renderControlPanelHtml());
      return;
    }

    if (req.method === 'GET' && pathname === '/api/status') {
      sendJson(res, 200, {
        ok: true,
        running: Boolean(activeRun),
        active_run: activeRun,
        last_run: lastRun,
        allowed_pipelines: Object.keys(ALLOWED_PIPELINES),
        host: DEFAULT_HOST,
        port
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/report') {
      const reportPath = path.join(projectRoot, 'docs', 'task_audit_report.md');
      const reportExists = fs.existsSync(reportPath);
      const reportMarkdown = reportExists ? fs.readFileSync(reportPath, 'utf8') : '';
      const workloadSnapshot = await fetchWorkloadSnapshotFn(projectRoot);
      sendJson(res, 200, {
        ok: true,
        report_exists: reportExists,
        report_markdown: reportMarkdown,
        workload_snapshot: workloadSnapshot
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/run') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
        return;
      }

      const pipeline = body.pipeline || reqUrl.searchParams.get('pipeline');
      if (!pipeline || !Object.prototype.hasOwnProperty.call(ALLOWED_PIPELINES, pipeline)) {
        sendJson(res, 400, {
          ok: false,
          error: 'Invalid or disallowed pipeline',
          allowed_pipelines: Object.keys(ALLOWED_PIPELINES)
        });
        return;
      }

      const dateArg = body.date || reqUrl.searchParams.get('date') || null;
      if (dateArg !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(dateArg))) {
        sendJson(res, 400, { ok: false, error: 'Invalid date format (expected YYYY-MM-DD)' });
        return;
      }

      if (activeRun) {
        sendJson(res, 409, {
          ok: false,
          error: 'Pipeline already running',
          active_run: activeRun
        });
        return;
      }

      const startedAt = Date.now();
      const steps = [...ALLOWED_PIPELINES[pipeline]];
      activeRun = {
        pipeline,
        started_at: new Date(startedAt).toISOString(),
        steps
      };

      const streamMode = reqUrl.searchParams.get('stream') !== '0';
      const args = dateArg ? [String(dateArg)] : [];
      const collectedLogs = [];

      const writeSse = (eventName, data) => {
        if (!streamMode || res.writableEnded) return;
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      if (streamMode) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        writeSse('start', { pipeline, steps, started_at: activeRun.started_at });
      }

      let exitCode = 0;
      try {
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i];
          writeSse('step', { step, index: i, total: steps.length });
          exitCode = await runScriptStep(spawnFn, step, args, projectRoot, (streamName, line) => {
            const entry = { stream: streamName, step, line };
            if (!streamMode) {
              collectedLogs.push(entry);
            } else {
              writeSse('log', entry);
            }
          });
          if (exitCode !== 0) {
            break;
          }
        }
      } finally {
        const durationMs = Date.now() - startedAt;
        lastRun = {
          pipeline,
          exit_code: exitCode,
          duration_ms: durationMs,
          finished_at: new Date().toISOString()
        };
        activeRun = null;

        if (streamMode) {
          writeSse('done', { ok: exitCode === 0, pipeline, exit_code: exitCode, duration_ms: durationMs });
          if (!res.writableEnded) {
            res.end();
          }
        } else {
          sendJson(res, exitCode === 0 ? 200 : 500, {
            ok: exitCode === 0,
            pipeline,
            exit_code: exitCode,
            duration_ms: durationMs,
            steps,
            logs: collectedLogs
          });
        }
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  });

  return server;
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMainModule) {
  const port = Number(process.env.RUNNER_PORT || DEFAULT_PORT);
  const server = createRunnerServer({ port });
  server.listen(port, DEFAULT_HOST, () => {
    console.log(`[local_runner] Listening strictly on http://${DEFAULT_HOST}:${port}`);
  });
}
