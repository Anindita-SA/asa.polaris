// @vitest-environment jsdom
import React from 'react'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import SettingsPanel from './SettingsPanel'
import { supabase } from '../../lib/supabase'

const mockUser = { id: 'test-user-123', email: 'pilot@polaris.app' }
const mockProfile = { current_chapter: 'Deep Work Exploration', clarity_anchor: 'Stay true to North Star' }
const mockSignOut = vi.fn()

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    profile: mockProfile,
    signOut: mockSignOut
  })
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
    functions: {
      invoke: vi.fn()
    }
  }
}))

describe('SettingsPanel', () => {
  let mockTemplates = []

  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()

    mockTemplates = [
      {
        id: 'tpl-1',
        user_id: mockUser.id,
        title: 'Daily Research Reading',
        frequency: 'daily',
        estimated_minutes: 30,
        quadrant: 'important_not_urgent',
        is_active: true
      }
    ]

    supabase.from.mockImplementation((table) => {
      const createChain = () => {
        const chain = {
          select: vi.fn().mockImplementation(() => chain),
          eq: vi.fn().mockImplementation(() => chain),
          order: vi.fn().mockImplementation(() => Promise.resolve({
            data: table === 'recurring_task_templates' ? mockTemplates : [],
            error: null
          })),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          single: vi.fn().mockResolvedValue({ data: null, error: null }),
          upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
          insert: vi.fn().mockResolvedValue({ data: null, error: null }),
          update: vi.fn().mockImplementation((payload) => {
            if (table === 'recurring_task_templates') {
              mockTemplates = mockTemplates.map(t => ({ ...t, ...payload }))
            }
            return chain
          }),
          delete: vi.fn().mockImplementation(() => {
            return chain
          }),
          then: (resolve) => resolve({
            data: table === 'recurring_task_templates' ? mockTemplates : [],
            error: null
          })
        }
        return chain
      }

      return createChain()
    })
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('renders nothing when open is false', () => {
    const { container } = render(<SettingsPanel open={false} onClose={vi.fn()} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders unified settings surface with section navigation tabs', () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} />)

    expect(screen.getByText('Settings & Preferences')).toBeDefined()
    expect(screen.getByRole('button', { name: 'All Settings' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Triage & Matrix' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Reminders & Nudges' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Focus & Audio' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Signals & Scout' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Data & Account' })).toBeDefined()
  })

  it('toggles Auto Quadrant Suggestions switch', async () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="matrix" />)

    const toggleBtn = screen.getByRole('switch', { name: /Auto Quadrant Suggestions/i })
    expect(toggleBtn.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(toggleBtn)

    expect(toggleBtn.getAttribute('aria-checked')).toBe('true')
    const stored = JSON.parse(localStorage.getItem('polaris_user_settings') || '{}')
    expect(stored.featureFlags.auto_quadrant_suggest).toBe(true)
  })

  it('toggles matrix view filter memory', () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="matrix" />)

    const farScheduledToggle = screen.getByRole('switch', { name: /Hide Far Scheduled Tasks/i })
    fireEvent.click(farScheduledToggle)

    expect(localStorage.getItem('polaris_matrix_hide_far_scheduled')).toBe('false')

    const remindersToggle = screen.getByRole('switch', { name: /Hide Nagging Reminders/i })
    fireEvent.click(remindersToggle)

    expect(localStorage.getItem('polaris_matrix_hide_reminders')).toBe('true')
  })

  it('renders and manages Recurring Tasks & Routines subsection', async () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="matrix" />)

    await waitFor(() => {
      expect(screen.getByText('Recurring Tasks & Routines')).toBeDefined()
      expect(screen.getByText('Daily Research Reading')).toBeDefined()
    })

    const templateToggle = screen.getByRole('switch', { name: /Toggle Daily Research Reading/i })
    expect(templateToggle.getAttribute('aria-checked')).toBe('true')

    // Toggle active state
    fireEvent.click(templateToggle)

    await waitFor(() => {
      expect(supabase.from).toHaveBeenCalledWith('recurring_task_templates')
    })

    // Delete template
    const deleteBtn = screen.getByRole('button', { name: /Delete Daily Research Reading/i })
    fireEvent.click(deleteBtn)

    await waitFor(() => {
      expect(supabase.from).toHaveBeenCalledWith('recurring_task_templates')
      expect(screen.queryByText('Daily Research Reading')).toBeNull()
    })
  })

  it('selects ambient audio default in Focus & Audio section', () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="focus" />)

    const rainButton = screen.getByText('Deep Rain & Thunder').closest('button')
    fireEvent.click(rainButton)

    const stored = JSON.parse(localStorage.getItem('polaris_user_settings') || '{}')
    expect(stored.featureFlags.ambient_audio_default).toBe('rain')
  })

  it('triggers backup download with all tables including recurring_task_templates', async () => {
    const createObjectURLMock = vi.fn().mockReturnValue('blob:mock-url')
    const revokeObjectURLMock = vi.fn()
    window.URL.createObjectURL = createObjectURLMock
    window.URL.revokeObjectURL = revokeObjectURLMock

    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="account" />)

    const backupBtn = screen.getByRole('button', { name: /Download Complete JSON Backup/i })
    fireEvent.click(backupBtn)

    await waitFor(() => {
      expect(supabase.from).toHaveBeenCalledWith('user_settings')
      expect(supabase.from).toHaveBeenCalledWith('recurring_task_templates')
      expect(createObjectURLMock).toHaveBeenCalled()
    })
  })

  it('calls signOut when header Sign Out button is clicked', () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} />)

    const signOutBtns = screen.getAllByRole('button', { name: /Sign Out/i })
    expect(signOutBtns.length).toBeGreaterThanOrEqual(1)
    fireEvent.click(signOutBtns[0])

    expect(mockSignOut).toHaveBeenCalled()
  })

  it('renders updated footer version v1.2.82', () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} />)
    expect(screen.getByText(/Polaris v1\.2\.82/)).toBeDefined()
  })

  it('renders Category Scout Tracker and allows resetting 3-day window', async () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="scout" />)

    expect(screen.getByText('Category Scout Tracker (3-Day Rolling Window)')).toBeDefined()
    expect(screen.getByText('Hardware, sensors & human-machine interface')).toBeDefined()
    expect(screen.getByText(/Window Day 1 of 3/)).toBeDefined()

    const resetBtn = screen.getByRole('button', { name: /Reset 3-Day Window/i })
    fireEvent.click(resetBtn)

    await waitFor(() => {
      expect(supabase.from).toHaveBeenCalledWith('scout_category_tracker')
    })
  })

  it('toggles Pause Opportunity Scout and Pause Morning Brief Scout switches in Signals & Scout section', async () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="scout" />)

    expect(screen.getByText('Scout Controls')).toBeDefined()

    const oppPauseToggle = screen.getByRole('switch', { name: /Pause Opportunity Scout/i })
    const mbPauseToggle = screen.getByRole('switch', { name: /Pause Morning Brief Scout/i })

    expect(oppPauseToggle.getAttribute('aria-checked')).toBe('false')
    expect(mbPauseToggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(oppPauseToggle)
    fireEvent.click(mbPauseToggle)

    expect(oppPauseToggle.getAttribute('aria-checked')).toBe('true')
    expect(mbPauseToggle.getAttribute('aria-checked')).toBe('true')

    const stored = JSON.parse(localStorage.getItem('polaris_user_settings') || '{}')
    expect(stored.featureFlags.opportunity_scout_paused).toBe(true)
    expect(stored.featureFlags.morning_brief_scout_paused).toBe(true)
  })

  it('renders Phone Web Push & Meal/EOD Reminders card and saves schedule', async () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="reminders" />)

    expect(screen.getByText('Phone Web Push & Meal/EOD Reminders')).toBeDefined()
    expect(screen.getByTestId('push-status-badge')).toBeDefined()
    expect(screen.getByRole('button', { name: /Enable\/Refresh Phone Push/i })).toBeDefined()
    expect(screen.getByRole('button', { name: /Send Test Push/i })).toBeDefined()

    const meal1Input = screen.getByLabelText(/Meal 1 \(Breakfast\)/i)
    const eodSelect = screen.getByLabelText(/EOD Popup Hour/i)

    fireEvent.change(meal1Input, { target: { value: '08:30' } })
    fireEvent.change(eodSelect, { target: { value: '22' } })

    const saveBtn = screen.getByRole('button', { name: /Save Schedule/i })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(supabase.from).toHaveBeenCalledWith('user_settings')
      expect(screen.getByRole('status').textContent).toMatch(/Schedule saved/i)
    })

    const stored = JSON.parse(localStorage.getItem('polaris_notification_settings') || '{}')
    expect(stored.mealReminderTimes[0]).toBe('08:30')
    expect(stored.eodPopupHour).toBe(22)
  })

  it('invokes send-reminders on Send Test Push and displays real delivery response', async () => {
    supabase.functions.invoke.mockResolvedValue({
      data: { sent: 1, subs_count: 1, timezone: 'Asia/Kolkata' },
      error: null
    })

    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="reminders" />)

    const testPushBtn = screen.getByRole('button', { name: /Send Test Push/i })
    fireEvent.click(testPushBtn)

    await waitFor(() => {
      expect(supabase.functions.invoke).toHaveBeenCalledWith('send-reminders', {
        body: { force: true, user_id: mockUser.id }
      })
      expect(screen.getByRole('status').textContent).toMatch(/Sent: 1, Subscriptions: 1, Timezone: Asia\/Kolkata/)
    })
  })
})
