import React, { useState, useEffect } from 'react'
import {
  X,
  Sliders,
  Bell,
  VolumeX,
  Volume2,
  RotateCcw,
  Check,
  Sparkles,
  Clock,
  ShieldCheck,
  FileText,
  ExternalLink,
  Lock,
  Download,
  LogOut,
  User,
  Music,
  Compass,
  EyeOff,
  Eye,
  Bot,
  RefreshCw,
  Trash2,
  Radio,
  Smartphone,
  Send,
  AlertCircle
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { safeMutate } from '../../lib/safeMutate'
import { useAuth } from '../../hooks/useAuth'
import { useWebPush } from '../../hooks/useWebPush'
import {
  useUserSettings,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_NOTIFICATION_SETTINGS
} from '../../hooks/useUserSettings'
import {
  CANONICAL_CATEGORIES,
  getRollingWindowStatus,
  getLowestCountCategories
} from '../../lib/scoutCategoryTracker'

const TABLES = [
  'profiles',
  'nodes',
  'goals',
  'focus_items',
  'backburner',
  'milestones',
  'highlights',
  'habits',
  'habit_logs',
  'eulogies',
  'pomodoro_logs',
  'subtasks',
  'tasks',
  'recurring_task_templates',
  'practice_scores',
  'user_settings',
  'scout_category_tracker'
]

const TASK_MODES = [
  {
    id: 'focus_only',
    label: 'Focus Task Only',
    badge: 'RECOMMENDED',
    description: 'Alerts only for the top priority focus task to prevent cognitive overload.'
  },
  {
    id: 'consolidated',
    label: 'Single Consolidated Nudge',
    badge: null,
    description: 'Bundles all overdue tasks into a single summary notification ping.'
  },
  {
    id: 'all',
    label: 'All Overdue & Reminders',
    badge: null,
    description: 'Alerts for each overdue task and nagging reminder individually.'
  },
  {
    id: 'off',
    label: 'Off (Visual Only)',
    badge: null,
    description: 'Disables task notification pings. In-app visual badges stay visible.'
  }
]

const FREQUENCY_OPTIONS = [
  { value: 30, label: '30 minutes' },
  { value: 60, label: '60 minutes (1 hour)' },
  { value: 120, label: '120 minutes (2 hours)' },
  { value: 240, label: '240 minutes (4 hours)' }
]

const AMBIENT_TRACK_OPTIONS = [
  { id: 'lofi', label: 'Lo-Fi Beats', desc: 'Chill beats for continuous flow' },
  { id: 'rain', label: 'Deep Rain & Thunder', desc: 'Calming rain soundscape' },
  { id: 'brown_noise', label: 'Brown Noise', desc: 'Deep broadband frequency for deep work' },
  { id: 'synth', label: 'Synthwave Flow', desc: 'Atmospheric electronic synthesizer tones' }
]

const ToggleRow = ({ id, label, description, checked, onChange, icon: Icon, isDestructive }) => (
  <div className="flex items-center justify-between p-3 rounded-xl bg-void/50 border border-pulsar/20 hover:border-pulsar/40 transition-colors">
    <div className="flex items-start gap-3 pr-3">
      {Icon && (
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
          checked 
            ? (isDestructive ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30')
            : 'bg-void/80 text-nova/50 border border-pulsar/20'
        }`}>
          <Icon className="w-4 h-4" />
        </div>
      )}
      <div className="space-y-0.5">
        <label htmlFor={id} className="text-xs font-display text-starlight cursor-pointer block">
          {label}
        </label>
        {description && (
          <p className="text-[11px] font-body text-nova/60 leading-tight">
            {description}
          </p>
        )}
      </div>
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
        checked
          ? (isDestructive ? 'bg-red-500' : 'bg-[#f5a623]')
          : 'bg-pulsar/30'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#0c0f14] shadow ring-0 transition duration-200 ease-in-out ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
)

const SettingsPanel = ({ open, isOpen, onClose, initialSection = 'all' }) => {
  const isVisible = open || isOpen
  const { user, profile, signOut } = useAuth()
  const {
    featureFlags,
    updateFeatureFlag,
    notificationSettings,
    updateNotificationSettings,
    resetSettings
  } = useUserSettings()
  const {
    permission: pushPermission,
    isSubscribed: isPushSubscribed,
    subscribing: pushSubscribing,
    syncing: pushSyncing,
    testing: pushTesting,
    subscribeToPush,
    syncReminderScheduleToProfile,
    sendTestPush
  } = useWebPush()

  const [mealTimes, setMealTimes] = useState(() =>
    Array.isArray(notificationSettings.mealReminderTimes) && notificationSettings.mealReminderTimes.length === 3
      ? notificationSettings.mealReminderTimes
      : ['09:00', '14:00', '20:00']
  )
  const [eodPopupHour, setEodPopupHour] = useState(() => notificationSettings.eodPopupHour ?? 21)
  const [pushStatusFeedback, setPushStatusFeedback] = useState(null)

  useEffect(() => {
    if (Array.isArray(notificationSettings.mealReminderTimes) && notificationSettings.mealReminderTimes.length === 3) {
      setMealTimes(notificationSettings.mealReminderTimes)
    }
    if (notificationSettings.eodPopupHour !== undefined && notificationSettings.eodPopupHour !== null) {
      setEodPopupHour(notificationSettings.eodPopupHour)
    }
  }, [notificationSettings.mealReminderTimes, notificationSettings.eodPopupHour])

  const [activeSection, setActiveSection] = useState(initialSection)

  // Matrix canvas memory filter state from localStorage
  const [hideFarScheduled, setHideFarScheduled] = useState(() => {
    try {
      const saved = localStorage.getItem('polaris_matrix_hide_far_scheduled')
      return saved !== null ? saved === 'true' : true
    } catch (e) {
      return true
    }
  })

  const [hideReminders, setHideReminders] = useState(() => {
    try {
      const saved = localStorage.getItem('polaris_matrix_hide_reminders')
      return saved !== null ? saved === 'true' : false
    } catch (e) {
      return false
    }
  })

  const [hidePolaris, setHidePolaris] = useState(() => {
    try {
      const saved = localStorage.getItem('polaris_matrix_hide_polaris')
      return saved !== null ? saved === 'true' : false
    } catch (e) {
      return false
    }
  })

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection)
    }
  }, [initialSection, isVisible])

  const [recurringTemplates, setRecurringTemplates] = useState([])
  const [loadingTemplates, setLoadingTemplates] = useState(false)

  const fetchTemplates = async () => {
    if (!user?.id) return
    try {
      setLoadingTemplates(true)
      let query = supabase
        .from('recurring_task_templates')
        .select('*')
        .eq('user_id', user.id)
      if (query && typeof query.order === 'function') {
        query = query.order('created_at', { ascending: false })
      }
      const { data, error } = await query
      if (!error && data) {
        setRecurringTemplates(data)
      }
    } catch (e) {
      console.warn('Error fetching recurring templates in settings:', e)
    } finally {
      setLoadingTemplates(false)
    }
  }

  useEffect(() => {
    if (isVisible && user?.id) {
      fetchTemplates()
      fetchScoutTracker()
    }
  }, [isVisible, user?.id])

  const [scoutRows, setScoutRows] = useState([])
  const [loadingScout, setLoadingScout] = useState(false)
  const [resettingWindow, setResettingWindow] = useState(false)

  const fetchScoutTracker = async () => {
    if (!user?.id) return
    try {
      setLoadingScout(true)
      const { data, error } = await supabase
        .from('scout_category_tracker')
        .select('*')
        .eq('user_id', user.id)

      if (!error && data) {
        setScoutRows(data)
      }
    } catch (e) {
      console.warn('Error fetching scout tracker in settings:', e)
    } finally {
      setLoadingScout(false)
    }
  }

  const handleResetScoutWindow = async () => {
    if (!user?.id || resettingWindow) return
    setResettingWindow(true)
    const today = new Date().toISOString().slice(0, 10)
    const nowIso = new Date().toISOString()

    const resetRows = CANONICAL_CATEGORIES.map(cat => {
      const existing = scoutRows.find(r => r.category === cat)
      return {
        ...(existing?.id ? { id: existing.id } : {}),
        user_id: user.id,
        category: cat,
        fetch_count: 0,
        window_start_date: today,
        last_fetched_at: existing?.last_fetched_at || null,
        updated_at: nowIso
      }
    })

    setScoutRows(resetRows)

    try {
      await safeMutate(
        supabase
          .from('scout_category_tracker')
          .upsert(resetRows, { onConflict: 'user_id, category' }),
        { throwOnError: true, context: 'SettingsPanel:resetScoutWindow' }
      )
    } catch (e) {
      console.warn('Error resetting scout window:', e)
      fetchScoutTracker()
    } finally {
      setResettingWindow(false)
    }
  }

  const handleToggleTemplateActive = async (templateId, isActive) => {
    if (!user?.id) return
    setRecurringTemplates(prev => prev.map(t => t.id === templateId ? { ...t, is_active: isActive } : t))
    try {
      await safeMutate(
        supabase
          .from('recurring_task_templates')
          .update({ is_active: isActive })
          .eq('id', templateId)
          .eq('user_id', user.id),
        { throwOnError: true, context: 'SettingsPanel:toggleTemplateActive' }
      )
    } catch (e) {
      console.error('Error updating template status:', e)
      fetchTemplates()
    }
  }

  const handleDeleteTemplate = async (templateId) => {
    if (!user?.id) return
    setRecurringTemplates(prev => prev.filter(t => t.id !== templateId))
    try {
      await safeMutate(
        supabase
          .from('recurring_task_templates')
          .delete()
          .eq('id', templateId)
          .eq('user_id', user.id),
        { throwOnError: true, context: 'SettingsPanel:deleteTemplate' }
      )
    } catch (e) {
      console.error('Error deleting template:', e)
      fetchTemplates()
    }
  }

  const toggleHideFarScheduled = (val) => {
    setHideFarScheduled(val)
    try {
      localStorage.setItem('polaris_matrix_hide_far_scheduled', val.toString())
    } catch (e) {}
  }

  const toggleHideReminders = (val) => {
    setHideReminders(val)
    try {
      localStorage.setItem('polaris_matrix_hide_reminders', val.toString())
    } catch (e) {}
  }

  const toggleHidePolaris = (val) => {
    setHidePolaris(val)
    try {
      localStorage.setItem('polaris_matrix_hide_polaris', val.toString())
    } catch (e) {}
  }

  if (!isVisible) return null

  const downloadBackup = async () => {
    if (!user) return
    const entries = await Promise.all(TABLES.map(async (table) => {
      const query = supabase.from(table).select('*')
      const scoped = table === 'profiles' ? query.eq('id', user.id) : query.eq('user_id', user.id)
      const { data } = await scoped
      return [table, data || []]
    }))

    const backup = {
      exported_at: new Date().toISOString(),
      ...Object.fromEntries(entries),
      profile: entries.find(([name]) => name === 'profiles')?.[1]?.[0] || null,
    }

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
    const date = new Date().toISOString().slice(0, 10)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `polaris-backup-${date}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const handleOpenLegal = (route) => {
    if (onClose) onClose()
    window.location.hash = route
  }

  const handleResetDefaults = () => {
    resetSettings()
  }

  const handleEnablePhonePush = async () => {
    setPushStatusFeedback(null)
    try {
      const res = await subscribeToPush()
      updateNotificationSettings({ phonePushEnabled: true })
      setPushStatusFeedback({
        type: 'success',
        message: `Phone push active (${res.permission}). Endpoint registered.`
      })
    } catch (err) {
      setPushStatusFeedback({
        type: 'error',
        message: err?.message || 'Failed to enable phone push.'
      })
    }
  }

  const handleMealTimeChange = (index, value) => {
    setMealTimes((prev) => {
      const next = [...prev]
      next[index] = value
      return next
    })
  }

  const handleSavePushSchedule = async () => {
    setPushStatusFeedback(null)
    const normalizedHour = Number(eodPopupHour)
    updateNotificationSettings({
      mealReminderTimes: mealTimes,
      eodPopupHour: normalizedHour
    })
    try {
      const synced = await syncReminderScheduleToProfile({
        mealReminderTimes: mealTimes,
        eodPopupHour: normalizedHour
      })
      setPushStatusFeedback({
        type: 'success',
        message: `Schedule saved (${synced.healthProfile.timezone}, EOD ${normalizedHour}:00).`
      })
    } catch (err) {
      setPushStatusFeedback({
        type: 'error',
        message: err?.message || 'Failed to sync reminder schedule to profile.'
      })
    }
  }

  const handleSendTestPush = async () => {
    setPushStatusFeedback(null)
    const res = await sendTestPush()
    if (res.ok) {
      const summary = res.data
        ? `Sent: ${res.data.sent ?? 0}, Subscriptions: ${res.data.subs_count ?? 0}, Timezone: ${res.data.timezone || 'N/A'}`
        : 'Test push request completed.'
      const errDetail = Array.isArray(res.data?.errors) && res.data.errors.length > 0
        ? ` Errors: ${res.data.errors.join('; ')}`
        : ''
      setPushStatusFeedback({
        type: 'success',
        message: `${summary}${errDetail}`
      })
    } else {
      setPushStatusFeedback({
        type: 'error',
        message: `Test push failed: ${res.error || 'Unknown error'}`
      })
    }
  }

  const SECTIONS = [
    { id: 'all', label: 'All Settings' },
    { id: 'matrix', label: 'Triage & Matrix' },
    { id: 'reminders', label: 'Reminders & Nudges' },
    { id: 'focus', label: 'Focus & Audio' },
    { id: 'scout', label: 'Signals & Scout' },
    { id: 'account', label: 'Data & Account' }
  ]

  const showMatrix = activeSection === 'all' || activeSection === 'matrix'
  const showReminders = activeSection === 'all' || activeSection === 'reminders'
  const showFocus = activeSection === 'all' || activeSection === 'focus'
  const showScout = activeSection === 'all' || activeSection === 'scout'
  const showAccount = activeSection === 'all' || activeSection === 'account'

  const windowStartDate = scoutRows[0]?.window_start_date || new Date().toISOString().slice(0, 10)
  const windowStatus = getRollingWindowStatus(windowStartDate)
  const lowestCategories = getLowestCountCategories(scoutRows)
  const todayStr = new Date().toISOString().slice(0, 10)

  return (
    <div
      className="modal-overlay fixed inset-0 z-[110] bg-void/80 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={e => e.target === e.currentTarget && onClose && onClose()}
    >
      <div
        className="modal-content glass border border-pulsar/40 rounded-t-2xl rounded-b-none md:rounded-2xl p-5 md:p-6 w-full max-w-full md:max-w-2xl space-y-5 max-h-[92vh] overflow-y-auto scrollbar-hide shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-pulsar/30 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Sliders className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base md:text-lg font-display text-starlight leading-tight">
                {activeSection === 'reminders' ? 'Notification Settings' : 'Settings & Preferences'}
              </h3>
              <p className="text-xs font-mono text-nova/60 mt-0.5">
                Tune nudges, alerts, and quiet focus preferences
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {signOut && (
              <button
                type="button"
                onClick={signOut}
                className="px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 text-xs font-mono transition-colors flex items-center gap-1.5 cursor-pointer"
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="text-nova/60 hover:text-starlight p-1.5 rounded-lg hover:bg-pulsar/20 transition-colors"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1 border-b border-pulsar/20">
          {SECTIONS.map(sec => {
            const isSelected = activeSection === sec.id
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-all whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                    : 'bg-void/40 text-nova/60 hover:text-starlight hover:bg-pulsar/20 border border-transparent'
                }`}
              >
                {sec.label}
              </button>
            )
          })}
        </div>

        {/* SECTION 1: Triage & Matrix */}
        {showMatrix && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-2 pb-1 border-b border-pulsar/20">
              <Compass className="w-4 h-4 text-gold" />
              <h4 className="text-xs font-mono text-gold uppercase tracking-wider font-bold">
                Triage &amp; Matrix
              </h4>
            </div>

            <div className="space-y-2.5">
              <ToggleRow
                id="auto-refine-tasks-toggle"
                label="AI Task Auto-Refinement"
                description="Automatically fix typos and rephrase messy brain-dumps to be actionable during triage."
                checked={featureFlags.auto_refine_tasks ?? true}
                onChange={(val) => updateFeatureFlag('auto_refine_tasks', val)}
                icon={Sparkles}
                isDestructive={false}
              />
              <ToggleRow
                id="auto-quadrant-suggest-toggle"
                label="Auto Quadrant Suggestions"
                description="Calculates smart quadrant suggestions based on mental load and deadline proximity, showing one-click move chips on task cards."
                checked={featureFlags.auto_quadrant_suggest}
                onChange={(val) => updateFeatureFlag('auto_quadrant_suggest', val)}
                icon={Sparkles}
                isDestructive={false}
              />
            </div>

            {/* Matrix View Filters Memory */}
            <div className="space-y-2 pt-2">
              <label className="text-xs font-mono uppercase tracking-wider text-nova/70 block">
                Matrix View Filters Memory
              </label>
              <p className="text-[11px] font-body text-nova/60 leading-tight">
                Controls which task types are shown on the 2D spatial matrix plane.
              </p>
              <div className="space-y-2">
                <ToggleRow
                  id="filter-hide-far-scheduled"
                  label="Hide Far Scheduled Tasks (> 1 week away)"
                  description="Keeps future scheduled tasks off the immediate matrix canvas to maintain clarity."
                  checked={hideFarScheduled}
                  onChange={toggleHideFarScheduled}
                  icon={EyeOff}
                  isDestructive={false}
                />
                <ToggleRow
                  id="filter-hide-reminders"
                  label="Hide Nagging Reminders"
                  description="Filters out reminder category items from cluttering the core task matrix."
                  checked={hideReminders}
                  onChange={toggleHideReminders}
                  icon={Bell}
                  isDestructive={false}
                />
                <ToggleRow
                  id="filter-hide-polaris"
                  label="Hide Polaris Building Tasks"
                  description="Filters out Polaris meta-building tasks from the main canvas."
                  checked={hidePolaris}
                  onChange={toggleHidePolaris}
                  icon={Bot}
                  isDestructive={false}
                />
              </div>
            </div>

            {/* Recurring Tasks & Routines Subsection */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-xs font-mono uppercase tracking-wider text-nova/70 block">
                    Recurring Tasks &amp; Routines
                  </label>
                  <p className="text-[11px] font-body text-nova/60 leading-tight">
                    Manage recurring routines and templates configured to repeat in your workspace.
                  </p>
                </div>
                <span className="text-[10px] font-mono text-gold bg-gold/10 px-2 py-0.5 rounded border border-gold/30">
                  {recurringTemplates.length} {recurringTemplates.length === 1 ? 'template' : 'templates'}
                </span>
              </div>

              {recurringTemplates.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-void/50 border border-dashed border-pulsar/20 text-center text-xs text-nova/60 italic font-body">
                  No recurring templates found. Turn on &quot;Repeat Daily&quot; in any task&apos;s details to create one.
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1 scrollbar-hide">
                  {recurringTemplates.map((template) => (
                    <div
                      key={template.id}
                      className="flex items-center justify-between p-3 rounded-xl bg-void/50 border border-pulsar/20 hover:border-pulsar/40 transition-colors gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          template.is_active
                            ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                            : 'bg-void/80 text-nova/40 border border-pulsar/20'
                        }`}>
                          <RefreshCw className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <span className={`text-xs font-display block truncate ${template.is_active ? 'text-starlight' : 'text-nova/50 line-through'}`}>
                            {template.title}
                          </span>
                          <div className="flex items-center gap-2 text-[10px] font-mono text-nova/60">
                            <span className="capitalize">{template.frequency || 'daily'}</span>
                            <span>•</span>
                            <span>{template.estimated_minutes || 30}m</span>
                            {template.quadrant && (
                              <>
                                <span>•</span>
                                <span className="uppercase text-pulsar/80">{template.quadrant.replace(/_/g, ' ')}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-label={`Toggle ${template.title}`}
                          aria-checked={Boolean(template.is_active)}
                          onClick={() => handleToggleTemplateActive(template.id, !template.is_active)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            template.is_active ? 'bg-[#f5a623]' : 'bg-pulsar/30'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-[#0c0f14] shadow ring-0 transition duration-200 ease-in-out ${
                              template.is_active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${template.title}`}
                          onClick={() => handleDeleteTemplate(template.id)}
                          className="p-1.5 text-nova/50 hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors"
                          title="Delete Template"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 2: Reminders & Nudges */}
        {showReminders && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-2 pb-1 border-b border-pulsar/20">
              <Bell className="w-4 h-4 text-amber-400" />
              <h4 className="text-xs font-mono text-amber-400 uppercase tracking-wider font-bold">
                Reminders &amp; Nudges
              </h4>
            </div>

            {/* Master Mute Toggle */}
            <div className="space-y-1.5">
              <label className="text-xs font-mono uppercase tracking-wider text-nova/70">
                Master Controls
              </label>
              <ToggleRow
                id="master-mute-toggle"
                label="Master Mute (Do Not Disturb)"
                description="Instantly silences all scheduled background notification pings."
                checked={notificationSettings.masterMuted}
                onChange={(val) => updateNotificationSettings({ masterMuted: val })}
                icon={VolumeX}
                isDestructive={true}
              />
            </div>

            {/* Task Reminder Mode */}
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase tracking-wider text-nova/70">
                Task Reminder Mode
              </label>
              <div className="space-y-2">
                {TASK_MODES.map((mode) => {
                  const isSelected = notificationSettings.taskMode === mode.id
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateNotificationSettings({ taskMode: mode.id })}
                      className={`w-full text-left p-3 rounded-xl text-xs transition-all border flex items-start justify-between gap-3 ${
                        isSelected
                          ? 'bg-amber-500/15 text-starlight border-amber-500/40 shadow-sm'
                          : 'bg-void/40 text-nova/70 border-pulsar/20 hover:border-pulsar/40 hover:text-starlight'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`font-display text-xs font-bold ${isSelected ? 'text-amber-300' : 'text-starlight'}`}>
                            {mode.label}
                          </span>
                          {mode.badge && (
                            <span className="text-[10px] font-mono font-bold text-amber-400 bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.2 rounded">
                              {mode.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-body text-nova/60 leading-relaxed">
                          {mode.description}
                        </p>
                      </div>
                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                        isSelected ? 'border-amber-400 bg-amber-500' : 'border-pulsar/40 bg-void/60'
                      }`}>
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-[#0c0f14]" />}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Task Reminder Frequency Dropdown */}
            <div className="space-y-1.5">
              <label htmlFor="task-frequency-select" className="text-xs font-mono uppercase tracking-wider text-nova/70 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-nova/60" /> Task Reminder Frequency
              </label>
              <div className="relative">
                <select
                  id="task-frequency-select"
                  value={notificationSettings.taskIntervalMinutes}
                  onChange={(e) => updateNotificationSettings({ taskIntervalMinutes: Number(e.target.value) })}
                  className="w-full bg-void/70 border border-pulsar/40 rounded-xl px-3 py-2.5 text-xs text-starlight outline-none appearance-none focus:border-amber-500/50 cursor-pointer font-body"
                >
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-[#0c0f14] text-starlight">
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-nova/60">
                  <Clock className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* System Habit, Pomodoro & Contact Toggles */}
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase tracking-wider text-nova/70">
                Habits, Pomodoro and Contacts
              </label>
              <div className="space-y-2">
                <ToggleRow
                  id="habit-nudges-toggle"
                  label="System Habit Nudges"
                  description="Periodic gentle prompts for hydration, posture check, and micro-breaks."
                  checked={featureFlags.nudges_enabled && notificationSettings.habitNudgesEnabled}
                  onChange={(val) => {
                    updateFeatureFlag('nudges_enabled', val)
                    updateNotificationSettings({ habitNudgesEnabled: val })
                  }}
                  icon={Sparkles}
                  isDestructive={false}
                />
                <ToggleRow
                  id="pomodoro-alerts-toggle"
                  label="Pomodoro Timer Alerts"
                  description="Auditory chimes and completion alerts when focus sessions finish."
                  checked={notificationSettings.pomodoroAlertsEnabled}
                  onChange={(val) => updateNotificationSettings({ pomodoroAlertsEnabled: val })}
                  icon={Bell}
                  isDestructive={false}
                />
                <ToggleRow
                  id="contact-reminders-toggle"
                  label="Contact Reach Out Reminders"
                  description="Periodic reminders to check in with relationships based on contact tier cadence."
                  checked={featureFlags.contact_reminders_enabled}
                  onChange={(val) => updateFeatureFlag('contact_reminders_enabled', val)}
                  icon={User}
                  isDestructive={false}
                />
              </div>
            </div>

            {/* Phone Web Push & Meal/EOD Reminders */}
            <div className="p-4 rounded-xl bg-void/50 border border-pulsar/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-pulsar/20">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="text-xs font-display text-starlight font-bold">
                      Phone Web Push &amp; Meal/EOD Reminders
                    </h5>
                    <p className="text-[11px] font-body text-nova/60">
                      Deliver meal and End-of-Day wrap alerts directly to this device.
                    </p>
                  </div>
                </div>
                <span
                  data-testid="push-status-badge"
                  className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border self-start sm:self-center ${
                    isPushSubscribed && pushPermission === 'granted'
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                      : pushPermission === 'denied'
                        ? 'bg-red-500/20 text-red-400 border-red-500/30'
                        : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                  }`}
                >
                  {isPushSubscribed && pushPermission === 'granted'
                    ? `Subscribed (${pushPermission})`
                    : `Not Subscribed (${pushPermission})`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleEnablePhonePush}
                  disabled={pushSubscribing}
                  className="px-3 py-2 rounded-lg bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-display font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{pushSubscribing ? 'Enabling...' : 'Enable/Refresh Phone Push'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSendTestPush}
                  disabled={pushTesting}
                  className="px-3 py-2 rounded-lg bg-void/70 hover:bg-pulsar/20 text-starlight border border-pulsar/30 hover:border-amber-500/40 text-xs font-mono transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 text-amber-400" />
                  <span>{pushTesting ? 'Sending...' : 'Send Test Push'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                {['Meal 1 (Breakfast)', 'Meal 2 (Lunch)', 'Meal 3 (Dinner)'].map((label, idx) => (
                  <div key={label} className="space-y-1">
                    <label
                      htmlFor={`meal-reminder-time-${idx + 1}`}
                      className="text-[10px] font-mono uppercase tracking-wider text-nova/70 block"
                    >
                      {label}
                    </label>
                    <input
                      id={`meal-reminder-time-${idx + 1}`}
                      type="time"
                      value={mealTimes[idx] || '09:00'}
                      onChange={(e) => handleMealTimeChange(idx, e.target.value)}
                      className="w-full bg-void/70 border border-pulsar/40 rounded-lg px-2.5 py-1.5 text-xs text-starlight outline-none focus:border-amber-500/50 font-mono"
                    />
                  </div>
                ))}

                <div className="space-y-1">
                  <label
                    htmlFor="eod-popup-hour-select"
                    className="text-[10px] font-mono uppercase tracking-wider text-nova/70 block"
                  >
                    EOD Popup Hour
                  </label>
                  <select
                    id="eod-popup-hour-select"
                    value={Number(eodPopupHour)}
                    onChange={(e) => setEodPopupHour(Number(e.target.value))}
                    className="w-full bg-void/70 border border-pulsar/40 rounded-lg px-2.5 py-1.5 text-xs text-starlight outline-none focus:border-amber-500/50 font-mono cursor-pointer"
                  >
                    {[18, 19, 20, 21, 22, 23].map((hr) => (
                      <option key={hr} value={hr} className="bg-[#0c0f14] text-starlight">
                        {String(hr).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] font-mono text-nova/50">
                  Syncs meal times, EOD hour, and local timezone to profile.
                </span>
                <button
                  type="button"
                  onClick={handleSavePushSchedule}
                  disabled={pushSyncing}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-mono font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{pushSyncing ? 'Saving...' : 'Save Schedule'}</span>
                </button>
              </div>

              {pushStatusFeedback && (
                <div
                  role="status"
                  className={`p-2.5 rounded-lg border text-xs font-mono flex items-start gap-2 ${
                    pushStatusFeedback.type === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {pushStatusFeedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <Check className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="break-all">{pushStatusFeedback.message}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 3: Focus & Audio */}
        {showFocus && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-2 pb-1 border-b border-pulsar/20">
              <Music className="w-4 h-4 text-emerald" />
              <h4 className="text-xs font-mono text-emerald uppercase tracking-wider font-bold">
                Focus &amp; Audio
              </h4>
            </div>

            <div className="space-y-2.5">
              <ToggleRow
                id="celebration-sounds-toggle"
                label="Celebration Sounds &amp; Effects"
                description="Auditory sound effects and celebratory visual confetti upon completing tasks or milestones."
                checked={featureFlags.celebration_sounds}
                onChange={(val) => updateFeatureFlag('celebration_sounds', val)}
                icon={Volume2}
                isDestructive={false}
              />
            </div>

            {/* Ambient Audio Default */}
            <div className="space-y-2 pt-1">
              <label className="text-xs font-mono uppercase tracking-wider text-nova/70 block">
                Ambient Audio Default
              </label>
              <p className="text-[11px] font-body text-nova/60 leading-tight">
                Select default ambient soundscape played during focus sessions.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AMBIENT_TRACK_OPTIONS.map((track) => {
                  const isSelected = featureFlags.ambient_audio_default === track.id
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => updateFeatureFlag('ambient_audio_default', track.id)}
                      className={`p-3 rounded-xl text-left border transition-all ${
                        isSelected
                          ? 'bg-emerald/15 border-emerald/50 text-starlight'
                          : 'bg-void/40 border-pulsar/20 text-nova/70 hover:border-pulsar/40 hover:text-starlight'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-display font-bold ${isSelected ? 'text-emerald' : 'text-starlight'}`}>
                          {track.label}
                        </span>
                        <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                          isSelected ? 'border-emerald bg-emerald' : 'border-pulsar/40'
                        }`}>
                          {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-[#0c0f14]" />}
                        </div>
                      </div>
                      <p className="text-[10px] text-nova/60 mt-1 leading-snug">
                        {track.desc}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 4: Signals & Scout */}
        {showScout && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-2 pb-1 border-b border-pulsar/20">
              <Radio className="w-4 h-4 text-gold" />
              <h4 className="text-xs font-mono text-gold uppercase tracking-wider font-bold">
                Signals &amp; Scout
              </h4>
            </div>

            <div className="p-4 rounded-xl bg-void/50 border border-pulsar/30 space-y-3">
              <div className="pb-2 border-b border-pulsar/20">
                <h5 className="text-xs font-display text-starlight font-bold">
                  Scout Controls
                </h5>
                <p className="text-[11px] font-body text-nova/60 mt-0.5">
                  Pause automated opportunity discovery or morning brief generation while keeping manual triggers available.
                </p>
              </div>

              <div className="space-y-2.5">
                <ToggleRow
                  id="toggle-opportunity-scout-paused"
                  label="Pause Opportunity Scout"
                  description="Skip scheduled and automated opportunity scouting. Manual Run Scout Now still works."
                  checked={Boolean(featureFlags.opportunity_scout_paused)}
                  onChange={(val) => updateFeatureFlag('opportunity_scout_paused', val)}
                  icon={Compass}
                />
                <ToggleRow
                  id="toggle-morning-brief-scout-paused"
                  label="Pause Morning Brief Scout"
                  description="Skip automatic Morning Brief generation and missing-brief alerts. Manual Generate Brief still works."
                  checked={Boolean(featureFlags.morning_brief_scout_paused)}
                  onChange={(val) => updateFeatureFlag('morning_brief_scout_paused', val)}
                  icon={Sparkles}
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-void/50 border border-pulsar/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-pulsar/20">
                <div>
                  <h5 className="text-xs font-display text-starlight font-bold">
                    Category Scout Tracker (3-Day Rolling Window)
                  </h5>
                  <p className="text-[11px] font-body text-nova/60 mt-0.5">
                    Dynamically rotates opportunity and news crawlers across the 6 canonical pillars.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="px-2.5 py-1 rounded-lg bg-pulsar/20 border border-pulsar/30 text-xs font-mono text-starlight">
                    Window Day {windowStatus.cycleDay} of 3
                  </div>

                  <button
                    type="button"
                    onClick={handleResetScoutWindow}
                    disabled={resettingWindow}
                    className="px-2.5 py-1 rounded-lg bg-void/60 hover:bg-pulsar/20 border border-pulsar/30 hover:border-gold/40 text-nova/80 hover:text-gold text-xs font-mono transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    title="Reset 3-Day Window"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${resettingWindow ? 'animate-spin' : ''}`} />
                    <span>Reset 3-Day Window</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {CANONICAL_CATEGORIES.map(cat => {
                  const row = scoutRows.find(r => r.category === cat)
                  const count = row?.fetch_count ?? 0
                  const isTarget = lowestCategories.includes(cat)
                  const fetchedToday = Boolean(row?.last_fetched_at && row.last_fetched_at.slice(0, 10) === todayStr)

                  return (
                    <div
                      key={cat}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-void/60 border border-pulsar/20 hover:border-pulsar/40 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <div className={`w-2 h-2 rounded-full shrink-0 ${isTarget ? 'bg-amber-400' : 'bg-pulsar/40'}`} />
                        <span className="text-xs font-display text-starlight truncate">
                          {cat}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isTarget && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            NEXT FIRECRAWL TARGET
                          </span>
                        )}
                        {fetchedToday && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            FETCHED TODAY
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-pulsar/10 border border-pulsar/20 text-xs font-mono text-nova/80">
                          {count} / 3d
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 5: Data & Account */}
        {showAccount && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-2 pb-1 border-b border-pulsar/20">
              <Lock className="w-4 h-4 text-gold" />
              <h4 className="text-xs font-mono text-gold uppercase tracking-wider font-bold">
                Data &amp; Account
              </h4>
            </div>

            {/* User Profile Card */}
            <div className="p-3.5 rounded-xl bg-void/50 border border-pulsar/30 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gold/20 border border-gold/40 flex items-center justify-center text-gold font-bold text-xs">
                    {user?.email ? user.email.slice(0, 2).toUpperCase() : 'PO'}
                  </div>
                  <div>
                    <p className="text-xs font-display text-starlight font-bold">
                      {user?.email || 'Guest User'}
                    </p>
                    <p className="text-[10px] font-mono text-nova/60">
                      {profile?.current_chapter ? `Chapter: ${profile.current_chapter}` : 'Polaris Workspace'}
                    </p>
                  </div>
                </div>
                {signOut && (
                  <button
                    type="button"
                    onClick={signOut}
                    className="px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 text-xs font-mono transition-colors flex items-center gap-1"
                  >
                    <LogOut className="w-3 h-3" /> Sign Out
                  </button>
                )}
              </div>
            </div>

            {/* Data Management Section */}
            <div className="space-y-2">
              <h5 className="text-xs font-mono text-nova/80 uppercase tracking-wider">
                Data Portability &amp; Backup
              </h5>
              <p className="text-xs text-nova/70 leading-relaxed">
                Export a complete JSON archive of all your workspace records (tasks, goals, habits, milestones, and settings).
              </p>
              <button
                type="button"
                onClick={downloadBackup}
                className="w-full py-2.5 rounded-lg bg-pulsar/20 border border-pulsar/30 text-pulsar hover:bg-pulsar/30 transition-colors flex items-center justify-center gap-2 text-sm font-medium"
              >
                <Download className="w-4 h-4" /> Download Complete JSON Backup
              </button>
            </div>

            {/* Legal & Privacy Section */}
            <div className="space-y-3 border-t border-pulsar/20 pt-4">
              <h5 className="text-xs font-mono text-gold uppercase tracking-wider flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Legal &amp; Privacy Policies</span>
              </h5>
              <p className="text-xs text-nova/70 leading-relaxed">
                Polaris adheres to strict data privacy and isolation standards. Your data is isolated via Row Level Security and is never used for advertising, tracking, or AI model training.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleOpenLegal('#/privacy')}
                  className="px-3 py-2.5 rounded-lg glass border border-pulsar/30 hover:border-gold/50 text-left transition-colors group flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-gold" />
                    <span className="text-xs text-starlight group-hover:text-gold transition-colors font-medium">
                      Privacy Policy
                    </span>
                  </div>
                  <ExternalLink className="w-3 h-3 text-nova/50 group-hover:text-gold" />
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenLegal('#/terms')}
                  className="px-3 py-2.5 rounded-lg glass border border-pulsar/30 hover:border-gold/50 text-left transition-colors group flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-gold" />
                    <span className="text-xs text-starlight group-hover:text-gold transition-colors font-medium">
                      Terms of Service
                    </span>
                  </div>
                  <ExternalLink className="w-3 h-3 text-nova/50 group-hover:text-gold" />
                </button>
              </div>

              <div className="rounded-lg bg-void/50 border border-pulsar/20 p-3 text-[11px] text-nova/60 space-y-1">
                <p className="text-starlight font-medium">Google API Limited Use Disclosure:</p>
                <p>
                  Polaris complies with the Google API Services User Data Policy, including Limited Use requirements for Google Calendar and Google Tasks integrations.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between pt-3 border-t border-pulsar/30">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-2 text-xs font-mono text-nova/60 hover:text-starlight rounded-lg transition-colors flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-display font-bold rounded-xl bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40 transition-colors flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" /> Save and Close
          </button>
        </div>

        {/* Contact info footer */}
        <div className="text-[11px] text-nova/40 font-mono text-center pt-1 border-t border-pulsar/10">
          <span>Polaris v1.2.82</span>
        </div>
      </div>
    </div>
  )
}

export default SettingsPanel
