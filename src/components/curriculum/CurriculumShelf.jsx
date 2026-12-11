import { useState, useEffect, useRef } from 'react'
import { offlineSelect, offlineInsert } from '../../lib/offlineApi'
import { useAuth } from '../../hooks/useAuth'
import { BookOpen, Plus, Sparkles } from 'lucide-react'
import BookSpine from './BookSpine'
import CurriculumView from './CurriculumView'
import MediaLog from './MediaLog'
import { CURRICULUM_CATEGORIES, SEED_CURRICULA, SEED_MEDIA_LOG } from '../../data/curriculumDefaults'

const TABS = [
  { id: 'Career',      label: 'Career',      color: '#3B82F6' },
  { id: 'Academic',    label: 'Academic',     color: '#8B5CF6' },
  { id: 'Self',        label: 'Self',         color: '#10B981' },
  { id: 'Media & Lit', label: 'Media & Lit',  color: '#F59E0B' },
]

const CurriculumShelf = () => {
  const { user } = useAuth()
  const [activeTab, setActiveTabState] = useState(() => {
    try {
      return localStorage.getItem('polaris_curriculum_tab') || 'Career'
    } catch {
      return 'Career'
    }
  })

  const setActiveTab = (tab) => {
    setActiveTabState(tab)
    try {
      localStorage.setItem('polaris_curriculum_tab', tab)
    } catch (e) {}
  }
  const [categories, setCategories] = useState([])
  const [curricula, setCurricula] = useState([])
  const [selectedCurriculum, setSelectedCurriculum] = useState(null)
  const [addingCurriculum, setAddingCurriculum] = useState(false)
  const [newForm, setNewForm] = useState({ title: '', description: '', estimated_hours: '' })
  const [seeding, setSeeding] = useState(false)
  const [flippingId, setFlippingId] = useState(null)
  const shelfRef = useRef(null)
  const reconcilingAcademicRef = useRef(null)

  // Horizontal scroll via mouse wheel
  useEffect(() => {
    const el = shelfRef.current
    if (!el) return
    const handler = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
      }
    }
    el.addEventListener('wheel', handler, { passive: false })
    return () => el.removeEventListener('wheel', handler)
  }, [curricula])

  const seedLibrary = async () => {
    if (!user?.id || seeding) return
    setSeeding(true)
    try {
      const catMap = {}
      for (const cat of CURRICULUM_CATEGORIES) {
        const { data: ins } = await offlineInsert('curriculum_categories', {
          user_id: user.id, title: cat.title, accent_color: cat.accent_color, position: cat.position,
        })
        const insItem = ins?.[0] || ins
        if (insItem) catMap[insItem.title] = insItem.id
      }
      for (let i = 0; i < SEED_CURRICULA.length; i++) {
        const c = SEED_CURRICULA[i]
        const categoryId = catMap[c.category]
        if (!categoryId) continue
        const { data: curr } = await offlineInsert('curricula', {
          user_id: user.id, category_id: categoryId, title: c.title,
          description: c.description, estimated_hours: c.estimated_hours, position: i,
        })
        const currItem = curr?.[0] || curr
        if (!currItem?.id) continue
        if (c.topics?.length) {
          for (let idx = 0; idx < c.topics.length; idx++) {
            const t = c.topics[idx]
            await offlineInsert('curriculum_topics', {
              user_id: user.id, curriculum_id: currItem.id, title: t.title,
              estimated_hours: t.estimated_hours || null,
              is_recommended_next: t.is_recommended_next || false, position: idx,
            })
          }
        }
        if (c.resources?.length) {
          for (const r of c.resources) {
            await offlineInsert('curriculum_resources', {
              user_id: user.id, curriculum_id: currItem.id, title: r.title,
              author: r.author || null, resource_type: r.resource_type || 'book', url: r.url || null,
            })
          }
        }
      }
      for (const m of SEED_MEDIA_LOG) {
        await offlineInsert('media_log', { user_id: user.id, ...m })
      }
      fetchAll()
    } catch (e) { console.error('Seed error:', e) }
    finally { setSeeding(false) }
  }

  useEffect(() => {
    if (user?.id) fetchAll()
  }, [user?.id, activeTab])

  const fetchAll = async () => {
    if (!user?.id) return
    const { data: catsData } = await offlineSelect('curriculum_categories', { user_id: user.id })
    const cats = [...(catsData || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
    setCategories(cats || [])

    const cat = (cats || []).find(c => c.title === activeTab)
    if (!cat) { setCurricula([]); return }

    const { data: currsData } = await offlineSelect('curricula', { category_id: cat.id, user_id: user.id })
    let currs = [...(currsData || [])].sort((a, b) => (a.position || 0) - (b.position || 0))

    // Auto-seed or reconcile Reinforcement Learning & Research Methodology under Academic
    if (activeTab === 'Academic' && cat.id) {
      const rlSeed = SEED_CURRICULA.find(
        c => c.category === 'Academic' && c.title === 'Reinforcement Learning & Research Methodology'
      )
      if (rlSeed) {
        const normalizedTargetTitle = rlSeed.title.toLowerCase().trim()
        const reconcileAcademicRl = async () => {
          const { data: latestCurrsData } = await offlineSelect('curricula', { category_id: cat.id, user_id: user.id })
          const latestCurrs = [...(latestCurrsData || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
          const existingRl = latestCurrs.find(c => (c.title || '').toLowerCase().trim() === normalizedTargetTitle)

          if (!existingRl) {
            const { data: newCurr } = await offlineInsert('curricula', {
              user_id: user.id,
              category_id: cat.id,
              title: rlSeed.title,
              description: rlSeed.description,
              estimated_hours: rlSeed.estimated_hours,
              position: latestCurrs.length,
            })
            const currItem = newCurr?.[0] || newCurr

            if (currItem?.id) {
              if (rlSeed.topics?.length) {
                for (let idx = 0; idx < rlSeed.topics.length; idx++) {
                  const t = rlSeed.topics[idx]
                  await offlineInsert('curriculum_topics', {
                    user_id: user.id,
                    curriculum_id: currItem.id,
                    title: t.title,
                    estimated_hours: t.estimated_hours || null,
                    is_recommended_next: t.is_recommended_next || false,
                    position: idx,
                  })
                }
              }
              if (rlSeed.resources?.length) {
                for (const r of rlSeed.resources) {
                  await offlineInsert('curriculum_resources', {
                    user_id: user.id,
                    curriculum_id: currItem.id,
                    title: r.title,
                    author: r.author || null,
                    resource_type: r.resource_type || 'book',
                    url: r.url || null,
                  })
                }
              }
            }
          } else if (rlSeed.topics?.length) {
            const { data: existingTopicsData } = await offlineSelect('curriculum_topics', {
              curriculum_id: existingRl.id,
              user_id: user.id,
            })
            const existingTopics = existingTopicsData || []
            const existingTitles = new Set(existingTopics.map(t => (t.title || '').toLowerCase().trim()))
            let currentPosition = existingTopics.length > 0
              ? Math.max(...existingTopics.map(t => t.position || 0)) + 1
              : 0

            for (const t of rlSeed.topics) {
              const normalizedTopic = (t.title || '').toLowerCase().trim()
              if (normalizedTopic && !existingTitles.has(normalizedTopic)) {
                await offlineInsert('curriculum_topics', {
                  user_id: user.id,
                  curriculum_id: existingRl.id,
                  title: t.title,
                  estimated_hours: t.estimated_hours || null,
                  is_recommended_next: t.is_recommended_next || false,
                  position: currentPosition++,
                })
                existingTitles.add(normalizedTopic)
              }
            }
          }
        }

        try {
          if (!reconcilingAcademicRef.current) {
            reconcilingAcademicRef.current = reconcileAcademicRl().finally(() => {
              reconcilingAcademicRef.current = null
            })
          }
          await reconcilingAcademicRef.current
          const { data: refetched } = await offlineSelect('curricula', { category_id: cat.id, user_id: user.id })
          currs = [...(refetched || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
        } catch (e) {
          console.warn('Auto-reconcile RL & Research curriculum error:', e)
        }
      }
    }

    if (currs?.length) {
      const currIds = new Set(currs.map(c => c.id))
      const { data: topicsData } = await offlineSelect('curriculum_topics', { user_id: user.id })
      const topics = (topicsData || []).filter(t => currIds.has(t.curriculum_id))
      const topicMap = {}
      topics.forEach(t => {
        if (!topicMap[t.curriculum_id]) topicMap[t.curriculum_id] = { total: 0, done: 0 }
        topicMap[t.curriculum_id].total++
        if (t.status === 'done') topicMap[t.curriculum_id].done++
      })
      currs.forEach(c => {
        c._topicCount = topicMap[c.id]?.total || 0
        c._doneCount = topicMap[c.id]?.done || 0
      })
    }
    setCurricula(currs || [])
  }

  const openBook = (curriculum) => {
    setFlippingId(curriculum.id)
    setTimeout(() => {
      setSelectedCurriculum(curriculum)
      setFlippingId(null)
    }, 500)
  }

  const addCurriculum = async () => {
    if (!newForm.title.trim() || !user?.id) return
    const cat = categories.find(c => c.title === activeTab)
    if (!cat) return
    await offlineInsert('curricula', {
      user_id: user.id, category_id: cat.id, title: newForm.title,
      description: newForm.description || null,
      estimated_hours: parseInt(newForm.estimated_hours) || null,
      position: curricula.length,
    })
    setNewForm({ title: '', description: '', estimated_hours: '' })
    setAddingCurriculum(false)
    fetchAll()
  }

  const tabColor = TABS.find(t => t.id === activeTab)?.color || '#3B82F6'

  // Interior view - matches other pages' layout
  if (selectedCurriculum) {
    return (
      <div className="h-full overflow-y-auto p-6 relative">
        <CurriculumView
          curriculum={selectedCurriculum}
          accentColor={tabColor}
          onBack={() => { setSelectedCurriculum(null); fetchAll() }}
        />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden relative">
      {/* Header - matches other pages */}
      <div className="p-6 pb-0">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BookOpen className="w-5 h-5" style={{ color: tabColor }} />
            <h2 className="font-display text-xl font-bold text-starlight">Personal Curriculum</h2>
          </div>
          {activeTab !== 'Media & Lit' && (
            <button onClick={() => setAddingCurriculum(true)}
              className="glass border border-pulsar/30 text-nova/60 hover:text-starlight hover:bg-stardust/30 transition-all rounded-lg px-4 py-2 text-sm font-body flex items-center gap-2">
              <Plus className="w-4 h-4" /> New Book
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 sm:px-6 pt-4">
        <div className="max-w-4xl mx-auto flex border-b border-pulsar/30 overflow-x-auto scrollbar-hide">
          {TABS.map(tab => (
            <button key={tab.id} onClick={() => { setActiveTab(tab.id); setSelectedCurriculum(null) }}
              className={`flex-1 min-w-[80px] shrink-0 py-3 text-base sm:text-lg font-display transition-all border-b-2 ${
                activeTab === tab.id ? 'text-starlight font-bold' : 'text-nova/60 hover:text-starlight border-transparent'
              }`}
              style={activeTab === tab.id ? { borderBottomColor: tab.color, color: tab.color } : {}}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === 'Media & Lit' ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="max-w-4xl mx-auto">
              <MediaLog />
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-center">
            {/* Add curriculum form */}
            {addingCurriculum && (
              <div className="px-4 sm:px-6">
                <div className="max-w-4xl mx-auto glass border border-dashed border-pulsar/40 rounded-xl p-4 space-y-3 mb-4">
                  <input type="text" placeholder="Curriculum title..." value={newForm.title}
                    onChange={e => setNewForm(p => ({ ...p, title: e.target.value }))}
                    onKeyDown={e => e.key === 'Enter' && addCurriculum()}
                    className="w-full bg-transparent border-b border-pulsar/40 text-sm text-starlight outline-none focus:border-pulsar font-body pb-1" autoFocus />
                  <input type="text" placeholder="Description (optional)" value={newForm.description}
                    onChange={e => setNewForm(p => ({ ...p, description: e.target.value }))}
                    className="w-full bg-transparent border-b border-pulsar/30 text-xs text-nova/60 outline-none font-body pb-1" />
                  <div className="flex gap-3 items-center">
                    <input type="number" placeholder="Est. hours" value={newForm.estimated_hours}
                    onChange={e => setNewForm(p => ({ ...p, estimated_hours: e.target.value }))}
                    className="w-24 bg-transparent border-b border-pulsar/30 text-xs text-nova/60 outline-none font-mono pb-1" />
                    <button onClick={addCurriculum} className="px-4 py-1.5 text-xs font-mono uppercase tracking-wider rounded-lg" style={{ background: `${tabColor}20`, color: tabColor, border: `1px solid ${tabColor}40` }}>Add</button>
                    <button onClick={() => setAddingCurriculum(false)} className="text-nova/60 text-xs hover:text-starlight transition-colors">Cancel</button>
                  </div>
                </div>
              </div>
            )}

            {/* Bookshelf - single horizontal scrollable row */}
            {curricula.length > 0 ? (
              <div className="flex flex-col items-center">
                <div
                  ref={shelfRef}
                  className="w-full overflow-x-auto scrollbar-hide"
                  style={{ scrollBehavior: 'smooth' }}
                >
                  <div className="flex gap-8 px-4 sm:px-16 py-10 w-max">
                    {curricula.map(c => (
                      <BookSpine
                        key={c.id}
                        curriculum={c}
                        accentColor={tabColor}
                        isFlipping={flippingId === c.id}
                        onClick={openBook}
                      />
                    ))}
                  </div>
                </div>

                {/* Shelf edge - decorative line */}
                <div className="w-full max-w-4xl mx-auto px-4 sm:px-16">
                  <div className="h-[2px] rounded-full" style={{ backgroundColor: `${tabColor}25` }} />
                </div>
              </div>
            ) : !addingCurriculum && (
              <div className="text-center py-16 text-nova/60/50 font-body">
                <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-30" />
                <p className="text-sm">No curricula yet for {activeTab}.</p>
                {categories.length === 0 ? (
                  <button onClick={seedLibrary} disabled={seeding}
                    className="mt-4 flex items-center gap-2 mx-auto px-5 py-2.5 rounded-xl font-display text-sm transition-all bg-pulsar/20 text-pulsar border border-pulsar/30 hover:bg-pulsar/30 disabled:opacity-50">
                    <Sparkles className="w-4 h-4" /> {seeding ? 'Seeding...' : 'Seed Library'}
                  </button>
                ) : (
                  <p className="text-xs mt-1">Click "New Book" to start your collection.</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default CurriculumShelf
