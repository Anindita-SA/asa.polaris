import React, { useState, useEffect, useRef, useMemo, lazy, Suspense, Component } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useRecurringTasks } from '../hooks/useRecurringTasks'
import { useMorningBrief } from '../hooks/useMorningBrief'
import { useMorningSequence } from '../hooks/useMorningSequence'
import { useNotificationSettings } from '../hooks/useNotificationSettings'
import { useAuth } from '../hooks/useAuth'
import { offlineSelect } from '../lib/offlineApi'
import { getLocalDateStr } from '../data/blueprintSchedule'
import HUD from '../components/layout/HUD'
import Starfield from '../components/layout/Starfield'
import ConstellationGraph from '../components/graph/ConstellationGraph'
import NodePanel from '../components/panels/NodePanel'
import AnchorPanel from '../components/anchor/AnchorPanel'
import ProgressDashboard from '../components/widgets/ProgressDashboard'
import PomodoroTimer from '../components/widgets/PomodoroTimer'
import RemindersPanel from '../components/panels/RemindersPanel'
import BottomNav from '../components/layout/BottomNav'
import BottomSheet from '../components/layout/BottomSheet'
import SparkPopup from '../components/widgets/SparkPopup'
import MorningFocusPopup from '../components/modals/MorningFocusPopup'
import EodCheckinPopup from '../components/modals/EodCheckinPopup'

const DayGuideView = lazy(() => import('../components/views/DayGuideView'))
const FocusBoard = lazy(() => import('../components/panels/FocusBoard'))
const GoalsPanel = lazy(() => import('../components/widgets/GoalsPanel'))
const Timeline = lazy(() => import('../components/panels/Timeline'))
const Journal = lazy(() => import('../components/journal/Journal'))
const CalendarView = lazy(() => import('../components/panels/CalendarView'))
const Curriculum = lazy(() => import('../components/panels/Curriculum'))
const FitnessBridge = lazy(() => import('../components/panels/FitnessBridge'))

const ViewFallback = () => (
  <div className="flex items-center justify-center h-full w-full">
    <div className="text-center space-y-2">
      <div className="w-2 h-2 rounded-full bg-pulsar mx-auto animate-ping" />
      <p className="font-display text-nova/60 text-xs tracking-wider">Loading view...</p>
    </div>
  </div>
)

class ChunkErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    console.error('[Dashboard] Chunk error caught:', error, errorInfo)
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null })
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full w-full p-6 text-center space-y-3">
          <div className="p-3 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400">
            <RefreshCw className="w-6 h-6 animate-spin" />
          </div>
          <h3 className="font-display text-sm font-bold text-starlight">Updating Feature View...</h3>
          <p className="text-xs text-nova/60 max-w-sm font-body">
            A new version or updated chunk was detected. Click below to refresh with the latest updates.
          </p>
          <button
            onClick={this.handleReload}
            className="px-4 py-2 text-xs font-mono bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 border border-amber-500/40 rounded-xl transition-all cursor-pointer"
          >
            Refresh Feature
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

const Dashboard = () => {
  const { user } = useAuth()
  useRecurringTasks()
  useMorningBrief()
  const { stage, briefItems, markSparkSeen } = useMorningSequence()
  const { settings: notificationSettings } = useNotificationSettings()

  const initialQueryState = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const tabParam = params.get('tab')
      const eodParam = params.get('eod')
      return {
        tab: tabParam === 'fuel' || tabParam === 'fitness' ? 'fitness' : null,
        openEod: eodParam === '1'
      }
    } catch {
      return { tab: null, openEod: false }
    }
  }, [])

  const [activeView, setActiveViewState] = useState(() => {
    if (initialQueryState.tab) {
      try {
        localStorage.setItem('polaris_active_view', initialQueryState.tab)
      } catch {}
      return initialQueryState.tab
    }
    try {
      const stored = localStorage.getItem('polaris_active_view')
      if (stored === 'reach_out') {
        localStorage.setItem('polaris_active_view', 'fitness')
        return 'fitness'
      }
      return stored || 'graph'
    } catch {
      return 'graph'
    }
  })

  const [forcedModal, setForcedModal] = useState(() => (initialQueryState.openEod ? 'eod' : null))
  const [modalRefreshTick, setModalRefreshTick] = useState(0)

  useEffect(() => {
    const handleOpenMorning = () => setForcedModal('morning')
    const handleOpenEod = () => setForcedModal('eod')
    window.addEventListener('open-morning-focus', handleOpenMorning)
    window.addEventListener('open-eod-checkin', handleOpenEod)
    return () => {
      window.removeEventListener('open-morning-focus', handleOpenMorning)
      window.removeEventListener('open-eod-checkin', handleOpenEod)
    }
  }, [])

  const activeModal = useMemo(() => {
    if (forcedModal === 'eod') return 'eod'
    if (forcedModal === 'morning') return 'morning'
    if (stage === 'spark') return 'spark'

    try {
      const today = getLocalDateStr()
      const eodHour = Number(notificationSettings?.eodPopupHour) || 21
      const currentHour = new Date().getHours()
      const morningDone = localStorage.getItem('polaris_morning_focus_date') === today
      const eodDone = localStorage.getItem('polaris_eod_checkin_date') === today

      if (currentHour < eodHour && !morningDone) {
        return 'morning'
      }
      if (currentHour >= eodHour && !eodDone) {
        return 'eod'
      }
    } catch {}
    return null
  }, [forcedModal, stage, notificationSettings?.eodPopupHour, modalRefreshTick])

  const setActiveView = (view) => {
    setActiveViewState(view)
    try {
      localStorage.setItem('polaris_active_view', view)
    } catch (e) {}
  }

  useEffect(() => {
    const handleNavTaskDetails = (e) => {
      const taskId = e?.detail?.taskId;
      if (taskId) {
        try {
          sessionStorage.setItem('polaris_pending_nav_task_id', taskId);
        } catch (err) {}
      }
      setActiveView('day_guide');
      setMobileSheet(null);
    };
    window.addEventListener('nav-task-details', handleNavTaskDetails);
    return () => {
      window.removeEventListener('nav-task-details', handleNavTaskDetails);
    };
  }, []);

  const [rightPanelOpen, setRightPanelOpen] = useState(true)
  const [selectedNode, setSelectedNode] = useState(null)
  const [anchorCollapsed, setAnchorCollapsed] = useState(true)
  const [mobileSheet, setMobileSheet] = useState(null) // 'reminders', 'anchor', 'timer', null
  const graphRef = useRef(null)
  const refreshGraph = () => graphRef.current?.refresh()

  const jumpToNode = async (nodeId) => {
    const { data } = await offlineSelect('nodes', { id: nodeId, user_id: user?.id })
    const node = data?.[0]
    if (node) {
      setSelectedNode(node)
      setActiveView('graph')
    }
  }

  const renderView = () => {
    let content = null
    switch (activeView) {
      case 'day_guide': content = <DayGuideView />; break
      case 'focus': content = <FocusBoard />; break
      case 'goals': content = <GoalsPanel filterNodeId={selectedNode?.id} onJumpToNode={jumpToNode} />; break
      case 'timeline': content = <Timeline filterNodeId={selectedNode?.id} onJumpToNode={jumpToNode} />; break
      case 'journal': content = <Journal />; break
      case 'calendar': content = <CalendarView />; break
      case 'curriculum': content = <Curriculum />; break
      case 'reach_out': content = <FitnessBridge defaultSubTab="reach_out" />; break
      case 'fitness': content = <FitnessBridge />; break
      default: content = null
    }
    return content ? (
      <Suspense key={activeView} fallback={<ViewFallback />}>
        {content}
      </Suspense>
    ) : null
  }

  return (
    <div className="relative h-[100dvh] min-h-[100dvh] w-full overflow-hidden flex flex-col">
      <Starfield />
      <div className="relative z-50">
        <HUD activeView={activeView} setActiveView={setActiveView} />
      </div>

      <div className="relative z-10 flex-1 flex mt-14 overflow-hidden">
        {/* Left column (Desktop only, handles own toggle inside) */}
        <AnchorPanel collapsed={anchorCollapsed} onToggle={() => setAnchorCollapsed(v => !v)} onOpenDayGuide={() => setActiveView('day_guide')} />

        {/* Right Panel Floating Toggle Button (Desktop only) */}
        <button onClick={() => setRightPanelOpen(v => !v)} className="hidden md:flex absolute right-2 top-3 z-50 glass border border-pulsar/40 rounded-full w-9 h-9 items-center justify-center text-nova/60 hover:text-starlight shadow-xl transition-transform hover:scale-105 cursor-pointer">
          {rightPanelOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        {/* Center column (Canvas / Views) */}
        <div className="flex-1 relative overflow-hidden pb-16 md:pb-0">
          <div className={`absolute inset-0 transition-opacity duration-300 ${activeView === 'graph' ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}>
            <ConstellationGraph ref={graphRef} onNodeSelect={setSelectedNode} isActive={activeView === 'graph'} />
          </div>

          {activeView !== 'graph' && (
            <div className="absolute inset-0 overflow-hidden">
              <ChunkErrorBoundary key={activeView}>
                {renderView()}
              </ChunkErrorBoundary>
            </div>
          )}
        </div>

        {/* Mobile Full Screen Node Overlay */}
        <div className="md:hidden">
          {activeView === 'graph' && selectedNode && (
            <div className="fixed inset-0 z-[45] glass flex flex-col pt-14">
              <NodePanel node={selectedNode} onClose={() => setSelectedNode(null)} onRefreshGraph={refreshGraph} />
            </div>
          )}
        </div>

        {/* Right column slot (Fixed 320px = w-80 on Desktop, hidden on Mobile) */}
        <div className={`hidden md:flex flex-shrink-0 glass z-20 flex-col relative overflow-hidden transition-all duration-300 ${rightPanelOpen ? 'w-80 border-l border-pulsar/30' : 'w-0 opacity-0 border-l-0'}`}>
          <div className="flex-1 relative overflow-y-auto scrollbar-hide">
            {activeView === 'graph' && selectedNode ? (
              <NodePanel node={selectedNode} onClose={() => setSelectedNode(null)} onRefreshGraph={refreshGraph} />
            ) : (
              <RemindersPanel onOpenDayGuide={() => setActiveView('day_guide')} />
            )}
          </div>

          {/* Pomodoro Timer pinned to bottom on desktop */}
          <div className="flex-shrink-0 border-t border-pulsar/30">
            <PomodoroTimer />
          </div>
        </div>

        {/* Mobile Detail Drawers */}
        <BottomSheet 
          isOpen={Boolean(mobileSheet)} 
          onClose={() => setMobileSheet(null)}
          title={mobileSheet === 'reminders' ? 'Reminders & Daily Tasks' : mobileSheet === 'anchor' ? 'Clarity Anchor' : mobileSheet === 'timer' ? 'Focus Timer' : ''}
        >
          {mobileSheet === 'reminders' && (
            <RemindersPanel onOpenDayGuide={() => { setMobileSheet(null); setActiveView('day_guide'); }} />
          )}
          {mobileSheet === 'anchor' && (
            <AnchorPanel mobile={true} onOpenDayGuide={() => { setMobileSheet(null); setActiveView('day_guide'); }} />
          )}
          {mobileSheet === 'timer' && (
            <div className="py-2">
              <PomodoroTimer />
            </div>
          )}
        </BottomSheet>

      </div>
      
      {activeModal === 'spark' && (
        <SparkPopup 
          items={(briefItems || []).filter(item => item.type === 'news' || (!item.type && !item.hardware_opportunity_id))}
          onDismiss={() => {
            markSparkSeen()
            try {
              sessionStorage.setItem('polaris_pending_day_guide_tab', 'brief')
            } catch (e) {}
            setActiveView('day_guide')
            setTimeout(() => window.dispatchEvent(new CustomEvent('nav-day-brief')), 50)
          }}
        />
      )}

      {activeModal === 'morning' && (
        <MorningFocusPopup
          onDismiss={() => {
            setForcedModal(null)
            setModalRefreshTick((t) => t + 1)
          }}
        />
      )}

      {activeModal === 'eod' && (
        <EodCheckinPopup
          onDismiss={() => {
            setForcedModal(null)
            setModalRefreshTick((t) => t + 1)
          }}
        />
      )}

      <BottomNav 
        activeView={activeView} 
        setActiveView={setActiveView} 
        onOpenAnchor={() => setMobileSheet('anchor')}
        onOpenReminders={() => setMobileSheet('reminders')}
      />
    </div>
  )
}

export default Dashboard
