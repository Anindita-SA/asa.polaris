import './lib/env_loader.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createSafeClient } from './lib/safe_supabase.js';
import { generateWithFallbackNode } from './lib/llm_utils.js';
import { isOpenTask } from '../src/lib/taskState.js';

/**
 * Deterministic heuristic Eisenhower quadrant classifier when LLM is unavailable.
 */
export function classifyTaskHeuristically(task, activeGoals = []) {
  const currentDate = new Date();
  if (task.deadline) {
    const d = new Date(task.deadline);
    const diffDays = Math.ceil((d - currentDate) / (1000 * 60 * 60 * 24));
    if (diffDays <= 3) {
      return 'urgent_important';
    }
  }

  const titleLower = (task.title || '').toLowerCase();
  const notesLower = (task.notes || '').toLowerCase();
  const contextLower = (task.context || '').toLowerCase();
  const fullText = `${titleLower} ${notesLower} ${contextLower}`;

  const isGoalAligned = (activeGoals || []).some(g => {
    const gTitle = (g.title || '').toLowerCase();
    return gTitle.split(/\s+/).some(w => w.length > 3 && fullText.includes(w));
  });

  if (isGoalAligned || /(research|paper|msc|thesis|scholarship|kicad|code|build|design|write|substack|study|exam|project|portfolio|internship)/i.test(fullText)) {
    return 'important_not_urgent';
  }

  if ((task.estimated_minutes && task.estimated_minutes <= 15) || /(quick|email|inbox|reply|call|submit|pay|ping|update|sync|errand|bill|form|clean)/i.test(fullText)) {
    return 'urgent_not_important';
  }

  return 'neither';
}

/**
 * Deduplicates active tasks (status !== 'done') sharing the same normalized title or source_template_id.
 * Keeps the primary task (most recently updated/created) and returns extraneous duplicate IDs to be resolved.
 *
 * @param {Array} allActiveTasks - List of active tasks from DB
 * @returns {{ keptTasks: Array, duplicateTaskIds: Array }}
 */
/**
 * Escapes markdown special characters in strings (SEC-14).
 * Prevents Markdown injection and layout disruption in generated triage reports.
 *
 * @param {string} text - Raw unescaped text
 * @returns {string} - Text with markdown characters escaped
 */
export function escapeMarkdown(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/#/g, '\\#')
    .replace(/\+/g, '\\+')
    .replace(/-/g, '\\-')
    .replace(/\./g, '\\.')
    .replace(/!/g, '\\!')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Sanitizes AI-proposed task titles (Step 8).
 * Strips URLs, rejects placeholder phrases, removes prefixes, and rejects
 * candidates that duplicate the original title or violate length constraints.
 *
 * @param {string} proposedTitle - Raw candidate title from LLM
 * @param {string} [originalTitle] - Original task title for comparison
 * @returns {string|null} - Sanitized title suggestion, or null if rejected
 */
export function sanitizeProposedTitle(proposedTitle, originalTitle) {
  if (!proposedTitle || typeof proposedTitle !== 'string') return null;

  // 1. Strip URLs
  let sanitized = proposedTitle
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/www\.[^\s]+/gi, '')
    .trim();

  // 2. Reject placeholder text
  const PLACEHOLDER_PATTERNS = [
    /^refined\s*title\s*here$/i,
    /^auto-refine$/i,
    /^auto-refinement:?$/i,
    /^new\s*title$/i,
    /^placeholder$/i,
    /^title\s*here$/i,
    /^untitled$/i,
    /^click\s*here/i,
  ];
  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern.test(sanitized)) return null;
  }

  // 3. Remove auto prefixes
  sanitized = sanitized
    .replace(/^(auto-refinement?:\s*)+/i, '')
    .replace(/^quick\s+admin\s+task:\s*/i, '')
    .trim();

  // 4. Reject if empty or identical to original title
  if (!sanitized || (originalTitle && sanitized.toLowerCase() === originalTitle.trim().toLowerCase())) {
    return null;
  }

  // 5. Length bounds (3 to 255 chars)
  if (sanitized.length < 3 || sanitized.length > 255) {
    return null;
  }

  return sanitized;
}

export function deduplicateActiveTasks(allActiveTasks = []) {
  if (!allActiveTasks || allActiveTasks.length <= 1) {
    return { keptTasks: allActiveTasks ? [...allActiveTasks] : [], duplicateTaskIds: [] };
  }

  const n = allActiveTasks.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  function find(i) {
    if (parent[i] === i) return i;
    parent[i] = find(parent[i]);
    return parent[i];
  }

  function union(i, j) {
    const rootI = find(i);
    const rootJ = find(j);
    if (rootI !== rootJ) {
      parent[rootI] = rootJ;
    }
  }

  const titleToIdx = new Map();
  const templateToIdx = new Map();

  for (let i = 0; i < n; i++) {
    const task = allActiveTasks[i];
    const cleanTitle = (task.title || '').trim().toLowerCase();
    const templateId = task.source_template_id;

    if (cleanTitle) {
      const key = task.parent_task_id ? `sub:${task.parent_task_id}:${cleanTitle}` : `root:${cleanTitle}`;
      if (titleToIdx.has(key)) {
        union(i, titleToIdx.get(key));
      } else {
        titleToIdx.set(key, i);
      }
    }

    if (templateId) {
      if (templateToIdx.has(templateId)) {
        union(i, templateToIdx.get(templateId));
      } else {
        templateToIdx.set(templateId, i);
      }
    }
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!groups.has(root)) {
      groups.set(root, []);
    }
    groups.get(root).push(allActiveTasks[i]);
  }

  const keptTasks = [];
  const duplicateTaskIds = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      keptTasks.push(group[0]);
    } else {
      // Sort group: most recently created first
      const sorted = [...group].sort((a, b) => {
        const tsA = a.created_at;
        const tsB = b.created_at;
        const timeA = tsA ? new Date(tsA).getTime() : 0;
        const timeB = tsB ? new Date(tsB).getTime() : 0;
        if (timeA !== timeB) {
          return timeB - timeA;
        }
        return (b.id || '').localeCompare(a.id || '');
      });

      const keeper = { ...sorted[0] };
      const allDates = new Set();
      let maxCount = keeper.completion_count || 0;

      for (const t of sorted) {
        if (Array.isArray(t.completion_dates)) {
          t.completion_dates.forEach(d => { if (d) allDates.add(d); });
        }
        if (typeof t.completion_count === 'number' && t.completion_count > maxCount) {
          maxCount = t.completion_count;
        }
        if (!keeper.source_template_id && t.source_template_id) {
          keeper.source_template_id = t.source_template_id;
        }
      }

      const mergedDates = Array.from(allDates).sort();
      keeper.completion_dates = mergedDates;
      keeper.completion_count = Math.max(maxCount, mergedDates.length);

      keptTasks.push(keeper);
      for (let i = 1; i < sorted.length; i++) {
        duplicateTaskIds.push(sorted[i].id);
      }
    }
  }

  return { keptTasks, duplicateTaskIds };
}

/**
 * Deduplicates unsorted tasks against active tasks and within the unsorted batch.
 *
 * @param {Array} unsortedTasks - List of unsorted tasks to triage
 * @param {Array} allActiveTasks - List of active/scheduled/inbox tasks from DB
 * @returns {{ uniqueTasks: Array, duplicateTaskIds: Array }}
 */
export function deduplicateTasks(unsortedTasks = [], allActiveTasks = []) {
  const unsortedIdSet = new Set(unsortedTasks.map(u => u.id));
  const existingTitles = new Set();
  
  if (allActiveTasks) {
    for (const t of allActiveTasks) {
      if (unsortedIdSet.has(t.id)) continue;
      const cleanTitle = (t.title || '').trim().toLowerCase();
      if (!cleanTitle) continue;
      const key = t.parent_task_id ? `sub:${t.parent_task_id}:${cleanTitle}` : `root:${cleanTitle}`;
      existingTitles.add(key);
    }
  }

  const seenTitles = new Set(existingTitles);
  const duplicateTaskIds = [];
  const uniqueTasks = [];

  for (const t of unsortedTasks) {
    const cleanTitle = (t.title || '').trim().toLowerCase();
    if (!cleanTitle) {
      uniqueTasks.push(t);
      continue;
    }
    const key = t.parent_task_id ? `sub:${t.parent_task_id}:${cleanTitle}` : `root:${cleanTitle}`;
    if (seenTitles.has(key)) {
      duplicateTaskIds.push(t.id);
    } else {
      seenTitles.add(key);
      uniqueTasks.push(t);
    }
  }

  return { uniqueTasks, duplicateTaskIds };
}

/**
 * Marks duplicate task IDs with status 'done'.
 *
 * @param {Object} supabase - Supabase client
 * @param {string} uid - User ID
 * @param {Array<string>} duplicateIds - IDs of duplicate tasks to resolve
 * @param {boolean} isDryRun - Whether this is a dry run
 * @returns {Promise<{ updatedCount: number }>}
 */
export async function resolveDuplicates(supabase, uid, duplicateIds = [], isDryRun = false) {
  if (!duplicateIds || duplicateIds.length === 0) return { updatedCount: 0 };
  console.log(`Found ${duplicateIds.length} duplicate tasks in inbox. Marking duplicates as done...`);
  if (!isDryRun) {
    const { error } = await supabase.from('tasks').update({ status: 'done' }).in('id', duplicateIds).eq('user_id', uid);
    if (error) throw error;
  }
  return { updatedCount: duplicateIds.length };
}

/**
 * Increments skip_count for triaged tasks.
 *
 * @param {Object} supabase - Supabase client
 * @param {string} uid - User ID
 * @param {Array} tasks - Triaged tasks
 * @param {boolean} isDryRun - Whether this is a dry run
 * @returns {Promise<number>}
 */
export async function incrementSkipCounts(supabase, uid, tasks = [], isDryRun = false) {
  if (!tasks || tasks.length === 0) return 0;
  const skipPromises = tasks.map(async (task) => {
    if (isDryRun) {
      console.log(`[DRY RUN] Would increment skip_count for task ${task.id}`);
      return true;
    }
    const currentSkipCount = task.skip_count || 0;
    const { error } = await supabase
      .from('tasks')
      .update({ skip_count: currentSkipCount + 1 })
      .eq('id', task.id)
      .eq('user_id', uid);
    if (error) {
      console.error(`Failed to increment skip_count for task ${task.id}:`, error);
      return false;
    }
    return true;
  });
  const skipResults = await Promise.all(skipPromises);
  const skipSuccessCount = skipResults.filter(Boolean).length;
  console.log(`Incremented skip_count for ${skipSuccessCount}/${tasks.length} triaged tasks.`);
  return skipSuccessCount;
}

/**
 * Detects active parent tasks whose child tasks have not moved status in 3 days.
 *
 * @param {Array} allTasks - List of all tasks from DB
 * @param {Date|string|number} [referenceDate=new Date()] - Reference timestamp (for testing)
 * @returns {Array} List of stale parent tasks
 */
export function detectStaleParentTasks(allTasks = [], referenceDate = new Date()) {
  if (!allTasks || allTasks.length === 0) return [];

  const refTime = new Date(referenceDate).getTime();
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

  const childrenByParentId = new Map();
  for (const t of allTasks) {
    if (t.parent_task_id) {
      if (!childrenByParentId.has(t.parent_task_id)) {
        childrenByParentId.set(t.parent_task_id, []);
      }
      childrenByParentId.get(t.parent_task_id).push(t);
    }
  }

  const staleParents = [];

  for (const task of allTasks) {
    if (!isOpenTask(task) || task.status === 'parked') continue;
    const children = childrenByParentId.get(task.id);
    if (!children || children.length === 0) continue;

    const incompleteChildren = children.filter(c => isOpenTask(c) && c.status !== 'parked');
    if (incompleteChildren.length > 0) {
      const hasRecentActivity = children.some(c => {
        const ts = c.updated_at || c.created_at;
        if (!ts) return false;
        const itemTime = new Date(ts).getTime();
        return (refTime - itemTime) < THREE_DAYS_MS;
      });

      if (!hasRecentActivity) {
        staleParents.push(task);
      }
    }
  }

  return staleParents;
}

/**
 * Handles stale parent tasks by incrementing skip_count and updating notes.
 *
 * @param {Object} supabase - Supabase client
 * @param {string} uid - User ID
 * @param {Array} staleParents - List of stale parent tasks
 * @param {boolean} isDryRun - Whether this is a dry run
 * @returns {Promise<number>} Number of updated parent tasks
 */
export async function handleStaleParentTasks(supabase, uid, staleParents = [], isDryRun = false) {
  if (!staleParents || staleParents.length === 0) return 0;
  console.log(`Found ${staleParents.length} stale parent tasks with inactive subtasks.`);

  const staleTag = '[Stale: Subtasks inactive for 3+ days]';
  const results = await Promise.all(staleParents.map(async (parent) => {
    const nextSkip = (parent.skip_count || 0) + 1;
    let updatedNotes = parent.notes || '';
    if (!updatedNotes.includes(staleTag)) {
      updatedNotes = updatedNotes ? `${updatedNotes}\n${staleTag}` : staleTag;
    }

    if (isDryRun) {
      console.log(`[DRY RUN] Would update stale parent task ${parent.id} with skip_count: ${nextSkip} and notes`);
      return true;
    }

    const { error } = await supabase
      .from('tasks')
      .update({
        skip_count: nextSkip,
        notes: updatedNotes
      })
      .eq('id', parent.id)
      .eq('user_id', uid);

    if (error) {
      console.error(`Failed to update stale parent task ${parent.id}:`, error);
      return false;
    }
    return true;
  }));

  const count = results.filter(Boolean).length;
  console.log(`Updated ${count}/${staleParents.length} stale parent tasks.`);
  return count;
}

/**
 * Evaluates parent task quadrant based on child subtask urgency inheritance and parent deadline.
 *
 * @param {Object} parentTask - The parent task object
 * @param {Array} childSubtasks - Array of child subtasks belonging to this parent task
 * @param {Date|string|number} [referenceDate=new Date()] - Reference date for deadline evaluation
 * @returns {string|null} Evaluated quadrant ('urgent_important' | 'important_not_urgent' | null)
 */
export function evaluateParentTaskQuadrant(parentTask, childSubtasks = [], referenceDate = new Date()) {
  if (!parentTask || !parentTask.deadline || parentTask.status === 'parked') return null;

  const refDate = new Date(referenceDate);
  refDate.setHours(0, 0, 0, 0);

  const isDueIn48h = (deadline) => {
    if (!deadline) return false;
    const d = new Date(typeof deadline === 'string' && !deadline.includes('T') ? deadline + 'T00:00:00' : deadline);
    if (isNaN(d.getTime())) return false;
    d.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((d.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays <= 2;
  };

  const isMoreThan3DaysAway = (deadline) => {
    if (!deadline) return false;
    const d = new Date(typeof deadline === 'string' && !deadline.includes('T') ? deadline + 'T00:00:00' : deadline);
    if (isNaN(d.getTime())) return false;
    d.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((d.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays > 3;
  };

  const incompleteSubtasks = (childSubtasks || []).filter(c => isOpenTask(c) && c.status !== 'parked');
  const hasUrgentIncompleteChild = incompleteSubtasks.some(c => isDueIn48h(c.deadline));

  // If any incomplete child subtask is due within 48h, evaluate parent quadrant as urgent_important
  if (hasUrgentIncompleteChild) {
    return 'urgent_important';
  }

  // If all urgent child subtasks are done, and parent task's own deadline is > 3 days away, evaluate parent quadrant as important_not_urgent
  if (!hasUrgentIncompleteChild && isMoreThan3DaysAway(parentTask.deadline)) {
    return 'important_not_urgent';
  }

  return null;
}

/**
 * Triages parent tasks based on urgency inheritance from child subtasks.
 *
 * @param {Object} supabase - Supabase client
 * @param {string} uid - User ID
 * @param {Array} allTasks - All tasks for the user
 * @param {boolean} isDryRun - Whether this is a dry run
 * @param {Date|string|number} [referenceDate=new Date()] - Reference date
 * @returns {Promise<Array>} List of updated parent tasks
 */
export async function triageParentTasksUrgency(supabase, uid, allTasks = [], isDryRun = false, referenceDate = new Date()) {
  if (!allTasks || allTasks.length === 0) return [];

  const childrenByParentId = new Map();
  for (const t of allTasks) {
    if (t.parent_task_id) {
      if (!childrenByParentId.has(t.parent_task_id)) {
        childrenByParentId.set(t.parent_task_id, []);
      }
      childrenByParentId.get(t.parent_task_id).push(t);
    }
  }

  // Parked parent tasks have full immunity and are never modified by triage
  const parentTasks = allTasks.filter(t => !t.parent_task_id && isOpenTask(t) && t.status !== 'parked' && childrenByParentId.has(t.id));
  const updates = [];

  for (const parent of parentTasks) {
    const children = childrenByParentId.get(parent.id) || [];
    const suggestedQuad = evaluateParentTaskQuadrant(parent, children, referenceDate);
    if (suggestedQuad) {
      if (suggestedQuad !== parent.quadrant) {
        updates.push({ parent, newQuadrant: suggestedQuad, reason: 'urgency_inheritance' });
      }
    } else if (!parent.deadline) {
      // evaluateParentTaskQuadrant returned null for an undated parent.
      // Clear the quadrant only when the current value is important_not_urgent (the bug's output),
      // so any quadrant placed by hand on an undated parent is preserved.
      if (parent.quadrant === 'important_not_urgent') {
        updates.push({ parent, newQuadrant: null, reason: 'clear_undated_parent_bug' });
      }
    }
  }

  if (updates.length > 0) {
    console.log(`\n======================================================`);
    console.log(`[triageParentTasksUrgency] SELECT PREVIEW OF AFFECTED PARENT ROWS (${updates.length} tasks):`);
    console.log(`======================================================`);
    console.table(updates.map(({ parent, newQuadrant, reason }) => ({
      id: parent.id,
      title: (parent.title || '').slice(0, 45),
      status: parent.status,
      deadline: parent.deadline || 'null',
      current_quadrant: parent.quadrant || 'null',
      new_quadrant: newQuadrant === null ? 'null (cleared)' : newQuadrant,
      reason
    })));
    console.log(`======================================================\n`);

    for (const { parent, newQuadrant } of updates) {
      if (isDryRun) {
        console.log(`[DRY RUN] Would update parent task ${parent.id} quadrant: ${parent.quadrant} -> ${newQuadrant}`);
      } else {
        await supabase
          .from('tasks')
          .update({ quadrant: newQuadrant })
          .eq('id', parent.id)
          .eq('user_id', uid);
      }
    }
  } else {
    console.log('[triageParentTasksUrgency] No parent tasks require urgency inheritance or quadrant clearing updates.');
  }

  return updates;
}

/**
 * Filters unsorted tasks to exclude parents that have subtasks and habit tasks.
 * Parent tasks with children derive their quadrant solely through urgency inheritance.
 *
 * @param {Array} unsortedTasks - Array of candidate tasks to triage
 * @param {Set<string>} parentTaskIdsWithChildren - Set of parent task IDs that have child subtasks
 * @returns {Array} Filtered list of tasks eligible for LLM / rule-based triage
 */
export function filterTasksForTriage(unsortedTasks = [], parentTaskIdsWithChildren = new Set()) {
  return (unsortedTasks || []).filter(t => {
    // Strictly ignore parked tasks
    if (t.status === 'parked') return false;
    // Exclude parent tasks that have subtasks (they derive quadrant solely through urgency inheritance)
    if (parentTaskIdsWithChildren.has(t.id)) return false;
    // Exclude habit category tasks
    if (t.category === 'habits') return false;
    // Strictly ignore curriculum and opportunities unless unparked with a deadline
    if (t.category === 'curriculum' && !t.deadline) return false;
    if (t.category === 'opportunities' && !t.deadline) return false;
    return true;
  });
}

const OLLAMA_URL = 'http://127.0.0.1:11434/api/generate';
const MODEL = process.env.OLLAMA_MODEL || 'qwen3:4b';

async function checkOllama() {
  try {
    const res = await fetch('http://127.0.0.1:11434/');
    if (!res.ok) throw new Error('Ollama not ready');
    return true;
  } catch (err) {
    return false;
  }
}

async function exportPolarisFeatures(supabase, uid) {
  const { data: devTasks, error: devErr } = await supabase
    .from('tasks')
    .select('id, title, notes, status')
    .eq('user_id', uid)
    .eq('category', 'polaris')
    .neq('status', 'done');

  if (devErr) throw devErr;

  const openDevTasks = (devTasks || []).filter(t => isOpenTask(t));
  const fpPath = path.join(process.cwd(), 'docs', 'plannedfeatures.md');
  if (openDevTasks && openDevTasks.length > 0) {
    let fpContent = `# Polaris Feature Proposals\n\nGenerated on ${new Date().toISOString()}\n\n`;
    for (const t of openDevTasks) {
      fpContent += `## ${t.title}\n`;
      fpContent += `- **ID:** \`${t.id}\`\n`;
      fpContent += `- **Status:** ${t.status}\n`;
      if (t.notes) fpContent += `- **Notes:** ${t.notes}\n`;
      fpContent += `\n`;
    }
    fs.writeFileSync(fpPath, fpContent, 'utf8');
    console.log(`Wrote ${devTasks.length} dev tasks to plannedfeatures.md`);
  } else {
    fs.writeFileSync(fpPath, `# Polaris Feature Proposals\n\nNo pending dev tasks found.\n`, 'utf8');
    console.log(`No pending dev tasks found. Wrote empty state to plannedfeatures.md`);
  }
}

async function run() {
  try {
    const res = await fetch(process.env.VITE_SUPABASE_URL, { method: 'HEAD' });
    if (!res.ok && res.status !== 405 && res.status !== 404 && res.status !== 200) {
      console.warn("No internet or Supabase unreachable - skipping triage. Will retry next scheduled run.");
      process.exit(0);
    }
  } catch (err) {
    console.warn("No internet or Supabase unreachable - skipping triage. Will retry next scheduled run.");
    process.exit(0);
  }

  const isDryRun = process.argv.includes('--dry-run');
  console.log(`Starting Local LLM Task Triage... (Dry Run: ${isDryRun})`);

  const ollamaReady = await checkOllama();
  if (!ollamaReady && !isDryRun) {
    console.warn('Ollama is not running on 127.0.0.1:11434. LLM triage will be skipped, but other processing will continue.');
  } else if (!ollamaReady && isDryRun) {
    console.warn('Ollama not running, but continuing for dry run prompt verification.');
  }

  let supabase;
  try {
    // Triage script uses read-mostly mode
    supabase = await createSafeClient('task_triage', true, isDryRun);
  } catch (err) {
    console.error('Initialization failed:', err.message);
    process.exit(1);
  }

  const uid = supabase._uid;

  const triageReport = {
    runDate: new Date().toISOString(),
    orphanTemplates: 0,
    ghostTasks: 0,
    polarisTasks: 0,
    activeDuplicates: 0,
    staleParents: 0,
    parentUrgencyUpdates: 0,
    unsortedDuplicates: 0,
    classifiedTasks: [],
    successCount: 0,
    invalidItems: 0
  };

  try {
    // 0. Pre-process #polaris tasks
    const { data: polarisTasks, error: polarisErr } = await supabase
      .from('tasks')
      .select('id, title')
      .eq('user_id', uid)
      .ilike('title', '%#polaris%');
      
    if (polarisErr) throw polarisErr;
    
    if (polarisTasks && polarisTasks.length > 0) {
      console.log(`Found ${polarisTasks.length} #polaris tasks. Moving to polaris category...`);
      triageReport.polarisTasks = polarisTasks.length;
      for (const pt of polarisTasks) {
        const cleanTitle = pt.title.replace(/#polaris/gi, '').trim();
        if (isDryRun) {
           console.log(`[DRY RUN] Would update task ${pt.id} to title: "${cleanTitle}", category: "polaris"`);
        } else {
           await supabase.from('tasks').update({ title: cleanTitle, category: 'polaris' }).eq('id', pt.id).eq('user_id', uid);
        }
      }
    }

    // 1. Fetch user tasks for deduplication, stale parent detection, and urgency inheritance
    const { data: allUserTasks, error: userTasksErr } = await supabase
      .from('tasks')
      .select('id, title, notes, source_template_id, status, quadrant, created_at, parent_task_id, skip_count, deadline, deadline_source, completion_count, completion_dates')
      .eq('user_id', uid);

    if (userTasksErr) throw userTasksErr;

    const allActiveTasks = (allUserTasks || []).filter(t => isOpenTask(t));

    const { keptTasks, duplicateTaskIds: activeDuplicateIds } = deduplicateActiveTasks(allActiveTasks || []);
    if (activeDuplicateIds.length > 0) {
      console.log(`Found ${activeDuplicateIds.length} active duplicate tasks. Marking duplicates as done...`);
      await resolveDuplicates(supabase, uid, activeDuplicateIds, isDryRun);
      triageReport.activeDuplicates = activeDuplicateIds.length;

      if (!isDryRun) {
        for (const kept of keptTasks) {
          const orig = allActiveTasks.find(t => t.id === kept.id);
          const origDates = Array.isArray(orig?.completion_dates) ? orig.completion_dates : [];
          const keptDates = Array.isArray(kept.completion_dates) ? kept.completion_dates : [];
          const datesChanged = origDates.length !== keptDates.length || origDates.some((d, idx) => d !== keptDates[idx]);
          const countChanged = (orig?.completion_count || 0) !== (kept.completion_count || 0);
          const tplChanged = orig?.source_template_id !== kept.source_template_id;

          if (datesChanged || countChanged || tplChanged) {
            await supabase.from('tasks').update({
              completion_dates: kept.completion_dates,
              completion_count: kept.completion_count,
              source_template_id: kept.source_template_id || null
            }).eq('id', kept.id).eq('user_id', uid);
          }
        }
      }
    }

    const activeDuplicateIdSet = new Set(activeDuplicateIds);

    // 1b. Stale parent task detection and surface
    const remainingUserTasks = (allUserTasks || []).filter(t => !activeDuplicateIdSet.has(t.id));
    const staleParents = detectStaleParentTasks(remainingUserTasks);
    if (staleParents.length > 0) {
      triageReport.staleParents = staleParents.length;
      await handleStaleParentTasks(supabase, uid, staleParents, isDryRun);
    }

    // 1c. Parent task urgency inheritance triage (sole authority for deciding quadrant for parent tasks with child subtasks)
    const urgencyUpdates = await triageParentTasksUrgency(supabase, uid, remainingUserTasks, isDryRun);
    triageReport.parentUrgencyUpdates = urgencyUpdates.length;

    // Build a set of parent task IDs with child subtasks
    const parentTaskIdsWithChildren = new Set(
      (remainingUserTasks || [])
        .filter(t => t.parent_task_id)
        .map(t => t.parent_task_id)
        .filter(Boolean)
    );

    // 2. Fetch unsorted tasks
    let { data: unsortedTasks, error: taskErr } = await supabase
      .from('tasks')
      .select('id, title, notes, deadline, estimated_minutes, skip_count, category, status')
      .eq('user_id', uid)
      .is('quadrant', null)
      .is('parent_task_id', null)
      .in('status', ['inbox', 'active']);

    if (taskErr) throw taskErr;

    if (!unsortedTasks || unsortedTasks.length === 0) {
      console.log('No unsorted tasks found. Exiting.');

    const reportPath = path.join(process.cwd(), 'docs', '_TRIAGE_REPORT.md');
    let reportMd = `# Triage Report\n\n**Run Date:** ${new Date(triageReport.runDate).toLocaleString()}\n\n`;
    reportMd += `## Summary\n`;
    reportMd += `- **Orphan Templates Deactivated:** ${triageReport.orphanTemplates}\n`;
    reportMd += `- **Ghost Tasks Archived:** ${triageReport.ghostTasks}\n`;
    reportMd += `- **#polaris Tasks Moved:** ${triageReport.polarisTasks}\n`;
    reportMd += `- **Active Duplicates Resolved:** ${triageReport.activeDuplicates}\n`;
    reportMd += `- **Stale Parents Updated:** ${triageReport.staleParents}\n`;
    reportMd += `- **Parent Urgency Updates:** ${triageReport.parentUrgencyUpdates}\n`;
    reportMd += `- **Unsorted Duplicates Resolved:** ${triageReport.unsortedDuplicates}\n`;
    reportMd += `- **Tasks Classified & Triaged:** ${triageReport.successCount}\n`;
    if (triageReport.invalidItems > 0) reportMd += `- **Invalid/Skipped Items:** ${triageReport.invalidItems}\n`;
    
    if (triageReport.classifiedTasks.length > 0) {
      reportMd += `\n## Classified Tasks\n`;
      for (const ct of triageReport.classifiedTasks) {
        const proposed = ct.proposed_title ? `\n  > *Proposed Title (Suggestion Only):* ${escapeMarkdown(ct.proposed_title)}` : '';
        reportMd += `- **[${ct.quadrant}]** ${escapeMarkdown(ct.original_title || ct.title)}${proposed}\n  > *Reasoning:* ${ct.reasoning}\n\n`;
      }
    }
    fs.writeFileSync(reportPath, reportMd, 'utf8');
    console.log(`Wrote Triage Report to _TRIAGE_REPORT.md`);

    await exportPolarisFeatures(supabase, uid);

    return;
  }

    // Filter out any unsorted tasks that were marked done in active deduplication
    unsortedTasks = unsortedTasks.filter(t => !activeDuplicateIdSet.has(t.id));

    // Also run batch deduplication on remaining unsorted tasks against remaining active tasks
    const remainingActiveTasks = (allActiveTasks || []).filter(t => !activeDuplicateIdSet.has(t.id));
    const { uniqueTasks, duplicateTaskIds: unsortedDuplicateIds } = deduplicateTasks(unsortedTasks, remainingActiveTasks);

    if (unsortedDuplicateIds.length > 0) {
      await resolveDuplicates(supabase, uid, unsortedDuplicateIds, isDryRun);
      triageReport.unsortedDuplicates = unsortedDuplicateIds.length;
    }

    // Exclude parent tasks that have subtasks and habit category tasks
    unsortedTasks = filterTasksForTriage(uniqueTasks, parentTaskIdsWithChildren);

    if (unsortedTasks.length === 0) {
      console.log('All unsorted tasks were duplicates, habits, or parent tasks with children. Exiting.');

    const reportPath = path.join(process.cwd(), 'docs', '_TRIAGE_REPORT.md');
    let reportMd = `# Triage Report\n\n**Run Date:** ${new Date(triageReport.runDate).toLocaleString()}\n\n`;
    reportMd += `## Summary\n`;
    reportMd += `- **Orphan Templates Deactivated:** ${triageReport.orphanTemplates}\n`;
    reportMd += `- **Ghost Tasks Archived:** ${triageReport.ghostTasks}\n`;
    reportMd += `- **#polaris Tasks Moved:** ${triageReport.polarisTasks}\n`;
    reportMd += `- **Active Duplicates Resolved:** ${triageReport.activeDuplicates}\n`;
    reportMd += `- **Stale Parents Updated:** ${triageReport.staleParents}\n`;
    reportMd += `- **Parent Urgency Updates:** ${triageReport.parentUrgencyUpdates}\n`;
    reportMd += `- **Unsorted Duplicates Resolved:** ${triageReport.unsortedDuplicates}\n`;
    reportMd += `- **Tasks Classified & Triaged:** ${triageReport.successCount}\n`;
    if (triageReport.invalidItems > 0) reportMd += `- **Invalid/Skipped Items:** ${triageReport.invalidItems}\n`;
    
    if (triageReport.classifiedTasks.length > 0) {
      reportMd += `\n## Classified Tasks\n`;
      for (const ct of triageReport.classifiedTasks) {
        const proposed = ct.proposed_title ? `\n  > *Proposed Title (Suggestion Only):* ${escapeMarkdown(ct.proposed_title)}` : '';
        reportMd += `- **[${ct.quadrant}]** ${escapeMarkdown(ct.original_title || ct.title)}${proposed}\n  > *Reasoning:* ${ct.reasoning}\n\n`;
      }
    }
    fs.writeFileSync(reportPath, reportMd, 'utf8');
    console.log(`Wrote Triage Report to _TRIAGE_REPORT.md`);

    await exportPolarisFeatures(supabase, uid);

    return;
  }

    console.log(`Found ${unsortedTasks.length} unsorted tasks. Building context...`);

    // 2b. Fetch opportunity scores for Application tasks
    const applyTasks = unsortedTasks.filter(t => t.title.startsWith('Apply for:'));
    if (applyTasks.length > 0) {
      const { data: opps } = await supabase
        .from('hardware_opportunities')
        .select('task_id, profile_match, acceptance_chance')
        .eq('user_id', uid)
        .in('task_id', applyTasks.map(t => t.id));
        
      if (opps && opps.length > 0) {
        const oppMap = new Map(opps.map(o => [o.task_id, o]));
        unsortedTasks.forEach(t => {
          if (oppMap.has(t.id)) {
            const opp = oppMap.get(t.id);
            t.context = `Application Opportunity. Profile Match: ${opp.profile_match}%, Acceptance Chance: ${opp.acceptance_chance}%`;
          }
        });
      }
    }

    // 3. Fetch context
    const [goalsRes, eulogyRes, settingsRes] = await Promise.all([
      supabase.from('goals').select('title, deadline').eq('user_id', uid).eq('completed', false),
      supabase.from('eulogies').select('content').eq('user_id', uid).limit(1).maybeSingle(),
      supabase.from('user_settings').select('feature_flags').eq('user_id', uid).limit(1).maybeSingle()
    ]);

    const activeGoals = (goalsRes.data || []).map(g => `${g.title} (Target: ${g.deadline || 'None'})`).join('; ');
    const eulogyText = eulogyRes.data?.content || 'No specific eulogy set.';
    const autoRefineEnabled = settingsRes.data?.feature_flags?.auto_refine_tasks !== false;

    // 4. Build Prompt
    const currentDate = new Date().toISOString().split('T')[0];
    const refineInstructions = autoRefineEnabled 
      ? `\n      - Title Refinement (Suggestion Only): suggest a clear, concise, actionable title for poorly written items. DO NOT write or replace title directly. Provide 'proposed_title' property if a refined title is suggested.`
      : `\n      - STRICT POLICY: DO NOT alter or return the task title. Return ONLY the classification.`;

    const jsonExample = autoRefineEnabled 
      ? `[{"id": "uuid-here", "quadrant": "quadrant-name", "reasoning": "Brief 1-sentence explanation", "proposed_title": "Clear actionable title"}]`
      : `[{"id": "uuid-here", "quadrant": "quadrant-name", "reasoning": "Brief 1-sentence explanation"}]`;

    const tasksToClassify = unsortedTasks.map(t => ({
      id: t.id,
      title: t.title,
      notes: t.notes || null,
      deadline: t.deadline || null,
      context: t.context || null
    }));

    const prompt = `You are a task triage assistant. Given the tasks below and the user's goals/mission, classify each into an Eisenhower quadrant.
      
      CURRENT DATE: ${currentDate}. Evaluate deadlines relative to this.
      
      QUADRANTS:
      - urgent_important: Due within 3 days OR blocking a critical goal. For applications: High match + approaching deadline.
      - important_not_urgent: Advances long-term goals (degree applications, portfolio, research papers, engineering skills). For applications: High match + no immediate deadline.
      - urgent_not_important: Quick admin/errands, < 15 min, no strategic value. For applications: Low match.
      - neither: Nice-to-have, no deadline, no goal alignment.
      
      USER CONTEXT:
      - Goals: ${activeGoals || 'No active goals'}
      - Life mission: ${eulogyText}
      - Writing & Reflection: The user is an active Substack writer and needs to capture both good moments and challenges. Creative/writing blocks are highly important for their mental clarity and output, and should be prioritized.
      ${refineInstructions}
      
      TASKS TO CLASSIFY:
      ${JSON.stringify(tasksToClassify, null, 2)}
      
      Return ONLY valid JSON in this exact format, with no markdown formatting or backticks:
      ${jsonExample}`;
    
    if (isDryRun) {
      console.log('--- PROMPT SENT TO LLM ---');
      console.log(prompt);
      console.log('--------------------------');
    }

    // 5. Tiered Classification: Ollama -> Groq / Gemini -> Heuristic
    let normalized = [];
    if (ollamaReady) {
      const ollamaController = new AbortController();
      const ollamaTimeoutId = setTimeout(() => ollamaController.abort(), 120000);
      try {
        console.log(`Calling local model: ${MODEL}...`);
        const res = await fetch(OLLAMA_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: MODEL,
            prompt: prompt,
            stream: false,
            think: false,
            format: 'json',
            options: {
              num_ctx: 8192,
              num_thread: 6,
              temperature: 0.2
            }
          }),
          signal: ollamaController.signal
        });
        clearTimeout(ollamaTimeoutId);

        if (res.ok) {
          const json = await res.json();
          let resultText = json.response ? json.response.trim() : (json.message?.content || "").trim();
          resultText = resultText
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .replace(/```json/gi, '')
            .replace(/```/g, '')
            .trim();
          const parsed = JSON.parse(resultText);
          if (Array.isArray(parsed)) {
            normalized = parsed;
          } else if (typeof parsed === 'object' && parsed !== null) {
            for (const key in parsed) {
              if (Array.isArray(parsed[key])) normalized.push(...parsed[key]);
              else if (typeof parsed[key] === 'object') normalized.push(parsed[key]);
              else if (parsed.id && parsed.quadrant) { normalized.push(parsed); break; }
            }
          }
        }
      } catch (ollamaErr) {
        clearTimeout(ollamaTimeoutId);
        console.warn("Ollama invocation failed, proceeding to cloud LLM fallback:", ollamaErr.message || ollamaErr);
      }
    }

    if (normalized.length === 0) {
      try {
        console.log("Calling Groq/Gemini fallback cascade for task triage...");
        const rawCloudText = await generateWithFallbackNode(prompt, null, null, true);
        if (rawCloudText) {
          let cleanText = rawCloudText.replace(/```json/gi, '').replace(/```/g, '').trim();
          const parsed = JSON.parse(cleanText);
          if (Array.isArray(parsed)) {
            normalized = parsed;
          } else if (typeof parsed === 'object' && parsed !== null) {
            for (const key in parsed) {
              if (Array.isArray(parsed[key])) normalized.push(...parsed[key]);
              else if (typeof parsed[key] === 'object') normalized.push(parsed[key]);
              else if (parsed.id && parsed.quadrant) { normalized.push(parsed); break; }
            }
          }
        }
      } catch (cloudErr) {
        console.warn("Cloud LLM providers unavailable or failed, applying deterministic heuristic triage:", cloudErr.message || cloudErr);
      }
    }

    // Tier 3 Deterministic Heuristic Fallback
    const existingMappedIds = new Set(normalized.map(item => item.id));
    const missingTasks = unsortedTasks.filter(t => !existingMappedIds.has(t.id));
    if (missingTasks.length > 0) {
      console.log(`Applying heuristic triage for ${missingTasks.length} tasks...`);
      for (const t of missingTasks) {
        normalized.push({
          id: t.id,
          quadrant: classifyTaskHeuristically(t, goalsRes?.data || []),
          reasoning: "Rule-based heuristic fallback"
        });
      }
    }

    console.log(`Classified ${normalized.length} total tasks.`);
    
    const validQuadrants = ['urgent_important', 'important_not_urgent', 'urgent_not_important', 'neither'];
    let successCount = 0;

    // 6. Apply updates in parallel
    const validIds = new Set(unsortedTasks.map(t => t.id));
    const validItems = normalized.filter(item => item.id && validIds.has(item.id) && validQuadrants.includes(item.quadrant));
    
    const updatePromises = validItems.map(async (item) => {
      const payload = { quadrant: item.quadrant };
      // Step 8: Title refinement is suggestion only and never mutates tasks.title in DB without explicit user accept.
      const updateChain = supabase.from('tasks').update(payload);
      if (isDryRun) {
        updateChain.eq('id', item.id);
        return true;
      } else {
        const { error } = await updateChain.eq('id', item.id).eq('user_id', uid);
        if (error) {
          console.error(`Error updating task ${item.id}:`, error);
          return false;
        }
        return true;
      }
    });

    const results = await Promise.all(updatePromises);
    successCount = results.filter(success => success).length;
    triageReport.successCount = successCount;
    
    const taskMap = new Map(unsortedTasks.map(t => [t.id, t.title]));
    triageReport.classifiedTasks = validItems.map(item => ({
      original_title: taskMap.get(item.id) || item.id,
      proposed_title: sanitizeProposedTitle(item.proposed_title || item.title, taskMap.get(item.id)),
      title: taskMap.get(item.id) || item.id,
      quadrant: item.quadrant,
      reasoning: escapeMarkdown(item.reasoning || 'No reasoning provided.')
    }));

    // Log items that were skipped because they were invalid
    const invalidItems = normalized.filter(item => !(item.id && validIds.has(item.id) && validQuadrants.includes(item.quadrant)));
    if (invalidItems.length > 0) {
      console.warn(`Skipped ${invalidItems.length} invalid items from LLM response.`);
      triageReport.invalidItems = invalidItems.length;
    }

    console.log(`Triage complete. Successfully processed ${isDryRun ? normalized.length : successCount} tasks.`);

    // 7. Increment skip_count for all triaged tasks (surfaced without action = a skip)
    // await incrementSkipCounts(supabase, uid, unsortedTasks, isDryRun);

    // 8. Output polaris tasks to docs/plannedfeatures.md
    await exportPolarisFeatures(supabase, uid);

    // 9. Output Triage Report
    const reportPath = path.join(process.cwd(), 'docs', '_TRIAGE_REPORT.md');
    let reportMd = `# Triage Report\n\n**Run Date:** ${new Date(triageReport.runDate).toLocaleString()}\n\n`;
    reportMd += `## Summary\n`;
    reportMd += `- **Orphan Templates Deactivated:** ${triageReport.orphanTemplates}\n`;
    reportMd += `- **Ghost Tasks Archived:** ${triageReport.ghostTasks}\n`;
    reportMd += `- **#polaris Tasks Moved:** ${triageReport.polarisTasks}\n`;
    reportMd += `- **Active Duplicates Resolved:** ${triageReport.activeDuplicates}\n`;
    reportMd += `- **Stale Parents Updated:** ${triageReport.staleParents}\n`;
    reportMd += `- **Parent Urgency Updates:** ${triageReport.parentUrgencyUpdates}\n`;
    reportMd += `- **Unsorted Duplicates Resolved:** ${triageReport.unsortedDuplicates}\n`;
    reportMd += `- **Tasks Classified & Triaged:** ${triageReport.successCount}\n`;
    if (triageReport.invalidItems > 0) reportMd += `- **Invalid/Skipped Items:** ${triageReport.invalidItems}\n`;
    
    if (triageReport.classifiedTasks.length > 0) {
      reportMd += `\n## Classified Tasks\n`;
      for (const ct of triageReport.classifiedTasks) {
        const proposed = ct.proposed_title ? `\n  > *Proposed Title (Suggestion Only):* ${escapeMarkdown(ct.proposed_title)}` : '';
        reportMd += `- **[${ct.quadrant}]** ${escapeMarkdown(ct.original_title || ct.title)}${proposed}\n  > *Reasoning:* ${ct.reasoning}\n\n`;
      }
    }
    fs.writeFileSync(reportPath, reportMd, 'utf8');
    console.log(`Wrote Triage Report to _TRIAGE_REPORT.md`);

  } catch (err) {
    console.error('Triage script failed:', err);
    process.exit(1);
  }
}

export { run };

const isDirectExecution = process.argv[1] && (
  process.argv[1] === fileURLToPath(import.meta.url) ||
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
);

if (isDirectExecution) {
  run();
}



