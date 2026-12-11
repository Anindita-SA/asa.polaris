#!/usr/bin/env node
/**
 * Generic Read-Only Polaris Supabase Downloader
 *
 * Usage:
 *   node scripts/db_download.js --tables tasks,milestones
 *   node scripts/db_download.js --tables tasks --status active,scheduled --compact
 *   node scripts/db_download.js --all --out ../private_backups/snapshot.json
 */

import './lib/env_loader.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createSafeClient } from './lib/safe_supabase.js';
import {
  ALL_DOWNLOADABLE_TABLES,
  resolveEffectiveUserId,
  resolveLockedUserId,
  tableHasColumn,
  validateTableName
} from './lib/db_schema.js';

export const DEFAULT_DOWNLOAD_TABLES = ['tasks', 'milestones'];

export function parseDownloadArgs(argv = []) {
  let tables = [];
  let all = false;
  let status = [];
  let outPath = null;
  let compact = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      all = true;
    } else if (arg === '--compact') {
      compact = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--tables' && i + 1 < argv.length) {
      tables.push(...argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    } else if (arg.startsWith('--tables=')) {
      tables.push(...arg.slice('--tables='.length).split(',').map(s => s.trim()).filter(Boolean));
    } else if (arg === '--status' && i + 1 < argv.length) {
      status.push(...argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    } else if (arg.startsWith('--status=')) {
      status.push(...arg.slice('--status='.length).split(',').map(s => s.trim()).filter(Boolean));
    } else if (arg === '--out' && i + 1 < argv.length) {
      outPath = argv[++i];
    } else if (arg.startsWith('--out=')) {
      outPath = arg.slice('--out='.length);
    }
  }

  return {
    tables: tables.length > 0 ? Array.from(new Set(tables)) : [...DEFAULT_DOWNLOAD_TABLES],
    all,
    status: Array.from(new Set(status)),
    outPath,
    compact,
    help
  };
}

function normalizeStatusList(status) {
  if (!status) return [];
  if (Array.isArray(status)) {
    return Array.from(new Set(status.map(s => String(s).trim()).filter(Boolean)));
  }
  return Array.from(new Set(String(status).split(',').map(s => s.trim()).filter(Boolean)));
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === 'PGRST205' || code === '42P01' || msg.includes('schema cache') || msg.includes('does not exist');
}

export async function downloadTables(supabaseClient = null, options = {}) {
  const {
    tables = DEFAULT_DOWNLOAD_TABLES,
    all = false,
    status = [],
    outPath = null,
    compact = false
  } = options;

  // Fail closed when no locked user_id exists before touching Supabase
  if (!supabaseClient) {
    resolveLockedUserId();
  }

  const supabase = supabaseClient || (await createSafeClient('db_download.js', true, false));
  const uid = resolveEffectiveUserId(supabase);

  const targetTables = all
    ? [...ALL_DOWNLOADABLE_TABLES]
    : (Array.isArray(tables) && tables.length > 0 ? Array.from(new Set(tables)) : [...DEFAULT_DOWNLOAD_TABLES]);

  for (const t of targetTables) {
    validateTableName(t);
  }

  const statusList = normalizeStatusList(status);
  const dataByTable = {};
  const counts = {};
  const warnings = [];

  for (const table of targetTables) {
    let query = supabase.from(table).select('*');

    if (tableHasColumn(table, 'user_id')) {
      query = query.eq('user_id', uid);
    } else if (tableHasColumn(table, 'id')) {
      query = query.eq('id', uid);
    }

    if (statusList.length > 0) {
      if (tableHasColumn(table, 'status')) {
        if (statusList.length === 1) {
          query = query.eq('status', statusList[0]);
        } else {
          query = query.in('status', statusList);
        }
      } else {
        warnings.push(`Table '${table}' has no 'status' column; --status filter skipped.`);
      }
    }

    const { data, error } = await query;
    if (error) {
      if (all && isMissingTableError(error)) {
        warnings.push(`Skipped missing/unmigrated table '${table}': ${error.message}`);
        dataByTable[table] = [];
        counts[table] = 0;
        continue;
      }
      throw new Error(`Failed querying '${table}': ${error.message || error}`);
    }

    const rows = Array.isArray(data) ? data : [];
    dataByTable[table] = rows;
    counts[table] = rows.length;
  }

  const result = {
    exportedAt: new Date().toISOString(),
    tables: dataByTable,
    counts,
    warnings
  };

  if (outPath) {
    const resolvedOut = path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    const serialized = compact ? JSON.stringify(result) : JSON.stringify(result, null, 2);
    fs.writeFileSync(resolvedOut, serialized + '\n', 'utf8');
  }

  return result;
}

export function formatDownloadSummary(result, { compact = false } = {}) {
  const lines = [];
  const tableNames = Object.keys(result.counts || {});
  const totalRows = tableNames.reduce((sum, t) => sum + (result.counts[t] || 0), 0);

  lines.push(`[db_download] Tables: ${tableNames.length} | Total rows: ${totalRows}`);

  for (const table of tableNames) {
    const rows = result.tables?.[table] || [];
    const count = result.counts[table] || 0;

    if (compact) {
      if (count > 0 || tableNames.length <= 5) {
        lines.push(`  ${table}: ${count}`);
      }
      continue;
    }

    let detail = '';
    if (rows.length > 0 && Object.prototype.hasOwnProperty.call(rows[0], 'status')) {
      const byStatus = {};
      for (const r of rows) {
        const key = r.status || 'null';
        byStatus[key] = (byStatus[key] || 0) + 1;
      }
      detail = ` (${Object.entries(byStatus).map(([k, v]) => `${k}: ${v}`).join(', ')})`;
    }
    lines.push(`  - ${table}: ${count}${detail}`);
  }

  if (result.warnings?.length > 0) {
    lines.push(`[db_download] Warnings (${result.warnings.length}):`);
    for (const w of result.warnings) {
      lines.push(`  - ${w}`);
    }
  }

  return lines.join('\n');
}

const isDirectExecution = process.argv[1] && (
  process.argv[1] === fileURLToPath(import.meta.url) ||
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
);

if (isDirectExecution) {
  const args = parseDownloadArgs(process.argv.slice(2));
  if (args.help) {
    console.log([
      'Usage: node scripts/db_download.js [options]',
      '  --tables <t1,t2>   Comma-separated table names (default: tasks,milestones)',
      '  --all              Download all tables in docs/DATABASE_SCHEMA.md',
      '  --status <s1,s2>   Filter tables with a status column',
      '  --out <path>       Write JSON snapshot to path',
      '  --compact          Compact output / unformatted JSON'
    ].join('\n'));
    process.exit(0);
  }

  downloadTables(null, args)
    .then(result => {
      console.log(formatDownloadSummary(result, { compact: args.compact }));
      if (args.outPath) {
        console.log(`[db_download] Export written to ${path.resolve(process.cwd(), args.outPath)}`);
      }
    })
    .catch(err => {
      console.error('[db_download] Failed:', err.message || err);
      process.exit(1);
    });
}
