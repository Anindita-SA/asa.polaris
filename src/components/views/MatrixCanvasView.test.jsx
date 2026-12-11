// @vitest-environment jsdom
import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import MatrixCanvasView, { computeActiveSubtask, isDueWithin48h, sortSubtasks } from './MatrixCanvasView';
import * as offlineApi from '../../lib/offlineApi';

const { mockUser } = vi.hoisted(() => ({
  mockUser: { id: 'test-user-123' }
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser })
}));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: mockUser } } })
    }
  }
}));

vi.mock('../../lib/llm', () => ({
  getGroqKey: vi.fn().mockReturnValue('mock-key')
}));

vi.mock('../../lib/offlineApi', () => ({
  offlineSelect: vi.fn(),
  offlineInsert: vi.fn(),
  offlineUpdate: vi.fn(),
  offlineDelete: vi.fn()
}));

describe('MatrixCanvasView', () => {
  let dbTasks = [];
  let dbTemplates = [];

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    window.confirm = vi.fn().mockReturnValue(true);

    dbTasks = [
      {
        id: 'task-1',
        user_id: mockUser.id,
        title: 'Deploy Polaris Alpha',
        status: 'active',
        quadrant: 'urgent_important',
        notes: 'Crucial release notes',
        estimated_minutes: 45,
        category: 'normal',
        deadline: '2026-09-30'
      },
      {
        id: 'task-2',
        user_id: mockUser.id,
        title: 'Review EE lecture slides',
        status: 'inbox',
        quadrant: null,
        notes: 'Chapter 4 semiconductors',
        estimated_minutes: 20,
        category: 'normal',
        deadline: null
      },
      {
        id: 'task-3',
        user_id: mockUser.id,
        title: 'Floating Node Idea',
        status: 'active',
        quadrant: 'important_not_urgent',
        canvas_x: 200,
        canvas_y: 150,
        notes: 'Floating note',
        estimated_minutes: 30,
        category: 'normal'
      },
      {
        id: 'task-4',
        user_id: mockUser.id,
        title: 'Completed Matrix Item',
        status: 'done',
        quadrant: 'urgent_important',
        notes: 'Already finished',
        estimated_minutes: 15
      }
    ];

    dbTemplates = [];

    offlineApi.offlineSelect.mockImplementation(async (table) => {
      if (table === 'tasks') {
        return { data: JSON.parse(JSON.stringify(dbTasks)), error: null };
      }
      if (table === 'recurring_task_templates') {
        return { data: JSON.parse(JSON.stringify(dbTemplates)), error: null };
      }
      return { data: [], error: null };
    });

    offlineApi.offlineInsert.mockImplementation(async (table, row) => {
      const newRow = { ...row, id: row.id || `id-${Math.random()}` };
      if (table === 'tasks') {
        dbTasks.push(newRow);
      } else if (table === 'recurring_task_templates') {
        dbTemplates.push(newRow);
      }
      return { data: [newRow], error: null };
    });

    offlineApi.offlineUpdate.mockImplementation(async (table, match, data) => {
      if (table === 'tasks') {
        dbTasks = dbTasks.map(item => {
          let matches = true;
          for (const k in match) {
            if (item[k] !== match[k]) matches = false;
          }
          return matches ? { ...item, ...data } : item;
        });
        return { data: dbTasks, error: null };
      }
      if (table === 'recurring_task_templates') {
        dbTemplates = dbTemplates.map(item => {
          let matches = true;
          for (const k in match) {
            if (item[k] !== match[k]) matches = false;
          }
          return matches ? { ...item, ...data } : item;
        });
        return { data: dbTemplates, error: null };
      }
      return { data: [], error: null };
    });

    offlineApi.offlineDelete.mockImplementation(async (table, match) => {
      if (table === 'tasks') {
        dbTasks = dbTasks.filter(item => {
          for (const k in match) {
            if (item[k] === match[k]) return false;
          }
          return true;
        });
      }
      if (table === 'recurring_task_templates') {
        dbTemplates = dbTemplates.filter(item => {
          for (const k in match) {
            if (item[k] === match[k]) return false;
          }
          return true;
        });
      }
      return { data: [], error: null };
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('renders MatrixCanvasView with tasks on canvas and backlog', async () => {
    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      expect(screen.getByText('Review EE lecture slides')).toBeDefined();
    });

    expect(screen.getByText('Floating Node Idea')).toBeDefined();
  });

  it('clicks a task card on the 2D quadrant canvas and opens details tab without crashing', async () => {
    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    const canvasTask = screen.getByText('Deploy Polaris Alpha');
    fireEvent.click(canvasTask);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
      expect(screen.getByDisplayValue('Crucial release notes')).toBeDefined();
    });
  });

  it('opens status dropdown inside details, selects a status, and calls update', async () => {
    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task to open details
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    // Find and click the Status button to open dropdown
    const statusSection = screen.getByText('Status').closest('div');
    const statusButton = within(statusSection).getByRole('button');
    fireEvent.click(statusButton);

    // Click 'In Progress' in dropdown
    await waitFor(() => {
      expect(screen.getByText('In Progress')).toBeDefined();
    });

    const inProgressOption = screen.getByRole('button', { name: /In Progress/i });
    fireEvent.click(inProgressOption);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith('tasks', { id: 'task-1' }, { status: 'in_progress' });
    });
  });

  it('clicks a task in the backlog list and opens details without error', async () => {
    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Review EE lecture slides')).toBeDefined();
    });

    const backlogTask = screen.getByText('Review EE lecture slides');
    fireEvent.click(backlogTask);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Review EE lecture slides')).toBeDefined();
      expect(screen.getByDisplayValue('Chapter 4 semiconductors')).toBeDefined();
    });
  });

  it('tests editing title, notes, and quadrant in details tab', async () => {
    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    // Edit Title
    const titleInput = screen.getByDisplayValue('Deploy Polaris Alpha');
    fireEvent.change(titleInput, { target: { value: 'Deploy Polaris Beta' } });
    fireEvent.blur(titleInput);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith('tasks', { id: 'task-1' }, { title: 'Deploy Polaris Beta' });
    });

    // Edit Notes
    const notesInput = screen.getByDisplayValue('Crucial release notes');
    fireEvent.change(notesInput, { target: { value: 'Updated release notes' } });
    fireEvent.blur(notesInput);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith('tasks', { id: 'task-1' }, { notes: 'Updated release notes' });
    });

    // Edit Quadrant
    const quadSelect = screen.getByDisplayValue('Q1');
    fireEvent.change(quadSelect, { target: { value: 'important_not_urgent' } });

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith('tasks', { id: 'task-1' }, { quadrant: 'important_not_urgent' });
    });
  });

  it('deleting task resets selectedTaskId to null and switches back to backlog', async () => {
    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    // Click Delete Task button
    const deleteBtn = screen.getByRole('button', { name: /Delete Task/i });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(offlineApi.offlineDelete).toHaveBeenCalledWith('tasks', { id: 'task-1' });
    });

    // Details panel should now be reset and backlog tab should be active
    await waitFor(() => {
      expect(screen.queryByDisplayValue('Deploy Polaris Alpha')).toBeNull();
      expect(screen.getByPlaceholderText('Dump thoughts here (Press Enter)...')).toBeDefined();
    });
  });

  it('resets statusDropdownOpen when switching tabs away from details', async () => {
    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    // Open dropdown
    const statusSection = screen.getByText('Status').closest('div');
    const statusButton = within(statusSection).getByRole('button');
    fireEvent.click(statusButton);

    await waitFor(() => {
      expect(screen.getByText('In Progress')).toBeDefined();
    });

    // Click Backlog tab
    const backlogTabBtn = screen.getByTitle(/Backlog/i);
    fireEvent.click(backlogTabBtn);

    // Switch back to details tab
    const detailsTabBtn = screen.getByTitle('Task Details');
    fireEvent.click(detailsTabBtn);

    // Dropdown options should be closed
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /In Progress/i })).toBeNull();
    });
  });

  it('renders suggestion chip when auto_quadrant_suggest is ON and moves task on click', async () => {
    localStorage.setItem('polaris_user_settings', JSON.stringify({
      featureFlags: { auto_quadrant_suggest: true }
    }));

    dbTasks.push({
      id: 'task-suggest-1',
      user_id: mockUser.id,
      title: 'High Load Strategic Research',
      status: 'active',
      quadrant: 'urgent_important', // Currently Q1
      mental_load: 'high', // Should be Q2 (important_not_urgent) since deadline is far
      deadline: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]
    });

    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('High Load Strategic Research')).toBeDefined();
    });

    // Suggestion chip should be rendered
    const taskCard = screen.getByText('High Load Strategic Research').closest('div');
    const moveBtn = within(taskCard).getByRole('button', { name: /Move back to Q2\?/i });
    expect(moveBtn).toBeDefined();

    // Click suggestion chip
    fireEvent.click(moveBtn);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-suggest-1' },
        { quadrant: 'important_not_urgent' }
      );
    });
  });

  it('does not show mental_load badge on 2D canvas pill, but shows it in Details drawer when selected', async () => {
    dbTasks.push({
      id: 'task-load-test',
      user_id: mockUser.id,
      title: 'Low Load Task Item',
      status: 'active',
      quadrant: 'urgent_important',
      mental_load: 'low'
    });

    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Low Load Task Item')).toBeDefined();
    });

    // On 2D canvas card pill, mental_load badge is NOT rendered
    expect(screen.queryByText('LOW')).toBeNull();

    // Select task to open details
    fireEvent.click(screen.getByText('Low Load Task Item'));

    await waitFor(() => {
      // In Details drawer, mental load badge is rendered
      expect(screen.getByText('LOW LOAD')).toBeDefined();
    });
  });

  it('consolidates duration markers on canvas card pill for task without subtasks vs with subtasks', async () => {
    dbTasks.push({
      id: 'parent-task-1',
      user_id: mockUser.id,
      title: 'CHAARG Documentation Sprint',
      status: 'active',
      quadrant: 'important_not_urgent',
      estimated_minutes: 120
    });
    dbTasks.push({
      id: 'child-task-1',
      user_id: mockUser.id,
      title: 'Take PCB photos',
      parent_task_id: 'parent-task-1',
      status: 'active',
      estimated_minutes: 30
    });

    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('CHAARG Documentation Sprint')).toBeDefined();
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    const chaargCard = screen.getByText('CHAARG Documentation Sprint').closest('.group');
    // Task without subtasks: renders estimate badge 45m
    expect(screen.getByText('45m')).toBeDefined();

    // Task with subtasks: does NOT render estimate badge or written time left, only subtask count button
    expect(within(chaargCard).queryByText('120m')).toBeNull();
    expect(within(chaargCard).queryByText(/min left/)).toBeNull();
    expect(within(chaargCard).getByText(/0\/1/)).toBeDefined();
  });

  it('renders subtle RefreshCw recurring indicator on canvas card pill when task has source_template_id', async () => {
    dbTasks.push({
      id: 'task-recurring-1',
      user_id: mockUser.id,
      title: 'Daily Code Review Routine',
      status: 'active',
      quadrant: 'urgent_important',
      source_template_id: 'tpl-1'
    });

    render(<MatrixCanvasView />);

    await waitFor(() => {
      expect(screen.getByText('Daily Code Review Routine')).toBeDefined();
    });

    const recurringIcon = screen.getByTitle('Recurring Task');
    expect(recurringIcon).toBeDefined();
  });

  it('toggles Repeat Daily switch in Details drawer to create recurring template and update task', async () => {
    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task to open details
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    // Repeat daily switch should currently be unchecked
    const toggleSwitch = screen.getByRole('switch', { name: /Repeat Daily/i });
    expect(toggleSwitch.getAttribute('aria-checked')).toBe('false');

    // Click toggle to turn ON
    fireEvent.click(toggleSwitch);

    await waitFor(() => {
      expect(offlineApi.offlineInsert).toHaveBeenCalledWith(
        'recurring_task_templates',
        expect.objectContaining({
          user_id: mockUser.id,
          title: 'Deploy Polaris Alpha',
          frequency: 'daily',
          is_active: true
        })
      );
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'tasks',
        { id: 'task-1' },
        expect.objectContaining({
          source_template_id: expect.any(String)
        })
      );
    });
  });

  it('toggles Repeat Daily switch OFF in Details drawer to deactivate existing recurring template', async () => {
    dbTemplates.push({
      id: 'tpl-active-1',
      user_id: mockUser.id,
      title: 'Deploy Polaris Alpha',
      is_active: true,
      frequency: 'daily'
    });
    dbTasks[0].source_template_id = 'tpl-active-1';

    const onTasksChanged = vi.fn();
    render(<MatrixCanvasView onTasksChanged={onTasksChanged} />);

    await waitFor(() => {
      expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
    });

    // Select task
    fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
    });

    const toggleSwitch = screen.getByRole('switch', { name: /Repeat Daily/i });
    expect(toggleSwitch.getAttribute('aria-checked')).toBe('true');

    // Click toggle to turn OFF
    fireEvent.click(toggleSwitch);

    await waitFor(() => {
      expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
        'recurring_task_templates',
        { id: 'tpl-active-1' },
        { is_active: false }
      );
    });
  });

  describe('computeActiveSubtask pure helper function', () => {
    it('Tier 1: selects subtask due within 48h with the lowest estimate', () => {
      const today = new Date();
      const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const inTwoDays = new Date(today.getTime() + 48 * 60 * 60 * 1000).toISOString().split('T')[0];
      const inFiveDays = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const subtasks = [
        { id: 'sub-1', title: 'Due in 5 days', deadline: inFiveDays, estimated_minutes: 10 },
        { id: 'sub-2', title: 'Due tomorrow (40m)', deadline: tomorrow, estimated_minutes: 40 },
        { id: 'sub-3', title: 'Due in 2 days (15m)', deadline: inTwoDays, estimated_minutes: 15 },
        { id: 'sub-4', title: 'No deadline', deadline: null, estimated_minutes: 5 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active.id).toBe('sub-3');
      expect(active.title).toBe('Due in 2 days (15m)');
    });

    it('Tier 2: surfaces in_progress or high priority subtask when none are near deadline', () => {
      const subtasks = [
        { id: 'sub-1', title: 'Active standard subtask', status: 'active', position: 0 },
        { id: 'sub-2', title: 'In progress subtask', status: 'in_progress', position: 1 },
        { id: 'sub-3', title: 'High priority subtask', priority: 'high', status: 'active', position: 2 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active.id).toBe('sub-2');

      // If no in_progress but priority === 'high' exists
      const subtasks2 = [
        { id: 'sub-a', title: 'Regular subtask', status: 'active', position: 0 },
        { id: 'sub-b', title: 'High priority subtask', priority: 'high', status: 'active', position: 1 }
      ];
      const active2 = computeActiveSubtask(subtasks2);
      expect(active2.id).toBe('sub-b');
    });

    it('Tier 3: surfaces warm-up subtask (<=20m) when first subtask is >60m and high mental load', () => {
      const subtasksWithWarmup = [
        { id: 'sub-heavy', title: 'Write whole thesis chapter', position: 0, estimated_minutes: 90, mental_load: 'high' },
        { id: 'sub-warmup', title: 'Review 1 figure caption', position: 1, estimated_minutes: 15, mental_load: 'low' },
        { id: 'sub-other', title: 'Outline next section', position: 2, estimated_minutes: 30 }
      ];

      const active = computeActiveSubtask(subtasksWithWarmup);
      expect(active.id).toBe('sub-warmup');

      // If first subtask is NOT high mental load, surfaces first
      const subtasksNoHighLoad = [
        { id: 'sub-heavy-med', title: 'Code refactor', position: 0, estimated_minutes: 90, mental_load: 'medium' },
        { id: 'sub-warmup-2', title: 'Quick fix', position: 1, estimated_minutes: 15 }
      ];
      const active2 = computeActiveSubtask(subtasksNoHighLoad);
      expect(active2.id).toBe('sub-heavy-med');

      // If first subtask is <= 60m, surfaces first
      const subtasksShortHighLoad = [
        { id: 'sub-short-high', title: 'Math proof step', position: 0, estimated_minutes: 30, mental_load: 'high' },
        { id: 'sub-warmup-3', title: 'Format doc', position: 1, estimated_minutes: 10 }
      ];
      const active3 = computeActiveSubtask(subtasksShortHighLoad);
      expect(active3.id).toBe('sub-short-high');
    });
  });

  describe('Canvas focused next-action pill rendering and Details Drawer actions', () => {
    beforeEach(() => {
      localStorage.setItem('polaris_user_settings', JSON.stringify({
        featureFlags: { auto_quadrant_suggest: false }
      }));
    });

    it('expanding a parent task with multiple subtasks renders ONLY 1 active child pill and the queued count button on canvas', async () => {
      dbTasks.push({
        id: 'parent-task-expand',
        user_id: mockUser.id,
        title: 'Complete Research Paper Submission',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'sub-step-1',
        parent_task_id: 'parent-task-expand',
        user_id: mockUser.id,
        title: 'Draft Abstract and Introduction',
        status: 'active',
        position: 0,
        estimated_minutes: 25
      });
      dbTasks.push({
        id: 'sub-step-2',
        parent_task_id: 'parent-task-expand',
        user_id: mockUser.id,
        title: 'Export KiCAD Schematics',
        status: 'active',
        position: 1,
        estimated_minutes: 30
      });
      dbTasks.push({
        id: 'sub-step-3',
        parent_task_id: 'parent-task-expand',
        user_id: mockUser.id,
        title: 'Upload Final PDF',
        status: 'active',
        position: 2,
        estimated_minutes: 10
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Complete Research Paper Submission')).toBeDefined();
      });

      // Find expand button for this parent task
      const expandBtn = screen.getByTitle('Toggle Subtasks');
      fireEvent.click(expandBtn);

      await waitFor(() => {
        // ONLY active subtask step 1 should be rendered
        expect(screen.getByText('Draft Abstract and Introduction')).toBeDefined();
        // Step 2 and Step 3 must NOT be rendered as individual pills on canvas
        expect(screen.queryByText('Export KiCAD Schematics')).toBeNull();
        expect(screen.queryByText('Upload Final PDF')).toBeNull();
        // Compact queued pill should be rendered
        expect(screen.getByText('+ 2 queued in Project Drawer')).toBeDefined();
      });
    });

    it('marking the active subtask done immediately surfaces the next one on canvas', async () => {
      dbTasks.push({
        id: 'parent-task-flow',
        user_id: mockUser.id,
        title: 'Hardware Build Sprint',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'flow-sub-1',
        parent_task_id: 'parent-task-flow',
        user_id: mockUser.id,
        title: 'Solder Microcontroller Headers',
        status: 'active',
        position: 0,
        estimated_minutes: 15
      });
      dbTasks.push({
        id: 'flow-sub-2',
        parent_task_id: 'parent-task-flow',
        user_id: mockUser.id,
        title: 'Flash Firmware Image',
        status: 'active',
        position: 1,
        estimated_minutes: 20
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Hardware Build Sprint')).toBeDefined();
      });

      // Expand parent task
      fireEvent.click(screen.getByTitle('Toggle Subtasks'));

      await waitFor(() => {
        expect(screen.getByText('Solder Microcontroller Headers')).toBeDefined();
      });

      // Click Mark Done check button on the active child node pill
      const subtaskCard = screen.getByText('Solder Microcontroller Headers').closest('div');
      const markDoneBtn = within(subtaskCard).getByTitle('Mark Done');
      fireEvent.click(markDoneBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'flow-sub-1' },
          { status: 'done' }
        );
      });

      // The next subtask (Flash Firmware Image) is immediately promoted and rendered
      await waitFor(() => {
        expect(screen.getByText('Flash Firmware Image')).toBeDefined();
        expect(screen.queryByText('Solder Microcontroller Headers')).toBeNull();
      });
    });

    it('highlights active subtask and updates status to in_progress when clicking Set as Next Action in Details drawer', async () => {
      dbTasks.push({
        id: 'parent-task-drawer',
        user_id: mockUser.id,
        title: 'Firmware Architecture Overhaul',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'drawer-sub-1',
        parent_task_id: 'parent-task-drawer',
        user_id: mockUser.id,
        title: 'Write Bootloader Stubs',
        status: 'active',
        position: 0
      });
      dbTasks.push({
        id: 'drawer-sub-2',
        parent_task_id: 'parent-task-drawer',
        user_id: mockUser.id,
        title: 'Implement SPI DMA Driver',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Firmware Architecture Overhaul')).toBeDefined();
      });

      // Click task to open Details drawer
      fireEvent.click(screen.getByText('Firmware Architecture Overhaul'));

      await waitFor(() => {
        expect(screen.getByText('Subtasks (0/2)')).toBeDefined();
        expect(screen.getByText('Next Action')).toBeDefined();
      });

      // Subtask 2 should have a 'Set as Next Action' button
      const setNextActionBtn = screen.getByRole('button', { name: /Set as Next Action/i });
      expect(setNextActionBtn).toBeDefined();

      // Click Set as Next Action on Subtask 2
      fireEvent.click(setNextActionBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'drawer-sub-2' },
          { status: 'in_progress' }
        );
      });
    });

    it('renders subtle urgent indicator when subtask is due within 48h', async () => {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      dbTasks.push({
        id: 'parent-urgent-step',
        user_id: mockUser.id,
        title: 'Conference Presentation Prep',
        status: 'active',
        quadrant: 'important_not_urgent'
      });
      dbTasks.push({
        id: 'urgent-child-1',
        parent_task_id: 'parent-urgent-step',
        user_id: mockUser.id,
        title: 'Upload Presentation Slides',
        status: 'active',
        deadline: tomorrow
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Conference Presentation Prep')).toBeDefined();
        const parentCard = screen.getByText('Conference Presentation Prep').closest('div');
        expect(within(parentCard).getByTestId('urgent-subtask-indicator')).toBeDefined();
      });
    });

    it('allows inline expanding all queued subtasks on canvas card and displays configure button with deadline badge', async () => {
      dbTasks.push({
        id: 'parent-task-expand-all',
        user_id: mockUser.id,
        title: 'Hardware Prototype Assembly',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'sub-expand-1',
        parent_task_id: 'parent-task-expand-all',
        user_id: mockUser.id,
        title: 'Assemble Power Supply',
        status: 'active',
        position: 0,
        estimated_minutes: 20,
        deadline: '2026-10-09'
      });
      dbTasks.push({
        id: 'sub-expand-2',
        parent_task_id: 'parent-task-expand-all',
        user_id: mockUser.id,
        title: 'Calibrate DAC Voltage',
        status: 'active',
        position: 1,
        estimated_minutes: 30,
        deadline: '2026-10-10'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Hardware Prototype Assembly')).toBeDefined();
      });

      // Expand subtasks
      fireEvent.click(screen.getByTitle('Toggle Subtasks'));

      await waitFor(() => {
        expect(screen.getByText('Assemble Power Supply')).toBeDefined();
        // The queued button "+ 1 queued in Project Drawer" should be visible
        expect(screen.getByText('+ 1 queued in Project Drawer')).toBeDefined();
      });

      // Click queued count button to expand all remaining subtasks inline
      const queuedBtn = screen.getByText('+ 1 queued in Project Drawer').closest('button');
      fireEvent.click(queuedBtn);

      await waitFor(() => {
        expect(screen.getByText('Calibrate DAC Voltage')).toBeDefined();
      });
      await waitFor(() => {
        expect(screen.getByText(/Collapse subtasks/i)).toBeDefined();
      });
    });

    it('allows drilling down to configure a subtask from Details drawer and navigating back to parent', async () => {
      dbTasks.push({
        id: 'parent-drill-task',
        user_id: mockUser.id,
        title: 'Master Application Portfolio Overhaul',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'sub-drill-1',
        parent_task_id: 'parent-drill-task',
        user_id: mockUser.id,
        title: 'Draft Industrial Design Layout',
        status: 'active',
        position: 0,
        deadline: '2026-10-09'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Master Application Portfolio Overhaul')).toBeDefined();
      });

      // Click parent task to open Details drawer
      fireEvent.click(screen.getByText('Master Application Portfolio Overhaul'));

      await waitFor(() => {
        expect(screen.getByText('Draft Industrial Design Layout')).toBeDefined();
      });

      // Click subtask title to drill down into its configuration
      fireEvent.click(screen.getByText('Draft Industrial Design Layout'));

      await waitFor(() => {
        // Drawer now shows subtask as selected, with Back to Parent button
        expect(screen.getByRole('button', { name: /Back to Parent/i })).toBeDefined();
      });

      // Click Back to Parent
      fireEvent.click(screen.getByRole('button', { name: /Back to Parent/i }));

      await waitFor(() => {
        // Returned to parent task in drawer
        expect(screen.getByText('Subtasks (0/1)')).toBeDefined();
      });
    });

    it('renders Move back to Q2? chip when auto_quadrant_suggest is ON, task is in Q1 without urgent subtask and deadline is far away', async () => {
      localStorage.setItem('polaris_user_settings', JSON.stringify({
        featureFlags: { auto_quadrant_suggest: true }
      }));

      const formatOffsetDate = (daysAhead) => {
        const d = new Date();
        d.setDate(d.getDate() + daysAhead);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      };

      dbTasks.push({
        id: 'parent-demote-task',
        user_id: mockUser.id,
        title: 'Long Term Infrastructure Upgrade',
        status: 'active',
        quadrant: 'urgent_important', // Currently Q1
        deadline: formatOffsetDate(30) // Far away
      });
      dbTasks.push({
        id: 'normal-child-1',
        parent_task_id: 'parent-demote-task',
        user_id: mockUser.id,
        title: 'Research Database Options',
        status: 'active',
        deadline: formatOffsetDate(20) // Far away
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Long Term Infrastructure Upgrade')).toBeDefined();
      });

      // Suggestion chip to move back to Q2 should be present
      const taskCard = screen.getByText('Long Term Infrastructure Upgrade').closest('div');
      const moveBackBtn = within(taskCard).getByRole('button', { name: /Move back to Q2\?/i });
      expect(moveBackBtn).toBeDefined();

      // Click to confirm move back to Q2
      fireEvent.click(moveBackBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-demote-task' },
          { quadrant: 'important_not_urgent' }
        );
      });
    });
  });

  describe('Subtask Matrix Reflection, Cascade and polaris-tasks-changed Event', () => {
    it('auto-completes parent task when all sibling subtasks become done', async () => {
      dbTasks.push({
        id: 'parent-cascade-task',
        user_id: mockUser.id,
        title: 'Complete Project Alpha',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'child-sub-1',
        parent_task_id: 'parent-cascade-task',
        user_id: mockUser.id,
        title: 'Alpha Part 1',
        status: 'done',
        position: 0
      });
      dbTasks.push({
        id: 'child-sub-2',
        parent_task_id: 'parent-cascade-task',
        user_id: mockUser.id,
        title: 'Alpha Part 2',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Complete Project Alpha')).toBeDefined();
      });

      // Select parent task to open Details drawer
      fireEvent.click(screen.getByText('Complete Project Alpha'));

      await waitFor(() => {
        expect(screen.getByText('Alpha Part 2')).toBeDefined();
      });

      // Click toggle check on Alpha Part 2
      const part2Card = screen.getByText('Alpha Part 2').closest('.group');
      const toggleCheckBtn = within(part2Card).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(toggleCheckBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'child-sub-2' },
          { status: 'done' }
        );
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-cascade-task' },
          { status: 'done' }
        );
      });
    });

    it('reverts parent task from done to active when an unchecked subtask changes from done to active', async () => {
      dbTasks.push({
        id: 'parent-done-task',
        user_id: mockUser.id,
        title: 'Completed Parent Task',
        status: 'done',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'done-sub-1',
        parent_task_id: 'parent-done-task',
        user_id: mockUser.id,
        title: 'Finished Subtask 1',
        status: 'done',
        position: 0
      });

      render(<MatrixCanvasView />);

      // Switch to completed tab in brain dump to see completed task details
      const completedTabBtn = screen.getByTitle(/Completed/i);
      fireEvent.click(completedTabBtn);

      await waitFor(() => {
        expect(screen.getByText('Completed Parent Task')).toBeDefined();
      });

      // Click to view details
      fireEvent.click(screen.getByText('Completed Parent Task'));

      await waitFor(() => {
        expect(screen.getByText('Finished Subtask 1')).toBeDefined();
      });

      // Uncheck Finished Subtask 1
      const subCard = screen.getByText('Finished Subtask 1').closest('.group');
      const uncheckBtn = within(subCard).getByRole('button', { name: /Mark incomplete/i });
      fireEvent.click(uncheckBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'done-sub-1' },
          { status: 'active' }
        );
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-done-task' },
          { status: 'active' }
        );
      });
    });

    it('cascades done status to all child subtasks when root parent task is marked done directly', async () => {
      dbTasks.push({
        id: 'root-parent-direct',
        user_id: mockUser.id,
        title: 'Direct Root Task',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'root-child-1',
        parent_task_id: 'root-parent-direct',
        user_id: mockUser.id,
        title: 'Child Subtask A',
        status: 'active',
        position: 0
      });
      dbTasks.push({
        id: 'root-child-2',
        parent_task_id: 'root-parent-direct',
        user_id: mockUser.id,
        title: 'Child Subtask B',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Direct Root Task')).toBeDefined();
      });

      // Mark parent task done on canvas
      const parentCard = screen.getByText('Direct Root Task').closest('.group');
      const markDoneBtn = within(parentCard).getByTitle('Mark Done');
      fireEvent.click(markDoneBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'root-parent-direct' },
          { status: 'done' }
        );
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'root-child-1' },
          { status: 'done' }
        );
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'root-child-2' },
          { status: 'done' }
        );
      });
    });

    it('automatically refreshes task list when polaris-tasks-changed window event fires', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      // Add task to dbTasks in background
      dbTasks.push({
        id: 'task-external-event',
        user_id: mockUser.id,
        title: 'External Focus Task Added',
        status: 'active',
        quadrant: 'urgent_important'
      });

      // Dispatch event
      window.dispatchEvent(new CustomEvent('polaris-tasks-changed', {
        detail: { table: 'tasks', operation: 'insert' }
      }));

      await waitFor(() => {
        expect(screen.getByText('External Focus Task Added')).toBeDefined();
      });
    });
  });

  describe('Subtask prioritization and deterministic ordering (Canvas and Drawer alignment)', () => {
    it('sortSubtasks orders subtasks by position asc, created_at asc, and id', () => {
      const unsorted = [
        { id: 'c', position: 2, created_at: '2026-09-02' },
        { id: 'a', position: 0, created_at: '2026-09-01' },
        { id: 'b', position: 1, created_at: '2026-09-03' }
      ];
      const sorted = sortSubtasks(unsorted);
      expect(sorted.map(s => s.id)).toEqual(['a', 'b', 'c']);
    });

    it('computeActiveSubtask strictly prioritizes in_progress status over priority high regardless of array order', () => {
      // High priority subtask comes first in array, but in_progress was selected as Next Action
      const subtasks = [
        { id: 'sub-high', title: 'Edit for flow, formatting', priority: 'high', status: 'active', position: 0 },
        { id: 'sub-prog', title: 'Synthesis: Upload thematic batches', priority: 'normal', status: 'in_progress', position: 1 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active?.id).toBe('sub-prog');
      expect(active?.title).toBe('Synthesis: Upload thematic batches');
    });

    it('computeActiveSubtask falls back to priority high when no subtask is in_progress', () => {
      const subtasks = [
        { id: 'sub-1', title: 'Subtask 1', priority: 'normal', status: 'active', position: 0 },
        { id: 'sub-2', title: 'Subtask 2', priority: 'high', status: 'active', position: 1 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active?.id).toBe('sub-2');
    });

    it('computeActiveSubtask falls back to first incomplete subtask in deterministic sort order', () => {
      const subtasks = [
        { id: 'sub-2', title: 'Second Step', priority: 'normal', status: 'active', position: 1 },
        { id: 'sub-1', title: 'First Step', priority: 'normal', status: 'active', position: 0 },
        { id: 'sub-done', title: 'Done Step', priority: 'normal', status: 'done', position: -1 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active?.id).toBe('sub-1');
    });

    it('computeActiveSubtask prioritizes in_progress over smaller estimate within Tier 1 (deadline <= 48h)', () => {
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      const deadlineStr = tomorrow.toISOString().split('T')[0];

      const subtasks = [
        { id: 'sub-fast', title: 'Quick urgent check', deadline: deadlineStr, time_estimate_minutes: 5, status: 'active', position: 0 },
        { id: 'sub-in-progress', title: 'Current urgent work', deadline: deadlineStr, time_estimate_minutes: 60, status: 'in_progress', position: 1 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active?.id).toBe('sub-in-progress');
      expect(active?.title).toBe('Current urgent work');
    });

    it('computeActiveSubtask falls back to lowest time estimate when no urgent subtask is in_progress', () => {
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      const deadlineStr = tomorrow.toISOString().split('T')[0];

      const subtasks = [
        { id: 'sub-long', title: 'Long urgent work', deadline: deadlineStr, time_estimate_minutes: 60, status: 'active', position: 0 },
        { id: 'sub-short', title: 'Short urgent work', deadline: deadlineStr, time_estimate_minutes: 10, status: 'active', position: 1 }
      ];

      const active = computeActiveSubtask(subtasks);
      expect(active?.id).toBe('sub-short');
    });

    it('computeActiveSubtask returns null if all subtasks are done', () => {
      const subtasks = [
        { id: 'sub-1', status: 'done' },
        { id: 'sub-2', status: 'done' }
      ];

      expect(computeActiveSubtask(subtasks)).toBeNull();
    });
  });

  describe('Upkeep Category and Collapsible Filter Toolbar', () => {
    it('renders Upkeep option in Category select menu in Task Details drawer', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      // Select task to open details
      fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

      await waitFor(() => {
        expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
      });

      const upkeepOption = screen.getByRole('option', { name: 'Upkeep' });
      expect(upkeepOption).toBeDefined();

      const categorySelect = screen.getByText('Category').closest('div').querySelector('select');
      fireEvent.change(categorySelect, { target: { value: 'upkeep' } });

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith('tasks', { id: 'task-1' }, { category: 'upkeep' });
      });
    });

    it('displays Wrench icon for upkeep category tasks on canvas', async () => {
      dbTasks.push({
        id: 'task-upkeep-1',
        user_id: mockUser.id,
        title: 'Fix kitchen sink faucet',
        status: 'active',
        quadrant: 'urgent_important',
        category: 'upkeep',
        deadline: '2026-09-30'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Fix kitchen sink faucet')).toBeDefined();
      });

      const upkeepIcons = screen.getAllByTitle('Upkeep');
      expect(upkeepIcons.length).toBeGreaterThanOrEqual(1);
    });

    it('collapses and expands filter toolbar via chevron button', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByTitle('Collapse Filters')).toBeDefined();
      });

      // Click collapse button
      const collapseBtn = screen.getByTitle('Collapse Filters');
      fireEvent.click(collapseBtn);

      await waitFor(() => {
        expect(screen.getByTitle('Expand Filters')).toBeDefined();
      });

      // Click expand button
      const expandBtn = screen.getByTitle('Expand Filters');
      fireEvent.click(expandBtn);

      await waitFor(() => {
        expect(screen.getByTitle('Collapse Filters')).toBeDefined();
      });
    });

    it('navigates to task details drawer on nav-task-details window event', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      // Dispatch nav-task-details event
      window.dispatchEvent(new CustomEvent('nav-task-details', { detail: { taskId: 'task-1' } }));

      await waitFor(() => {
        expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
      });
    });

    it('navigates to task details drawer on mount if polaris_pending_nav_task_id is present in sessionStorage', async () => {
      sessionStorage.setItem('polaris_pending_nav_task_id', 'task-1');

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByDisplayValue('Deploy Polaris Alpha')).toBeDefined();
      });

      expect(sessionStorage.getItem('polaris_pending_nav_task_id')).toBeNull();
    });

    it('displays active dot on collapsed filter toolbar button when a category filter is active', async () => {
      localStorage.setItem('polaris_matrix_filters_expanded', 'false');
      localStorage.setItem('polaris_matrix_hide_upkeep', 'true');

      render(<MatrixCanvasView />);

      await waitFor(() => {
        const expandBtn = screen.getByTitle('Expand Filters');
        expect(expandBtn).toBeDefined();
        const dot = expandBtn.querySelector('.bg-pulsar');
        expect(dot).toBeDefined();
      });

      localStorage.removeItem('polaris_matrix_filters_expanded');
      localStorage.removeItem('polaris_matrix_hide_upkeep');
    });

    it('auto-expands parent task card on canvas when navigating to a child subtask', async () => {
      const parentId = 'parent-project-1';
      const childId = 'child-sub-1';
      dbTasks.push(
        {
          id: parentId,
          user_id: mockUser.id,
          title: 'Parent Master Project',
          status: 'active',
          quadrant: 'urgent_important',
          category: 'work'
        },
        {
          id: childId,
          user_id: mockUser.id,
          title: 'Configured Child Action',
          parent_task_id: parentId,
          status: 'active',
          quadrant: 'urgent_important',
          category: 'work'
        }
      );

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Parent Master Project')).toBeDefined();
      });

      // Dispatch nav-task-details for child subtask
      window.dispatchEvent(new CustomEvent('nav-task-details', { detail: { taskId: childId } }));

      await waitFor(() => {
        expect(screen.getByDisplayValue('Configured Child Action')).toBeDefined();
      });
    });

    it('excludes tasks with category habits from brain dump backlog and matrix canvas', async () => {
      const habitTaskId = 'task-habit-reading';
      dbTasks.push({
        id: habitTaskId,
        user_id: mockUser.id,
        title: 'Read 10 pages a day',
        status: 'active',
        quadrant: null,
        category: 'habits',
        notes: null
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Review EE lecture slides')).toBeDefined();
      });

      // Verify habit task never leaks into the Brain Dump backlog tray or canvas
      expect(screen.queryByText('Read 10 pages a day')).toBeNull();
    });
  });

  describe('Task Parking, Deadline Source and Completion Popup UI', () => {
    it('parks task via button next to Delete, setting status to parked and quadrant to null', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      // Open task details
      fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Park Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Park Task/i }));

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'task-1' },
          { status: 'parked', quadrant: null }
        );
      });
    });

    it('hides Park/Unpark button when viewing a child subtask in details', async () => {
      dbTasks.push({
        id: 'parent-nested',
        user_id: mockUser.id,
        title: 'Hardware Project',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'child-nested-1',
        parent_task_id: 'parent-nested',
        user_id: mockUser.id,
        title: 'Soldering Step',
        status: 'active',
        position: 0
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Hardware Project')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Hardware Project'));

      await waitFor(() => {
        expect(screen.getByText('Soldering Step')).toBeDefined();
      });

      // Drill down into child subtask
      fireEvent.click(screen.getByText('Soldering Step'));

      await waitFor(() => {
        expect(screen.getByDisplayValue('Soldering Step')).toBeDefined();
      });

      // Park/Unpark button must be hidden on child subtasks
      expect(screen.queryByRole('button', { name: /Park Task/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Unpark Task/i })).toBeNull();
    });

    it('selects Parked from status dropdown and clears quadrant', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

      const statusSection = screen.getByText('Status').closest('div');
      const statusButton = within(statusSection).getByRole('button');
      fireEvent.click(statusButton);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Parked/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Parked/i }));

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'task-1' },
          { status: 'parked', quadrant: null }
        );
      });
    });

    it('renders PARKED badge in backlog for parked tasks', async () => {
      dbTasks.push({
        id: 'parked-task-item',
        user_id: mockUser.id,
        title: 'Archived Idea On Hold',
        status: 'parked',
        quadrant: null,
        category: 'normal'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Archived Idea On Hold')).toBeDefined();
      });

      expect(screen.getByText('PARKED')).toBeDefined();
    });

    it('unparks task via standalone unpark date picker modal with deadline_source manual', async () => {
      dbTasks.push({
        id: 'parked-to-unpark',
        user_id: mockUser.id,
        title: 'Reactivate Project',
        status: 'parked',
        quadrant: null,
        category: 'normal'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Reactivate Project')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Reactivate Project'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Unpark Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Unpark Task/i }));

      // Modal should appear
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Unpark Task/i })).toBeDefined();
      });

      // Quick chip: Tomorrow
      const tomorrowBtn = screen.getByRole('button', { name: /Tomorrow/i });
      fireEvent.click(tomorrowBtn);

      const submitBtn = screen.getByRole('button', { name: /Unpark & Schedule/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parked-to-unpark' },
          expect.objectContaining({
            status: 'inbox',
            deadline_source: 'manual',
            quadrant: null
          })
        );
      });
    });

    it('editing deadline in details writes deadline_source manual', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Deploy Polaris Alpha'));

      await waitFor(() => {
        expect(screen.getByDisplayValue('2026-09-30')).toBeDefined();
      });

      const deadlineInput = screen.getByDisplayValue('2026-09-30');
      fireEvent.change(deadlineInput, { target: { value: '2026-11-25' } });
      fireEvent.blur(deadlineInput);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'task-1' },
          { deadline: '2026-11-25', deadline_source: 'manual' }
        );
      });
    });

    it('completing last child subtask triggers completion popup and displays persistent ALL DONE marker', async () => {
      dbTasks.push({
        id: 'parent-project-all-done',
        user_id: mockUser.id,
        title: 'Robotics Sprint',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'robot-sub-1',
        parent_task_id: 'parent-project-all-done',
        user_id: mockUser.id,
        title: 'Step 1: Motor Mount',
        status: 'done',
        position: 0
      });
      dbTasks.push({
        id: 'robot-sub-2',
        parent_task_id: 'parent-project-all-done',
        user_id: mockUser.id,
        title: 'Step 2: Wiring Harness',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Robotics Sprint')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Robotics Sprint'));

      await waitFor(() => {
        expect(screen.getByText('Step 2: Wiring Harness')).toBeDefined();
      });

      // Mark the 2nd (and final) subtask done
      const step2Card = screen.getByText('Step 2: Wiring Harness').closest('.group');
      const checkBtn = within(step2Card).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(checkBtn);

      // Last child completion popup must appear
      await waitFor(() => {
        expect(screen.getByText('All Subtasks Completed!')).toBeDefined();
      });

      // Persistent ALL DONE marker is visible
      expect(screen.getAllByText('ALL DONE').length).toBeGreaterThan(0);

      // Click "Keep Parent Active" in popup
      const keepActiveBtn = screen.getByRole('button', { name: /Keep Parent Active/i });
      fireEvent.click(keepActiveBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-project-all-done' },
          { status: 'active' }
        );
      });

      // ALL DONE marker remains persistent
      expect(screen.getAllByText('ALL DONE').length).toBeGreaterThan(0);
    });

    it('triggers last child popup and marks parent complete when remaining siblings are archived', async () => {
      dbTasks.push({
        id: 'parent-with-archived-sibling',
        user_id: mockUser.id,
        title: 'Power Electronics Prototype',
        status: 'active',
        quadrant: 'urgent_important'
      });
      dbTasks.push({
        id: 'proto-sub-archived',
        parent_task_id: 'parent-with-archived-sibling',
        user_id: mockUser.id,
        title: 'Deprecated PCB Revision',
        status: 'archived',
        position: 0
      });
      dbTasks.push({
        id: 'proto-sub-active',
        parent_task_id: 'parent-with-archived-sibling',
        user_id: mockUser.id,
        title: 'Active Assembly Step',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Power Electronics Prototype')).toBeDefined();
      });

      // Canvas card should show 0/1 instead of 0/2 because archived task is excluded
      expect(screen.getByText('0/1')).toBeDefined();

      fireEvent.click(screen.getByText('Power Electronics Prototype'));

      await waitFor(() => {
        expect(screen.getByText('Active Assembly Step')).toBeDefined();
      });

      const subCard = screen.getByText('Active Assembly Step').closest('.group');
      const checkBtn = within(subCard).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(checkBtn);

      // Popup triggers even though one sibling is archived
      await waitFor(() => {
        expect(screen.getByText('All Subtasks Completed!')).toBeDefined();
      });

      expect(screen.getAllByText('ALL DONE').length).toBeGreaterThan(0);
    });

    it('retains unassigned polaris, reminder, and upkeep tasks in brain dump tray regardless of presentation filters', async () => {
      dbTasks.push({
        id: 'unassigned-polaris-item',
        user_id: mockUser.id,
        title: 'Refactor Polaris Logger',
        category: 'polaris',
        status: 'inbox',
        quadrant: null
      });
      dbTasks.push({
        id: 'unassigned-upkeep-item',
        user_id: mockUser.id,
        title: 'Sort workshop bench',
        category: 'upkeep',
        status: 'inbox',
        quadrant: null
      });
      dbTasks.push({
        id: 'unassigned-reminder-item',
        user_id: mockUser.id,
        title: 'Pay hostel mess fee',
        category: 'reminders',
        status: 'inbox',
        quadrant: null
      });

      render(<MatrixCanvasView />);

      // Both should appear in backlog tray (brain dump)
      await waitFor(() => {
        expect(screen.getByText('Refactor Polaris Logger')).toBeDefined();
        expect(screen.getByText('Sort workshop bench')).toBeDefined();
        expect(screen.getByText('Pay hostel mess fee')).toBeDefined();
      });
    });

    it('cascades park on parent task: unfinished children follow to parked, auto deadlines cleared, manual deadlines kept, parent deadline kept', async () => {
      dbTasks.push({
        id: 'parent-cascade-1',
        user_id: mockUser.id,
        title: 'Hardware Sensor Array',
        status: 'active',
        quadrant: 'urgent_important',
        deadline: '2026-12-15',
        deadline_source: 'manual'
      });
      dbTasks.push({
        id: 'child-auto-deadline',
        parent_task_id: 'parent-cascade-1',
        user_id: mockUser.id,
        title: 'Auto Deadline Calibration',
        status: 'active',
        deadline: '2026-12-15',
        deadline_source: 'auto',
        position: 0
      });
      dbTasks.push({
        id: 'child-manual-deadline',
        parent_task_id: 'parent-cascade-1',
        user_id: mockUser.id,
        title: 'Manual Pinout Wiring',
        status: 'in_progress',
        deadline: '2026-11-20',
        deadline_source: 'manual',
        position: 1
      });
      dbTasks.push({
        id: 'child-already-done',
        parent_task_id: 'parent-cascade-1',
        user_id: mockUser.id,
        title: 'Schematic Review',
        status: 'done',
        deadline: '2026-11-05',
        deadline_source: 'manual',
        position: 2
      });
      dbTasks.push({
        id: 'child-already-archived',
        parent_task_id: 'parent-cascade-1',
        user_id: mockUser.id,
        title: 'Deprecated Power Header',
        status: 'archived',
        deadline: '2026-10-10',
        deadline_source: 'auto',
        position: 3
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Hardware Sensor Array')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Hardware Sensor Array'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Park Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Park Task/i }));

      await waitFor(() => {
        // Parent task updated to parked and quadrant null (retaining deadline)
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-cascade-1' },
          { status: 'parked', quadrant: null }
        );

        // Child with deadline_source === 'auto' cleared to null with manual source
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'child-auto-deadline' },
          { status: 'parked', quadrant: null, deadline: null, deadline_source: 'manual' }
        );

        // Child with deadline_source === 'manual' keeps its deadline untouched
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'child-manual-deadline' },
          { status: 'parked', quadrant: null }
        );

        // Done child must NOT be touched
        expect(offlineApi.offlineUpdate).not.toHaveBeenCalledWith(
          'tasks',
          { id: 'child-already-done' },
          expect.anything()
        );

        // Archived child must NOT be touched
        expect(offlineApi.offlineUpdate).not.toHaveBeenCalledWith(
          'tasks',
          { id: 'child-already-archived' },
          expect.anything()
        );
      });
    });

    it('unparks parent task and its unfinished children immediately to inbox without opening date picker', async () => {
      dbTasks.push({
        id: 'parent-parked-unpark',
        user_id: mockUser.id,
        title: 'Solar Converter Sprint',
        status: 'parked',
        quadrant: null
      });
      dbTasks.push({
        id: 'child-parked-1',
        parent_task_id: 'parent-parked-unpark',
        user_id: mockUser.id,
        title: 'PCB Thermal Analysis',
        status: 'parked',
        quadrant: null,
        position: 0
      });
      dbTasks.push({
        id: 'child-done-1',
        parent_task_id: 'parent-parked-unpark',
        user_id: mockUser.id,
        title: 'Component Sourcing',
        status: 'done',
        quadrant: null,
        position: 1
      });
      dbTasks.push({
        id: 'child-archived-1',
        parent_task_id: 'parent-parked-unpark',
        user_id: mockUser.id,
        title: 'Deprecated Spec Review',
        status: 'archived',
        quadrant: null,
        position: 2
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Solar Converter Sprint')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Solar Converter Sprint'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Unpark Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Unpark Task/i }));

      // Date picker modal must NOT open
      expect(screen.queryByRole('heading', { name: /Unpark Task/i })).toBeNull();

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parent-parked-unpark' },
          { status: 'active', quadrant: 'important_not_urgent' }
        );
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'child-parked-1' },
          { status: 'inbox', quadrant: null }
        );
        expect(offlineApi.offlineUpdate).not.toHaveBeenCalledWith(
          'tasks',
          { id: 'child-done-1' },
          expect.anything()
        );
        expect(offlineApi.offlineUpdate).not.toHaveBeenCalledWith(
          'tasks',
          { id: 'child-archived-1' },
          expect.anything()
        );
      });
    });

    it('unparks standalone task with No date button setting deadline to null', async () => {
      dbTasks.push({
        id: 'standalone-to-unpark-nodate',
        user_id: mockUser.id,
        title: 'Standalone Backlog Idea',
        status: 'parked',
        quadrant: null,
        category: 'normal'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Standalone Backlog Idea')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Standalone Backlog Idea'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Unpark Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Unpark Task/i }));

      // Modal must appear for standalone task
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Unpark Task/i })).toBeDefined();
      });

      // Click "No date" button
      const noDateBtn = screen.getByRole('button', { name: /No date/i });
      fireEvent.click(noDateBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'standalone-to-unpark-nodate' },
          {
            status: 'inbox',
            deadline: null,
            deadline_source: 'manual',
            quadrant: null
          }
        );
      });

      // Modal is closed
      expect(screen.queryByRole('heading', { name: /Unpark Task/i })).toBeNull();
    });

    it('offers Keep parked, Complete parent, and Unpark options when completing last child of a parked parent', async () => {
      dbTasks.push({
        id: 'parked-parent-finish',
        user_id: mockUser.id,
        title: 'Parked Master Thesis',
        status: 'parked',
        quadrant: null
      });
      dbTasks.push({
        id: 'thesis-sub-1',
        parent_task_id: 'parked-parent-finish',
        user_id: mockUser.id,
        title: 'Introduction Draft',
        status: 'done',
        position: 0
      });
      dbTasks.push({
        id: 'thesis-sub-2',
        parent_task_id: 'parked-parent-finish',
        user_id: mockUser.id,
        title: 'Final Conclusion Review',
        status: 'active',
        position: 1
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Parked Master Thesis')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Parked Master Thesis'));

      await waitFor(() => {
        expect(screen.getByText('Final Conclusion Review')).toBeDefined();
      });

      // Mark the 2nd (final) subtask done
      const stepCard = screen.getByText('Final Conclusion Review').closest('.group');
      const checkBtn = within(stepCard).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(checkBtn);

      // Popup appears with parked parent specific options
      await waitFor(() => {
        expect(screen.getByText('All Subtasks Completed!')).toBeDefined();
        expect(screen.getByText('Parent project is currently parked.')).toBeDefined();
        expect(screen.getByRole('button', { name: /Keep parked/i })).toBeDefined();
        expect(screen.getByRole('button', { name: /Complete parent/i })).toBeDefined();
        expect(screen.getByRole('button', { name: /^Unpark$/i })).toBeDefined();
      });

      // Persistent ALL DONE marker is visible
      expect(screen.getAllByText('ALL DONE').length).toBeGreaterThan(0);

      // Click "Complete parent"
      const completeParentBtn = screen.getByRole('button', { name: /Complete parent/i });
      fireEvent.click(completeParentBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parked-parent-finish' },
          { status: 'done' }
        );
      });
    });

    it('handles Keep parked and Unpark actions when completing last child of a parked parent', async () => {
      // 1. Test "Keep parked" option
      dbTasks.push({
        id: 'parked-parent-keep',
        user_id: mockUser.id,
        title: 'Hardware Research Paper',
        status: 'parked',
        quadrant: null
      });
      dbTasks.push({
        id: 'paper-sub-1',
        parent_task_id: 'parked-parent-keep',
        user_id: mockUser.id,
        title: 'Review References',
        status: 'active',
        position: 0
      });

      const { unmount } = render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Hardware Research Paper')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Hardware Research Paper'));

      await waitFor(() => {
        expect(screen.getByText('Review References')).toBeDefined();
      });

      const subCard = screen.getByText('Review References').closest('.group');
      const checkBtn = within(subCard).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(checkBtn);

      await waitFor(() => {
        expect(screen.getByText('All Subtasks Completed!')).toBeDefined();
      });

      const keepParkedBtn = screen.getByRole('button', { name: /Keep parked/i });
      fireEvent.click(keepParkedBtn);

      // Popup closed
      expect(screen.queryByText('All Subtasks Completed!')).toBeNull();
      // Parent was NOT marked done
      expect(offlineApi.offlineUpdate).not.toHaveBeenCalledWith(
        'tasks',
        { id: 'parked-parent-keep' },
        { status: 'done' }
      );
      // Persistent ALL DONE marker is still present
      expect(screen.getAllByText('ALL DONE').length).toBeGreaterThan(0);

      unmount();

      // 2. Test "Unpark" option in popup
      dbTasks.push({
        id: 'parked-parent-unpark-choice',
        user_id: mockUser.id,
        title: 'Thesis Manuscript Submission',
        status: 'parked',
        quadrant: null
      });
      dbTasks.push({
        id: 'thesis-final-sub',
        parent_task_id: 'parked-parent-unpark-choice',
        user_id: mockUser.id,
        title: 'Supervisor Approval',
        status: 'active',
        position: 0
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Thesis Manuscript Submission')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Thesis Manuscript Submission'));

      await waitFor(() => {
        expect(screen.getByText('Supervisor Approval')).toBeDefined();
      });

      const finalCard = screen.getByText('Supervisor Approval').closest('.group');
      const finalCheck = within(finalCard).getByRole('button', { name: /Mark complete/i });
      fireEvent.click(finalCheck);

      await waitFor(() => {
        expect(screen.getByText('All Subtasks Completed!')).toBeDefined();
      });

      const unparkBtn = screen.getByRole('button', { name: /^Unpark$/i });
      fireEvent.click(unparkBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parked-parent-unpark-choice' },
          { status: 'active', quadrant: 'important_not_urgent' }
        );
      });
    });

    it('unparks parked task directly from Backlog tray card', async () => {
      dbTasks.push({
        id: 'parked-tray-task',
        user_id: mockUser.id,
        title: 'Shelved Circuit Simulation',
        status: 'parked',
        quadrant: null
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Shelved Circuit Simulation')).toBeDefined();
      });

      const taskCard = screen.getByText('Shelved Circuit Simulation').closest('.group');
      const unparkBtn = within(taskCard).getByRole('button', { name: /^Unpark$/i });
      fireEvent.click(unparkBtn);

      // Standalone modal opens
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Unpark Task/i })).toBeDefined();
      });

      const noDateBtn = screen.getByRole('button', { name: /No date/i });
      fireEvent.click(noDateBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parked-tray-task' },
          {
            status: 'inbox',
            deadline: null,
            deadline_source: 'manual',
            quadrant: null
          }
        );
      });
    });

    it('unparks standalone task with existing future deadline via Status dropdown opening date picker modal', async () => {
      dbTasks.push({
        id: 'parked-with-future-dl',
        user_id: mockUser.id,
        title: 'Autonomous Drone Flight Test',
        status: 'parked',
        quadrant: null,
        deadline: '2026-12-30',
        deadline_source: 'manual'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Autonomous Drone Flight Test')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Autonomous Drone Flight Test'));

      const statusSection = screen.getByText('Status').closest('div');
      const statusButton = within(statusSection).getByRole('button');
      fireEvent.click(statusButton);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Active/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Active/i }));

      // Date picker modal opens despite future deadline
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Unpark Task/i })).toBeDefined();
      });

      const noDateBtn = screen.getByRole('button', { name: /No date/i });
      fireEvent.click(noDateBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'parked-with-future-dl' },
          {
            status: 'inbox',
            deadline: null,
            deadline_source: 'manual',
            quadrant: null
          }
        );
      });
    });

    it('groups parked tasks in a collapsible section with item count badge and toggle in backlog tray', async () => {
      dbTasks.push({
        id: 'active-item-tray',
        user_id: mockUser.id,
        title: 'Active Immediate Work',
        status: 'inbox',
        quadrant: null
      });
      dbTasks.push({
        id: 'parked-item-tray-1',
        user_id: mockUser.id,
        title: 'On-Hold Long Term Strategy',
        status: 'parked',
        quadrant: null
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Active Immediate Work')).toBeDefined();
        expect(screen.getByText('Parked Tasks')).toBeDefined();
        expect(screen.getByText('On-Hold Long Term Strategy')).toBeDefined();
      });

      // Toggle parked section collapsed
      const toggleParkedBtn = screen.getByRole('button', { name: /Parked Tasks/i });
      fireEvent.click(toggleParkedBtn);

      // Parked item should be hidden
      expect(screen.queryByText('On-Hold Long Term Strategy')).toBeNull();

      // Active item remains visible
      expect(screen.getByText('Active Immediate Work')).toBeDefined();

      // Toggle back expanded
      fireEvent.click(toggleParkedBtn);
      expect(screen.getByText('On-Hold Long Term Strategy')).toBeDefined();
    });
  });
  describe('Dedicated Parked Filter, Sidebar Tabs and 1-Click Pause UI', () => {
    it('switches to Tasks tab and renders active tasks grouped by quadrant', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Deploy Polaris Alpha')).toBeDefined();
      });

      // Click Tasks tab in sidebar tablist
      const tasksTab = screen.getByRole('tab', { name: /Tasks/i });
      fireEvent.click(tasksTab);

      // Verify quadrant sections exist
      await waitFor(() => {
        expect(screen.getAllByText('Urgent & Important').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Important, Not Urgent').length).toBeGreaterThan(0);
      });

      // Verify deployed task card renders inside Tasks tab
      expect(screen.getAllByText('Deploy Polaris Alpha').length).toBeGreaterThan(0);
    });

    it('switches to Parked tab and renders all parked tasks across quadrants and backlog', async () => {
      dbTasks.push({
        id: 'parked-standalone-tab',
        user_id: mockUser.id,
        title: 'Future Robotics Experiment',
        status: 'parked',
        quadrant: null,
        category: 'normal'
      });
      dbTasks.push({
        id: 'parked-quadrant-tab',
        user_id: mockUser.id,
        title: 'Parked Solar Simulation',
        status: 'parked',
        quadrant: 'important_not_urgent',
        category: 'academic'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i })).toBeDefined();
      });

      // Switch to Parked tab
      const parkedTab = screen.getByRole('tab', { name: /Parked/i });
      fireEvent.click(parkedTab);

      await waitFor(() => {
        expect(screen.getByText('Future Robotics Experiment')).toBeDefined();
        expect(screen.getByText('Parked Solar Simulation')).toBeDefined();
      });
    });

    it('1-clicks Pause button on active task card to directly park it', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByText('Review EE lecture slides')).toBeDefined();
      });

      // Find the pause park button for 'Review EE lecture slides' in the Backlog
      const pauseBtn = screen.getByRole('button', { name: /Park "Review EE lecture slides"/i });
      fireEvent.click(pauseBtn);

      await waitFor(() => {
        expect(offlineApi.offlineUpdate).toHaveBeenCalledWith(
          'tasks',
          { id: 'task-2' },
          expect.objectContaining({ status: 'parked', quadrant: null })
        );
      });
    });

    it('toggles canvas toolbar Pause filter button and persists to localStorage', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Show paused tasks on canvas/i })).toBeDefined();
      });

      const filterBtn = screen.getByRole('button', { name: /Show paused tasks on canvas/i });
      fireEvent.click(filterBtn);

      expect(localStorage.getItem('polaris_matrix_show_parked')).toBe('true');
      expect(screen.getByRole('button', { name: /Hide paused tasks on canvas/i })).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: /Hide paused tasks on canvas/i }));
      expect(localStorage.getItem('polaris_matrix_show_parked')).toBe('false');
    });

    it('navigates from Parked tab into Details and clicking Back returns to Parked tab', async () => {
      dbTasks.push({
        id: 'parked-nav-task',
        user_id: mockUser.id,
        title: 'Deep Learning Exploration',
        status: 'parked',
        quadrant: null
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i })).toBeDefined();
      });

      // Switch to Parked tab
      fireEvent.click(screen.getByRole('tab', { name: /Parked/i }));

      await waitFor(() => {
        expect(screen.getByText('Deep Learning Exploration')).toBeDefined();
      });

      // Click task to open Details drawer
      fireEvent.click(screen.getByText('Deep Learning Exploration'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Back to previous view/i })).toBeDefined();
        expect(screen.getByDisplayValue('Deep Learning Exploration')).toBeDefined();
      });

      // Click Back button
      fireEvent.click(screen.getByRole('button', { name: /Back to previous view/i }));

      // Should be back on Parked tab
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i }).getAttribute('aria-selected')).toBe('true');
      });
    });

    it('renders subtask progress and mental load badge for parent tasks in Parked tab', async () => {
      dbTasks.push({
        id: 'parked-parent-meta',
        user_id: mockUser.id,
        title: 'Robotics Kinematics Suite',
        status: 'parked',
        quadrant: null,
        mental_load: 'high'
      });
      dbTasks.push({
        id: 'parked-child-meta-1',
        parent_task_id: 'parked-parent-meta',
        user_id: mockUser.id,
        title: 'Forward Kinematics Derivation',
        status: 'done'
      });
      dbTasks.push({
        id: 'parked-child-meta-2',
        parent_task_id: 'parked-parent-meta',
        user_id: mockUser.id,
        title: 'Inverse Kinematics Solver',
        status: 'parked'
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('tab', { name: /Parked/i }));

      await waitFor(() => {
        expect(screen.getByText('Robotics Kinematics Suite')).toBeDefined();
      });

      // Verify mental load and subtask stats render on the card in Parked tab
      expect(screen.getByText(/HIGH LOAD/i)).toBeDefined();
      expect(screen.getByText(/1\/2/)).toBeDefined();
    });

    it('returns to Parked tab when deleting a task from Details drawer', async () => {
      const originalConfirm = window.confirm;
      window.confirm = () => true;

      dbTasks.push({
        id: 'parked-delete-task',
        user_id: mockUser.id,
        title: 'Temporary Research Topic',
        status: 'parked',
        quadrant: null
      });

      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('tab', { name: /Parked/i }));

      await waitFor(() => {
        expect(screen.getByText('Temporary Research Topic')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Temporary Research Topic'));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Delete Task/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Delete Task/i }));

      // Should return to Parked tab
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Parked/i }).getAttribute('aria-selected')).toBe('true');
      });

      window.confirm = originalConfirm;
    });

    it('maintains stable Backlog tab count badge while searching', async () => {
      render(<MatrixCanvasView />);

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Backlog/i })).toBeDefined();
      });

      const backlogTab = screen.getByRole('tab', { name: /Backlog/i });
      const initialBadgeText = backlogTab.textContent;

      // Type search filter
      const searchInput = screen.getByPlaceholderText(/Search backlog/i);
      fireEvent.change(searchInput, { target: { value: 'nonexistent-task-query' } });

      // Tab badge should remain stable reflecting total unassigned active tasks
      expect(backlogTab.textContent).toBe(initialBadgeText);
    });
  });

});



