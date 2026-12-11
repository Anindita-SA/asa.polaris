import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
  ALL_DOWNLOADABLE_TABLES,
  SCHEMA_TABLES,
  assertNoDashesDeep,
  hasEmOrEnDash,
  resolveEffectiveUserId,
  resolveLockedUserId,
  tableHasColumn,
  validateTableFields,
  validateTableName
} from './lib/db_schema.js';
import {
  DEFAULT_DOWNLOAD_TABLES,
  downloadTables,
  formatDownloadSummary,
  parseDownloadArgs
} from './db_download.js';
import {
  DEFAULT_MAX_PRIMARIES_PER_DAY,
  assertDailyPrimaryDensity,
  computeDailyDensity,
  executeDbUpsert,
  isPrimaryTask,
  parseUpsertArgs,
  planDbUpsert
} from './db_upsert.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function createInMemorySupabaseMock(initialDb = {}, uid = 'test-locked-uid') {
  const db = {};
  for (const [table, rows] of Object.entries(initialDb)) {
    db[table] = rows === null ? null : rows.map(r => ({ ...r }));
  }

  let seq = 1;
  const operations = [];

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.filters = [];
      this.op = 'select';
      this.insertRows = null;
      this.updatePatch = null;
      this.expectSingle = false;
    }

    select() {
      return this;
    }

    insert(rows) {
      this.op = 'insert';
      this.insertRows = Array.isArray(rows) ? rows : [rows];
      return this;
    }

    update(patch) {
      this.op = 'update';
      this.updatePatch = { ...patch };
      return this;
    }

    delete() {
      throw new Error('SECURITY EXCEPTION: .delete() is blocked in mock');
    }

    eq(col, val) {
      this.filters.push({ type: 'eq', col, val });
      return this;
    }

    in(col, vals) {
      this.filters.push({ type: 'in', col, val: vals });
      return this;
    }

    single() {
      this.expectSingle = true;
      return this;
    }

    _matches(row) {
      return this.filters.every(f => {
        if (f.type === 'eq') return row[f.col] === f.val;
        if (f.type === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      });
    }

    then(resolve, reject) {
      try {
        if (db[this.table] === null) {
          resolve({
            data: null,
            error: { code: 'PGRST205', message: `Could not find table '${this.table}' in schema cache` }
          });
          return;
        }
        const tableRows = db[this.table] || (db[this.table] = []);

        if (this.op === 'select') {
          operations.push({ table: this.table, op: 'select', filters: [...this.filters] });
          const matched = tableRows.filter(r => this._matches(r)).map(r => ({ ...r }));
          resolve({ data: this.expectSingle ? (matched[0] || null) : matched, error: null });
          return;
        }

        if (this.op === 'insert') {
          const inserted = this.insertRows.map(raw => {
            const copy = { ...raw };
            if (!copy.id) {
              copy.id = `${this.table}-${seq++}`;
            }
            tableRows.push(copy);
            return { ...copy };
          });
          operations.push({ table: this.table, op: 'insert', count: inserted.length, rows: inserted });
          resolve({ data: this.expectSingle ? inserted[0] : inserted, error: null });
          return;
        }

        if (this.op === 'update') {
          let updatedCount = 0;
          const updatedRows = [];
          for (const row of tableRows) {
            if (this._matches(row)) {
              Object.assign(row, this.updatePatch);
              updatedCount += 1;
              updatedRows.push({ ...row });
            }
          }
          operations.push({
            table: this.table,
            op: 'update',
            count: updatedCount,
            filters: [...this.filters],
            patch: { ...this.updatePatch }
          });
          resolve({ data: this.expectSingle ? (updatedRows[0] || null) : updatedRows, error: null });
          return;
        }

        resolve({ data: null, error: new Error(`Unsupported op: ${this.op}`) });
      } catch (err) {
        if (reject) reject(err);
        else resolve({ data: null, error: err });
      }
    }
  }

  return {
    _uid: uid,
    db,
    operations,
    from(table) {
      return new QueryBuilder(table);
    }
  };
}

function parseSchemaDocTables(markdownText) {
  const tables = {};
  const headerRegex = /^##\s+Table\s+`([a-z0-9_]+)`/gm;
  const matches = [...markdownText.matchAll(headerRegex)];

  for (let i = 0; i < matches.length; i++) {
    const tableName = matches[i][1];
    const startIdx = matches[i].index;
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : markdownText.length;
    const block = markdownText.slice(startIdx, endIdx);

    const cols = [];
    const tableMarker = '| Name | Type | Constraints |';
    const markerIdx = block.indexOf(tableMarker);
    if (markerIdx !== -1) {
      const afterMarker = block.slice(markerIdx).split('\n').slice(2);
      for (const line of afterMarker) {
        if (!line.startsWith('|')) break;
        const m = line.match(/^\|\s*`([^`]+)`\s*\|/);
        if (m) cols.push(m[1]);
      }
    }
    tables[tableName] = cols;
  }

  return tables;
}

describe('db_schema registry and fail-closed locks', () => {
  it('stays synchronized with every table and SQL column in docs/DATABASE_SCHEMA.md', () => {
    const schemaMd = fs.readFileSync(path.join(PROJECT_ROOT, 'docs/DATABASE_SCHEMA.md'), 'utf8');
    const docTables = parseSchemaDocTables(schemaMd);

    expect(Object.keys(docTables).length).toBeGreaterThanOrEqual(55);
    for (const [tableName, docCols] of Object.entries(docTables)) {
      expect(SCHEMA_TABLES).toHaveProperty(tableName);
      for (const col of docCols) {
        expect(SCHEMA_TABLES[tableName]).toContain(col);
      }
      expect(ALL_DOWNLOADABLE_TABLES).toContain(tableName);
    }
  });

  it('fails closed when .user_id_lock is missing or empty and succeeds when populated', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-lock-test-'));
    try {
      expect(() => resolveLockedUserId(tmpDir)).toThrow(/Missing \.user_id_lock/i);

      fs.writeFileSync(path.join(tmpDir, '.user_id_lock'), '   \n', 'utf8');
      expect(() => resolveLockedUserId(tmpDir)).toThrow(/Empty \.user_id_lock/i);

      fs.writeFileSync(path.join(tmpDir, '.user_id_lock'), 'uid-from-lock\n', 'utf8');
      expect(() => resolveLockedUserId(tmpDir)).toThrow(/Invalid \.user_id_lock UUID format/i);

      const validLockUid = '00000000-0000-4000-8000-000000000099';
      fs.writeFileSync(path.join(tmpDir, '.user_id_lock'), `${validLockUid}\n`, 'utf8');
      expect(resolveLockedUserId(tmpDir)).toBe(validLockUid);
      expect(resolveEffectiveUserId(null, tmpDir)).toBe(validLockUid);
      expect(resolveEffectiveUserId({ _uid: 'uid-from-client' }, tmpDir)).toBe('uid-from-client');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates table names, columns, and zero em/en dashes', () => {
    expect(validateTableName('tasks')).toBe('tasks');
    expect(() => validateTableName('non_existent_table')).toThrow(/SCHEMA EXCEPTION/);
    expect(tableHasColumn('tasks', 'parent_task_id')).toBe(true);
    expect(tableHasColumn('tasks', 'sort_order')).toBe(false);
    expect(() => validateTableFields('tasks', { title: 'Valid', sort_order: 1 })).toThrow(/SCHEMA EXCEPTION/);
    expect(hasEmOrEnDash('clean - text')).toBe(false);
    expect(hasEmOrEnDash('em\u2014dash')).toBe(true);
    expect(() => assertNoDashesDeep({ nested: [{ text: 'bad\u2013dash' }] })).toThrow(/Em\/en dash detected/);
  });
});

describe('db_download CLI downloader', () => {
  it('parses CLI arguments and defaults cleanly', () => {
    expect(parseDownloadArgs([])).toEqual({
      tables: DEFAULT_DOWNLOAD_TABLES,
      all: false,
      status: [],
      outPath: null,
      compact: false,
      help: false
    });

    expect(parseDownloadArgs(['--tables', 'tasks,milestones,goals', '--status=active,scheduled', '--compact', '--out', 'snap.json'])).toEqual({
      tables: ['tasks', 'milestones', 'goals'],
      all: false,
      status: ['active', 'scheduled'],
      outPath: 'snap.json',
      compact: true,
      help: false
    });

    expect(parseDownloadArgs(['--all'])).toMatchObject({ all: true });
  });

  it('scopes queries strictly to locked _uid, ignores options.userId, and filters status safely', async () => {
    const mock = createInMemorySupabaseMock({
      tasks: [
        { id: 't1', user_id: 'locked-user', title: 'Owned Active', status: 'active' },
        { id: 't2', user_id: 'locked-user', title: 'Owned Done', status: 'done' },
        { id: 't3', user_id: 'other-user', title: 'Other User Active', status: 'active' }
      ],
      milestones: [
        { id: 'm1', user_id: 'locked-user', title: 'M1', status: 'upcoming' }
      ],
      profiles: [
        { id: 'locked-user', clarity_anchor: 'Anchor A' },
        { id: 'other-user', clarity_anchor: 'Anchor B' }
      ]
    }, 'locked-user');

    const res = await downloadTables(mock, {
      tables: ['tasks', 'milestones', 'profiles'],
      status: ['active', 'upcoming'],
      userId: 'attacker-uid'
    });

    expect(res.counts.tasks).toBe(1);
    expect(res.tables.tasks[0].title).toBe('Owned Active');
    expect(res.counts.milestones).toBe(1);
    expect(res.counts.profiles).toBe(1);
    expect(res.tables.profiles[0].id).toBe('locked-user');
    expect(res.warnings.some(w => w.includes("Table 'profiles' has no 'status' column"))).toBe(true);

    const taskQuery = mock.operations.find(op => op.table === 'tasks');
    expect(taskQuery.filters).toContainEqual({ type: 'eq', col: 'user_id', val: 'locked-user' });
    expect(taskQuery.filters).toContainEqual({ type: 'in', col: 'status', val: ['active', 'upcoming'] });

    const profileQuery = mock.operations.find(op => op.table === 'profiles');
    expect(profileQuery.filters).toContainEqual({ type: 'eq', col: 'id', val: 'locked-user' });
  });

  it('rejects unknown tables, tolerates unmigrated tables only in --all mode, and writes --out JSON', async () => {
    const mock = createInMemorySupabaseMock({
      tasks: [{ id: 't1', user_id: 'locked-user', title: 'Task A', status: 'active' }],
      scout_category_tracker: null
    }, 'locked-user');

    await expect(downloadTables(mock, { tables: ['fake_table'] })).rejects.toThrow(/SCHEMA EXCEPTION/);

    const allRes = await downloadTables(mock, { all: true });
    expect(allRes.counts.tasks).toBe(1);
    expect(allRes.counts.scout_category_tracker).toBe(0);
    expect(allRes.warnings.some(w => w.includes('scout_category_tracker'))).toBe(true);

    const tmpOut = path.join(os.tmpdir(), `polaris-dl-${Date.now()}.json`);
    try {
      await downloadTables(mock, { tables: ['tasks'], status: 'active', outPath: tmpOut, compact: true });
      const raw = fs.readFileSync(tmpOut, 'utf8');
      expect(raw.trim().includes('\n')).toBe(false);
      const parsed = JSON.parse(raw);
      expect(parsed.counts.tasks).toBe(1);
      const summary = formatDownloadSummary(parsed, { compact: false });
      expect(summary).toContain('tasks: 1 (active: 1)');
      expect(hasEmOrEnDash(summary)).toBe(false);
    } finally {
      fs.rmSync(tmpOut, { force: true });
    }
  });
});

describe('db_upsert CLI upserter, density guard, and idempotency', () => {
  it('parses CLI args and enforces schema, user_id lock, and zero em/en dash invariants', () => {
    expect(parseUpsertArgs(['--file=p.json', '--dry-run', '--today', '2026-12-07'])).toEqual({
      filePath: 'p.json',
      useStdin: false,
      dryRun: true,
      today: '2026-12-07',
      skipDensityCheck: false,
      help: false
    });

    expect(() => planDbUpsert({
      payload: { user_id: 'spoofed-uid', milestones: [] },
      userId: 'locked-uid'
    })).toThrow(/SECURITY EXCEPTION/);

    expect(() => planDbUpsert({
      payload: { tasks: { upsert: [{ title: 'T1', user_id: 'other-uid' }] } },
      userId: 'locked-uid'
    })).toThrow(/SECURITY EXCEPTION/);

    expect(() => planDbUpsert({
      payload: { unknown_table: [] },
      userId: 'locked-uid'
    })).toThrow(/SCHEMA EXCEPTION/);

    expect(() => planDbUpsert({
      payload: { tasks: { upsert: [{ title: 'T1', sort_order: 1 }] } },
      userId: 'locked-uid'
    })).toThrow(/SCHEMA EXCEPTION/);

    expect(() => planDbUpsert({
      payload: { tasks: { upsert: [{ title: 'Bad \u2014 Dash' }] } },
      userId: 'locked-uid'
    })).toThrow(/Em\/en dash detected/);
  });

  it('merges existing DB tasks and aborts when any day >= today exceeds 3 primary tasks', () => {
    const existingTasks = [
      { id: 'e1', title: 'Existing 1', status: 'scheduled', deadline: '2026-12-10', mental_load: 'medium', estimated_minutes: 30 },
      { id: 'e2', title: 'Existing 2', status: 'scheduled', deadline: '2026-12-10', mental_load: 'high', estimated_minutes: 60 },
      { id: 'e3', title: 'Existing 3', status: 'scheduled', deadline: '2026-12-10', mental_load: 'medium', estimated_minutes: 45 },
      { id: 'old1', title: 'Past Rollover 1', status: 'scheduled', deadline: '2026-12-01', mental_load: 'high', estimated_minutes: 60 },
      { id: 'old2', title: 'Past Rollover 2', status: 'scheduled', deadline: '2026-12-01', mental_load: 'high', estimated_minutes: 60 },
      { id: 'old3', title: 'Past Rollover 3', status: 'scheduled', deadline: '2026-12-01', mental_load: 'high', estimated_minutes: 60 },
      { id: 'old4', title: 'Past Rollover 4', status: 'scheduled', deadline: '2026-12-01', mental_load: 'high', estimated_minutes: 60 }
    ];

    // Quick task (< 10m + low load) does not count as primary and succeeds alongside 3 existing primaries
    const quickWinAllowed = planDbUpsert({
      payload: {
        tasks: {
          upsert: [
            { title: 'Quick Ping', status: 'scheduled', deadline: '2026-12-10', mental_load: 'low', estimated_minutes: 5 }
          ]
        }
      },
      existingData: { tasks: existingTasks },
      userId: 'locked-uid',
      today: '2026-12-07'
    });
    expect(quickWinAllowed.dailyDensity['2026-12-10'].primaryCount).toBe(3);
    expect(quickWinAllowed.dailyDensity['2026-12-10'].totalCount).toBe(4);
    expect(isPrimaryTask({ mental_load: 'low', estimated_minutes: 5 })).toBe(false);
    expect(isPrimaryTask({ mental_load: 'low', estimated_minutes: 25 })).toBe(true);
    expect(isPrimaryTask({})).toBe(true);

    // Adding a 4th primary task on 2026-12-10 must abort unless skipDensityCheck: true
    const overloadPayload = {
      tasks: {
        upsert: [
          { title: '4th Primary Overload', status: 'scheduled', deadline: '2026-12-10', mental_load: 'medium', estimated_minutes: 30 }
        ]
      }
    };

    expect(() => planDbUpsert({
      payload: overloadPayload,
      existingData: { tasks: existingTasks },
      userId: 'locked-uid',
      today: '2026-12-07'
    })).toThrow(/Daily primary density cap violated/);

    const bypassed = planDbUpsert({
      payload: overloadPayload,
      existingData: { tasks: existingTasks },
      userId: 'locked-uid',
      today: '2026-12-07',
      skipDensityCheck: true
    });
    expect(bypassed.dailyDensity['2026-12-10'].primaryCount).toBe(DEFAULT_MAX_PRIMARIES_PER_DAY + 1);

    const directDensity = computeDailyDensity([
      { title: 'A', status: 'done', deadline: '2026-12-10', mental_load: 'high', estimated_minutes: 60 },
      { title: 'B', status: 'parked', deadline: '2026-12-10', mental_load: 'high', estimated_minutes: 60 }
    ]);
    expect(Object.keys(directDensity)).toHaveLength(0);
    expect(() => assertDailyPrimaryDensity([], { minDate: '2026-12-07' })).not.toThrow();
  });

  it('supports dry-run safety and full idempotent execution across milestones, tasks, curricula, and goals', async () => {
    const initialDb = {
      milestones: [
        { id: 'm-stale', user_id: 'locked-uid', title: 'Old Dropped Track', deadline: '2026-12-20', status: 'upcoming', xp_reward: 100 },
        { id: 'm-done-match', user_id: 'locked-uid', title: 'Completed Exam Sprint', deadline: '2026-12-02', status: 'upcoming', xp_reward: 100 }
      ],
      tasks: [
        { id: 't-arch', user_id: 'locked-uid', title: 'Legacy Placeholder Task', status: 'scheduled', deadline: '2026-12-08', mental_load: 'medium', estimated_minutes: 30 },
        { id: 't-done', user_id: 'locked-uid', title: 'Already Finished Exam', status: 'scheduled', deadline: '2026-12-02', mental_load: 'medium', estimated_minutes: 30 },
        { id: 't-parked', user_id: 'locked-uid', title: 'Parked Ongoing Project', status: 'parked', deadline: null, quadrant: null, mental_load: 'medium', estimated_minutes: 45 }
      ],
      curriculum_categories: [],
      curricula: [],
      curriculum_topics: [],
      curriculum_resources: [],
      goals: []
    };

    const payload = {
      meta: { staggerStart: '2026-12-08', maxPrimariesPerDay: 3 },
      milestones: {
        cancelTitlePatterns: ['Old Dropped Track'],
        completeTitlePatterns: ['Completed Exam Sprint'],
        upsert: [
          { title: 'Paper Submission Milestone', deadline: '2027-01-15', status: 'in_progress', note: 'Target conference', xp_reward: 150 }
        ]
      },
      tasks: {
        archiveTitlePatterns: ['Legacy Placeholder'],
        completeTitlePatterns: ['Already Finished Exam'],
        unparkUnmatched: true,
        parents: [
          {
            key: 'paper_parent',
            title: 'Research Paper Parent Container',
            category: 'academic',
            quadrant: 'important_not_urgent',
            status: 'scheduled',
            deadline: '2027-01-15',
            mental_load: 'high',
            estimated_minutes: 120,
            milestoneTitle: 'Paper Submission Milestone'
          }
        ],
        children: [
          {
            parentKey: 'paper_parent',
            title: 'Draft Experiment Section',
            category: 'academic',
            quadrant: 'important_not_urgent',
            status: 'scheduled',
            mental_load: 'medium',
            estimated_minutes: 45,
            preferredStart: '2026-12-08',
            maxDeadline: '2026-12-18',
            milestoneTitle: 'Paper Submission Milestone'
          }
        ]
      },
      curriculum_categories: [
        { title: 'Academic', accent_color: '#8B5CF6', position: 1 }
      ],
      curricula: [
        {
          categoryTitle: 'Academic',
          title: 'Applied Power Electronics',
          description: 'Core research foundations',
          estimated_hours: 20,
          position: 1,
          topics: [
            { title: 'LISN Modeling', position: 1, status: 'not_started', estimated_hours: 4, is_recommended_next: true }
          ],
          resources: [
            { title: 'CISPR Standard Guide', resource_type: 'doc', url: 'https://example.org/cispr' }
          ]
        }
      ],
      goals: [
        { title: 'Publish Paper', target: 1, current: 0, unit: 'papers', xp_reward: 200, completed: false, scope: 'semester' }
      ]
    };

    const mock = createInMemorySupabaseMock(initialDb, 'locked-uid');

    // 1. Dry-run performs zero DB writes
    const dryRes = await executeDbUpsert(payload, mock, { dryRun: true, today: '2026-12-07' });
    expect(dryRes.isDryRun).toBe(true);
    expect(mock.operations.filter(op => op.op !== 'select')).toHaveLength(0);

    // 2. Live execution applies all creates/updates cleanly
    const liveRes = await executeDbUpsert(payload, mock, { dryRun: false, today: '2026-12-07' });
    expect(liveRes.isDryRun).toBe(false);

    expect(mock.db.milestones.find(m => m.id === 'm-stale').status).toBe('cancelled');
    expect(mock.db.milestones.find(m => m.id === 'm-done-match').status).toBe('done');
    const paperMilestone = mock.db.milestones.find(m => m.title === 'Paper Submission Milestone');
    expect(paperMilestone).toBeTruthy();

    expect(mock.db.tasks.find(t => t.id === 't-arch').status).toBe('archived');
    expect(mock.db.tasks.find(t => t.id === 't-done').status).toBe('done');
    expect(mock.db.tasks.find(t => t.id === 't-parked')).toMatchObject({
      status: 'inbox',
      quadrant: null,
      deadline: null
    });

    const parentTask = mock.db.tasks.find(t => t.title === 'Research Paper Parent Container');
    const childTask = mock.db.tasks.find(t => t.title === 'Draft Experiment Section');
    expect(parentTask.milestone_id).toBe(paperMilestone.id);
    expect(childTask.parent_task_id).toBe(parentTask.id);
    expect(childTask.milestone_id).toBe(paperMilestone.id);
    expect(childTask.deadline).toBe('2026-12-08');

    expect(mock.db.curriculum_categories).toHaveLength(1);
    expect(mock.db.curricula).toHaveLength(1);
    expect(mock.db.curriculum_topics[0].curriculum_id).toBe(mock.db.curricula[0].id);
    expect(mock.db.curriculum_resources[0].curriculum_id).toBe(mock.db.curricula[0].id);
    expect(mock.db.goals).toHaveLength(1);

    // 3. Re-running live execution is strictly idempotent (0 writes)
    mock.operations.length = 0;
    const secondRun = await executeDbUpsert(payload, mock, { dryRun: false, today: '2026-12-07' });
    expect(secondRun.plan.milestoneOps.toInsert).toHaveLength(0);
    expect(secondRun.plan.milestoneOps.toUpdate).toHaveLength(0);
    expect(secondRun.plan.taskOps.parentsToInsert).toHaveLength(0);
    expect(secondRun.plan.taskOps.parentsToUpdate).toHaveLength(0);
    expect(secondRun.plan.taskOps.childrenToInsert).toHaveLength(0);
    expect(secondRun.plan.taskOps.childrenToUpdate).toHaveLength(0);
    expect(secondRun.plan.curriculumOps.toInsert).toHaveLength(0);
    expect(secondRun.plan.topicOps.toInsert).toHaveLength(0);
    expect(secondRun.plan.resourceOps.toInsert).toHaveLength(0);
    expect(secondRun.plan.goalOps.toInsert).toHaveLength(0);
    expect(mock.operations.filter(op => op.op !== 'select')).toHaveLength(0);
  });
});

describe('post_endsem_2026 declarative JSON payload validation', () => {
  const candidates = [
    path.join(PROJECT_ROOT, 'scripts/db_post_endsem_2026_payload.json'),
    path.resolve(PROJECT_ROOT, '../private_backups/post_endsem_2026_payload.json')
  ];
  const payloadPath = candidates.find(p => fs.existsSync(p));

  it('validates milestone count, container matrix protection, 58 staggered tasks, RL curriculum, zero dashes, and idempotency', async () => {
    expect(payloadPath).toBeTruthy();
    const raw = fs.readFileSync(payloadPath, 'utf8');
    expect(hasEmOrEnDash(raw)).toBe(false);

    const payload = JSON.parse(raw);
    const plan = planDbUpsert({
      payload,
      existingData: {},
      userId: 'locked-uid',
      today: '2026-12-03'
    });

    expect(plan.milestoneOps.toInsert).toHaveLength(23);
    expect(plan.taskOps.parentsToInsert).toHaveLength(9);
    expect(plan.taskOps.childrenToInsert).toHaveLength(58);
    expect(plan.categoryOps.toInsert).toHaveLength(1);
    expect(plan.curriculumOps.toInsert).toHaveLength(1);
    expect(plan.topicOps.toInsert).toHaveLength(10);
    expect(plan.resourceOps.toInsert).toHaveLength(5);

    expect(plan.dailyDensity['2026-12-04'].primaryCount).toBeLessThanOrEqual(2);
    for (const info of Object.values(plan.dailyDensity)) {
      expect(info.primaryCount).toBeLessThanOrEqual(3);
    }

    const parentInserts = plan.taskOps.parentsToInsert;
    for (const p of parentInserts) {
      expect(p.payload.parent_task_id).toBeNull();
      if (p.milestoneTitle) {
        expect(p.payload.milestone_id).toBeTruthy();
      }
    }

    const parentInsertTitles = parentInserts.map(p => p.payload);

    const secondaryParents = parentInsertTitles.filter(p => p.deadline >= '2027-02-01');
    expect(secondaryParents).toHaveLength(5);

    const mock = createInMemorySupabaseMock({}, 'locked-uid');
    await executeDbUpsert(payload, mock, { dryRun: false, today: '2026-12-03' });
    expect(mock.db.milestones).toHaveLength(23);
    expect(mock.db.tasks).toHaveLength(9 + 58);
    expect(mock.db.curricula).toHaveLength(1);
    expect(mock.db.curriculum_topics).toHaveLength(10);
    expect(mock.db.curriculum_resources).toHaveLength(5);

    mock.operations.length = 0;
    const secondRun = await executeDbUpsert(payload, mock, { dryRun: false, today: '2026-12-03' });
    expect(secondRun.plan.taskOps.parentsToInsert).toHaveLength(0);
    expect(secondRun.plan.taskOps.childrenToInsert).toHaveLength(0);
    expect(mock.operations.filter(op => op.op !== 'select')).toHaveLength(0);
  });
});

describe('Repository hygiene guards', () => {
  it('contains zero em dashes or en dashes across updated scripts and docs', () => {
    const filesToCheck = [
      'scripts/lib/db_schema.js',
      'scripts/db_download.js',
      'scripts/db_upsert.js',
      'scripts/db_tools.test.js',
      'scripts/audit_query.js',
      'scripts/lib/audit_rubric.js',
      'scripts/run_daily_audit.test.js',
      'docs/CHANGELOG.md',
      'docs/PROGRESS.md'
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8');
      expect(hasEmOrEnDash(content)).toBe(false);
    }
  });
});
