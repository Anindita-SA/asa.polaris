#!/usr/bin/env node
/**
 * Polaris Daily Audit Automation Pipeline (Strictly Local Ollama qwen3:4b)
 *
 * Orchestrates:
 * 1. Ollama availability check (exits 1 if unreachable; zero cloud fallbacks)
 * 2. Archive previous docs/task_audit_report.md
 * 3. Run scripts/audit_query.js -> scripts/temp_audit_data.json
 * 4. Compute deterministic Rubric v2 scores & flags
 * 5. Invoke local Ollama qwen3:4b with strict JSON schema + 1 repair retry
 * 6. Validate, normalize, and render docs/task_audit_report.md
 * 7. Deploy 3 primaries via scripts/deploy_daily_objectives.js (unless --report-only)
 * 8. Update docs/PROGRESS.md (and .agents/CONTEXT.md if significant shift)
 * 9. Clean up scripts/temp_audit_data.json in finally
 *
 * Usage:
 *   node scripts/run_daily_audit.js [YYYY-MM-DD] [--report-only] [--no-think]
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';
import { createClient } from '@supabase/supabase-js';
import './lib/env_loader.js';
import {
  DEFAULT_STRATEGY_SUMMARY,
  buildAuditPrompt,
  buildAuditPromptPayload,
  buildProgressEntry,
  computeRubricScores,
  getAuditJsonSchema,
  parseRecentProgressRows,
  renderAuditReport,
  scrubDashes,
  shouldUpdateContext,
  validateAndNormalizeLlmOutput
} from './lib/audit_rubric.js';

const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const OLLAMA_GENERATE_URL = `${OLLAMA_BASE_URL}/api/generate`;
const OLLAMA_TIMEOUT_MS = 300000;
const STRATEGY_DOC_PATH = process.env.POLARIS_STRATEGY_PATH || '';

function parseCliArgs(argv) {
  let auditDate = null;
  let reportOnly = false;
  let useThink = false;

  for (const arg of argv) {
    if (arg === '--report-only') {
      reportOnly = true;
    } else if (arg === '--think') {
      useThink = true;
    } else if (arg === '--no-think') {
      useThink = false;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
      auditDate = arg;
    }
  }

  if (!auditDate) {
    const now = new Date();
    const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    auditDate = process.env.AUDIT_DATE || localNow.toISOString().split('T')[0];
  }

  return { auditDate, reportOnly, useThink };
}

async function checkOllamaReady() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/`, { signal: controller.signal });
    clearTimeout(timeoutId);
    return res.ok;
  } catch {
    clearTimeout(timeoutId);
    return false;
  }
}

function extractReportDate(reportContent) {
  const lines = reportContent.split(/\r?\n/);
  const dateLine = lines.find(l => /^\*\*Date:\*\*/i.test(l)) || lines[1] || '';
  const match = dateLine.match(/\*\*Date:\*\*\s*(?:[A-Za-z]+,\s*)?([A-Za-z]+\s+\d{1,2},\s+\d{4})/i);
  if (!match) return null;

  const parsed = new Date(`${match[1]} UTC`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().split('T')[0];
}

function archiveExistingReport(reportPath, archiveDir) {
  if (!fs.existsSync(reportPath)) return null;

  const existing = fs.readFileSync(reportPath, 'utf8');
  if (!existing.trim()) return null;

  fs.mkdirSync(archiveDir, { recursive: true });
  const parsedDate = extractReportDate(existing);

  if (parsedDate) {
    const targetPath = path.join(archiveDir, `task_audit_report_${parsedDate}.md`);
    fs.copyFileSync(reportPath, targetPath);
    return targetPath;
  }

  const fallbackStamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fallbackPath = path.join(archiveDir, `task_audit_report_unknown_${fallbackStamp}.md`);
  fs.copyFileSync(reportPath, fallbackPath);
  return fallbackPath;
}

function loadCondensedStrategySummary() {
  try {
    if (!fs.existsSync(STRATEGY_DOC_PATH)) {
      return DEFAULT_STRATEGY_SUMMARY;
    }
    const raw = fs.readFileSync(STRATEGY_DOC_PATH, 'utf8');
    const burstMatch = raw.match(/## Remaining Semester Hyperfocus Architecture[\s\S]*?(?=\n---|\n## Ecosystem Breakdown)/i);
    if (!burstMatch) {
      return DEFAULT_STRATEGY_SUMMARY;
    }
    const condensed = scrubDashes(burstMatch[0]).slice(0, 1800).trim();
    return condensed || DEFAULT_STRATEGY_SUMMARY;
  } catch {
    return DEFAULT_STRATEGY_SUMMARY;
  }
}

function extractJsonText(ollamaJson) {
  let raw = ollamaJson?.response ? String(ollamaJson.response) : String(ollamaJson?.message?.content || '');
  raw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (raw.startsWith('```json')) {
    raw = raw.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim();
  } else if (raw.startsWith('```')) {
    raw = raw.replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
  }
  if (!raw) {
    const thinkLen = (ollamaJson?.thinking || '').length;
    throw new Error(`Empty response from Ollama (done_reason=${ollamaJson?.done_reason || 'unknown'}, thinking_chars=${thinkLen}).`);
  }
  return raw;
}

async function callLocalOllama(model, prompt, schema, think) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  try {
    // Note: Ollama 0.33.2 emits empty response when think=true is paired with JSON schema format.
    // Default think=false uses schema-enforced CoT via the leading "reasoning" field; --think omits schema format.
    const bodyPayload = {
      model,
      prompt,
      think,
      stream: false,
      options: {
        num_ctx: 8192,
        num_thread: 6,
        num_predict: 2560,
        temperature: 0.2
      }
    };
    if (!think && schema) {
      bodyPayload.format = schema;
    }

    const res = await fetch(OLLAMA_GENERATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Ollama HTTP ${res.status}: ${errBody}`);
    }

    const json = await res.json();
    return extractJsonText(json);
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

function prependProgressEntry(progressPath, entryText) {
  if (!fs.existsSync(progressPath)) {
    const initial = [
      '# Progress Log',
      '',
      'RUBRIC BREAK: v2 starts here, earlier composite scores are v1 and not comparable.',
      '',
      entryText,
      ''
    ].join('\n');
    fs.writeFileSync(progressPath, initial, 'utf8');
    return;
  }

  const raw = fs.readFileSync(progressPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const normalizedEntry = entryText.replace(/\r?\n/g, eol);

  const marker = 'RUBRIC BREAK: v2 starts here, earlier composite scores are v1 and not comparable.';
  const markerIdx = raw.indexOf(marker);

  let updated;
  if (markerIdx >= 0) {
    const insertPos = markerIdx + marker.length;
    const before = raw.slice(0, insertPos);
    const after = raw.slice(insertPos).replace(/^(\r?\n)+/, '');
    updated = `${before}${eol}${eol}${normalizedEntry}${eol}${eol}${after}`;
  } else {
    const headingMatch = raw.match(/^#\s+.*(\r?\n)+/);
    if (headingMatch) {
      const insertPos = headingMatch[0].length;
      const before = raw.slice(0, insertPos).replace(/(\r?\n)+$/, '');
      const after = raw.slice(insertPos).replace(/^(\r?\n)+/, '');
      updated = `${before}${eol}${eol}${marker}${eol}${eol}${normalizedEntry}${eol}${eol}${after}`;
    } else {
      updated = `${marker}${eol}${eol}${normalizedEntry}${eol}${eol}${raw}`;
    }
  }

  fs.writeFileSync(progressPath, updated, 'utf8');
}

function updateContextFile(contextPath, auditData, rubricResult) {
  if (!fs.existsSync(contextPath)) return;

  const raw = fs.readFileSync(contextPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const dims = rubricResult.dimensions;
  const flagTags = (rubricResult.flags || [])
    .filter(f => !f.startsWith('Sustainability partly measured'))
    .map(f => f.split(':')[0].trim())
    .slice(0, 4);

  const auditLine = scrubDashes(
    `- Latest Audit (${auditData.audit_date}, scored ${auditData.scored_day}): D1 ${dims.d1.score}/20 | D2 ${dims.d2.score}/25 | D3 ${dims.d3.score}/20 | D4 ${dims.d4.score}/15 | D5 ${dims.d5.score}/20${flagTags.length ? ` [${flagTags.join(', ')}]` : ''}.`
  );

  let lines = raw.split(/\r?\n/);
  const existingIdx = lines.findIndex(l => l.startsWith('- Latest Audit ('));
  if (existingIdx >= 0) {
    lines[existingIdx] = auditLine;
  } else {
    const stateIdx = lines.findIndex(l => /^##\s+Current State/i.test(l));
    if (stateIdx >= 0) {
      lines.splice(stateIdx + 1, 0, auditLine);
    } else {
      lines.push(auditLine);
    }
  }

  // Enforce strict < 50 line cap
  if (lines.length >= 50) {
    lines = lines.slice(0, 49);
  }

  fs.writeFileSync(contextPath, lines.join(eol), 'utf8');
}

export async function fetchLockedSlot1TaskId(auditDate, rootDir = process.cwd()) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const lockPath = path.join(rootDir, '.user_id_lock');
  if (!url || !key || !fs.existsSync(lockPath)) {
    return null;
  }
  const userId = fs.readFileSync(lockPath, 'utf8').trim();
  if (!userId) return null;

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from('daily_plan')
    .select('task_id, locked, source')
    .eq('user_id', userId)
    .eq('plan_date', auditDate)
    .eq('slot', 1)
    .limit(1);

  if (error) {
    console.warn(`[run_daily_audit] Warning: failed to query daily_plan slot 1: ${error.message}`);
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (row && (row.locked === true || row.source === 'manual') && row.task_id) {
    return row.task_id;
  }
  return null;
}

async function main() {
  const { auditDate, reportOnly, useThink } = parseCliArgs(process.argv.slice(2));
  const model = process.env.OLLAMA_MODEL || 'qwen3:4b';
  const think = useThink;

  const rootDir = process.cwd();
  const tempDataPath = path.join(rootDir, 'scripts', 'temp_audit_data.json');
  const reportPath = path.join(rootDir, 'docs', 'task_audit_report.md');
  const archiveDir = path.join(rootDir, 'docs', 'audit_archive');
  const progressPath = path.join(rootDir, 'docs', 'PROGRESS.md');
  const contextPath = path.join(rootDir, '.agents', 'CONTEXT.md');

  console.log(`[run_daily_audit] Audit Date: ${auditDate} | Model: ${model} | Think: ${think} | Report Only: ${reportOnly}`);

  // 1. Check Ollama availability strictly locally (no cloud fallback)
  const ollamaReady = await checkOllamaReady();
  if (!ollamaReady) {
    console.error(`[run_daily_audit] ERROR: Local Ollama is unreachable at ${OLLAMA_BASE_URL}/. Start Ollama before running the daily audit. Exiting with no cloud fallback.`);
    process.exit(1);
  }

  try {
    // 2. Archive previous report
    const archivedTo = archiveExistingReport(reportPath, archiveDir);
    if (archivedTo) {
      console.log(`[run_daily_audit] Archived previous report to ${archivedTo}`);
    }

    // 3. Query fresh Supabase snapshot
    console.log('[run_daily_audit] Running scripts/audit_query.js...');
    execFileSync('node', ['scripts/audit_query.js', auditDate], { stdio: 'inherit' });

    if (!fs.existsSync(tempDataPath)) {
      throw new Error('scripts/audit_query.js completed without producing scripts/temp_audit_data.json');
    }
    const auditData = JSON.parse(fs.readFileSync(tempDataPath, 'utf8'));

    const lockedSlot1TaskId = await fetchLockedSlot1TaskId(auditDate, rootDir);
    if (lockedSlot1TaskId) {
      auditData.locked_slot1_task_id = lockedSlot1TaskId;
      console.log(`[run_daily_audit] Slot 1 is locked/manual -> locked_slot1_task_id=${lockedSlot1TaskId}`);
    }

    // 4. Read PROGRESS.md and Master's Strategy context
    const progressContent = fs.existsSync(progressPath) ? fs.readFileSync(progressPath, 'utf8') : '';
    const recentRows = parseRecentProgressRows(progressContent, 5);
    const strategySummary = loadCondensedStrategySummary();

    // 5. Compute deterministic Rubric v2 scores & build prompt
    const rubricResult = computeRubricScores(auditData);
    const compactPayload = buildAuditPromptPayload(auditData, rubricResult, strategySummary);
    const prompt = buildAuditPrompt(compactPayload);
    const schema = getAuditJsonSchema();

    // 6. Call local Ollama qwen3:4b (1 repair retry on invalid JSON or schema mismatch)
    let validatedLlm = null;
    let lastError = null;
    let currentPrompt = prompt;

    for (let attempt = 1; attempt <= 2; attempt++) {
      console.log(`[run_daily_audit] Calling local Ollama (${model}, attempt ${attempt}/2)...`);
      const rawResponseText = await callLocalOllama(model, currentPrompt, schema, think);
      try {
        const parsedJson = JSON.parse(rawResponseText);
        validatedLlm = validateAndNormalizeLlmOutput(parsedJson, auditData, rubricResult);
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        console.warn(`[run_daily_audit] Attempt ${attempt} JSON/validation failed: ${err.message}`);
        if (attempt === 1) {
          currentPrompt = `${prompt}\n\nPREVIOUS OUTPUT FAILED VALIDATION (${err.message}). Repair and return ONLY valid JSON matching the schema. Snip of bad output:\n${rawResponseText.slice(0, 1000)}`;
        }
      }
    }

    if (!validatedLlm || lastError) {
      throw new Error(`Local Ollama failed to return valid audit JSON after 2 attempts: ${lastError?.message || 'Unknown error'}`);
    }

    // 7. Render and write docs/task_audit_report.md
    const reportMarkdown = renderAuditReport(auditData, rubricResult, validatedLlm, recentRows);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, reportMarkdown, 'utf8');
    const reportLineCount = reportMarkdown.trimEnd().split('\n').length;
    console.log(`[run_daily_audit] Wrote ${reportPath} (${reportLineCount} lines).`);

    // 8. Deploy 3 primaries to Polaris DB unless --report-only
    const deployed = !reportOnly;
    if (deployed) {
      console.log('[run_daily_audit] Deploying 3 primaries via scripts/deploy_daily_objectives.js...');
      execFileSync('node', ['scripts/deploy_daily_objectives.js', auditDate], { stdio: 'inherit' });
    } else {
      console.log('[run_daily_audit] --report-only active: skipped deploy_daily_objectives.js.');
    }

    // 9. Prepend entry to docs/PROGRESS.md and conditionally update .agents/CONTEXT.md
    const progressEntry = buildProgressEntry(auditData, rubricResult, reportLineCount, deployed);
    prependProgressEntry(progressPath, progressEntry);
    console.log('[run_daily_audit] Updated docs/PROGRESS.md.');

    if (shouldUpdateContext(rubricResult, recentRows)) {
      updateContextFile(contextPath, auditData, rubricResult);
      console.log('[run_daily_audit] Updated .agents/CONTEXT.md (significant shift or flag detected).');
    }

    console.log('[run_daily_audit] Daily audit pipeline complete.');
  } finally {
    // 10. Always clean up scripts/temp_audit_data.json
    if (fs.existsSync(tempDataPath)) {
      fs.unlinkSync(tempDataPath);
      console.log('[run_daily_audit] Cleaned up scripts/temp_audit_data.json.');
    }
  }
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMainModule) {
  main().catch(err => {
    console.error('[run_daily_audit] Fatal:', err.message || err);
    process.exit(1);
  });
}
