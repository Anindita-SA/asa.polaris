import { useState, useEffect, useCallback } from 'react'
import { useAuth } from './useAuth'
import { offlineSelect, offlineUpsert, offlineInsert, offlineUpdate, offlineDelete } from '../lib/offlineApi'

export function useGoogleCalendarSync() {
  const { user, providerToken } = useAuth()
  const [syncedEvents, setSyncedEvents] = useState([])
  const [proposedEvents, setProposedEvents] = useState([])
  const [backups, setBackups] = useState([])
  const [isSyncing, setIsSyncing] = useState(false)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(() => {
    return localStorage.getItem('polaris_auto_sync_gcal') === 'true'
  })
  const [lastSyncedAt, setLastSyncedAt] = useState(() => {
    return localStorage.getItem('polaris_last_gcal_sync') || null
  })

  // Toggle auto sync preference
  const setAutoSync = (enabled) => {
    setAutoSyncEnabled(enabled)
    localStorage.setItem('polaris_auto_sync_gcal', enabled ? 'true' : 'false')
  }

  // Fetch events stored locally / offline
  const fetchSupabaseSchedule = useCallback(async () => {
    if (!user?.id) return
    try {
      const { data, error } = await offlineSelect('calendar_events', { user_id: user.id })

      if (!error && data) {
        const sorted = [...data].sort((a, b) => new Date(a.start_time || 0) - new Date(b.start_time || 0))
        setSyncedEvents(sorted.filter(e => e.status === 'confirmed'))
        setProposedEvents(sorted.filter(e => e.status === 'proposed'))
      }
    } catch (e) {
      console.error('Failed to fetch schedule:', e)
    }
  }, [user?.id])

  // Fetch snapshots/backups
  const fetchBackups = useCallback(async () => {
    if (!user?.id) return
    try {
      const { data, error } = await offlineSelect('calendar_backups', { user_id: user.id })

      if (!error && data) {
        const sorted = [...data].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
        setBackups(sorted)
      }
    } catch (e) {
      console.error('Failed to fetch backups:', e)
    }
  }, [user?.id])

  // Main Sync function: Discover & sync ALL user calendars (10+ sub-calendars) -> Supabase
  const syncNow = useCallback(async () => {
    if (!user?.id || !providerToken) return null

    setIsSyncing(true)
    try {
      // 1. Discover all user sub-calendars
      const calListRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
        headers: { Authorization: `Bearer ${providerToken}` }
      })

      if (!calListRes.ok) throw new Error(`Failed to fetch calendar list (${calListRes.status})`)

      const calListData = await calListRes.json()
      const calendars = calListData.items || [{ id: 'primary', summary: 'Primary' }]

      // Fetch 30 days past and 60 days future across ALL calendars
      const now = new Date()
      const start = new Date(now)
      start.setDate(start.getDate() - 30)
      const end = new Date(now)
      end.setDate(end.getDate() + 60)

      const { data: existingEvents } = await offlineSelect('calendar_events', { user_id: user.id })
      const existingByGcalId = new Map()
      for (const ev of (existingEvents || [])) {
        if (ev.gcal_event_id) {
          existingByGcalId.set(ev.gcal_event_id, ev)
        }
      }

      let totalSyncedCount = 0
      const fetchedGcalIds = new Set()
      const failedCalendars = new Set()

      // 2. Fetch events from each calendar in parallel
      await Promise.all(calendars.map(async (cal) => {
        const calendarName = cal.summary || 'Primary'
        try {
          const res = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?timeMin=${start.toISOString()}&timeMax=${end.toISOString()}&singleEvents=true&orderBy=startTime`,
            { headers: { Authorization: `Bearer ${providerToken}` } }
          )

          if (!res.ok) {
            failedCalendars.add(calendarName)
            return
          }

          const data = await res.json()
          const gcalItems = data.items || []
          totalSyncedCount += gcalItems.length

          // Upsert into Supabase calendar_events
          for (const item of gcalItems) {
            if (!item.id || item.status === 'cancelled') continue

            const isAllDay = !item.start?.dateTime
            const startTime = item.start?.dateTime || item.start?.date
            const endTime = item.end?.dateTime || item.end?.date

            if (!startTime || !endTime) continue

            fetchedGcalIds.add(item.id)
            const existing = existingByGcalId.get(item.id)

            await offlineUpsert('calendar_events', {
              ...(existing?.id ? { id: existing.id } : {}),
              user_id: user.id,
              gcal_event_id: item.id,
              summary: item.summary || '(No title)',
              description: item.description || '',
              start_time: new Date(startTime).toISOString(),
              end_time: new Date(endTime).toISOString(),
              is_all_day: isAllDay,
              color_id: item.colorId || cal.colorId || null,
              location: calendarName ? `[${calendarName}] ${item.location || ''}`.trim() : (item.location || null),
              source: 'gcal',
              status: 'confirmed',
              raw_payload: { ...item, calendar_name: calendarName },
              updated_at: new Date().toISOString()
            })
          }
        } catch (calErr) {
          failedCalendars.add(calendarName)
          console.warn(`Failed to sync calendar ${calendarName}:`, calErr)
        }
      }))

      // 3. Prune stale future 'gcal' events that no longer exist in Google Calendar
      let prunedCount = 0
      for (const ev of (existingEvents || [])) {
        if (ev.source !== 'gcal' || !ev.gcal_event_id) continue
        const evStart = new Date(ev.start_time)
        if (Number.isNaN(evStart.getTime()) || evStart < now || evStart > end) continue
        if (fetchedGcalIds.has(ev.gcal_event_id)) continue
        const evCalName = ev.raw_payload?.calendar_name
        if (evCalName && failedCalendars.has(evCalName)) continue

        await offlineDelete('calendar_events', { id: ev.id, user_id: user.id })
        prunedCount += 1
      }

      const timestamp = new Date().toLocaleTimeString()
      setLastSyncedAt(timestamp)
      localStorage.setItem('polaris_last_gcal_sync', timestamp)

      await fetchSupabaseSchedule()
      return { count: totalSyncedCount, calendarCount: calendars.length, prunedCount }
    } catch (e) {
      console.error('Multi-calendar sync error:', e)
      return { error: e.message }
    } finally {
      setIsSyncing(false)
    }
  }, [user?.id, providerToken, fetchSupabaseSchedule])

  // Create full snapshot backup (.ICS + Supabase entry)
  const createBackup = useCallback(async (customName) => {
    if (!user?.id) return

    const { data: allEvents } = await offlineSelect('calendar_events', { user_id: user.id })

    const name = customName || `Schedule Snapshot ${new Date().toLocaleDateString('en-GB')} ${new Date().toLocaleTimeString()}`
    const events = allEvents || []

    // Build RFC 5545 ICS string
    let icsLines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Polaris Ecosystem//Calendar Backup//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${name}`
    ]

    events.forEach(e => {
      const dtStart = new Date(e.start_time).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
      const dtEnd = new Date(e.end_time).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
      icsLines.push('BEGIN:VEVENT')
      icsLines.push(`UID:${e.id}@polaris.app`)
      icsLines.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`)
      icsLines.push(`DTSTART:${dtStart}`)
      icsLines.push(`DTEND:${dtEnd}`)
      icsLines.push(`SUMMARY:${e.summary || 'Event'}`)
      if (e.description) icsLines.push(`DESCRIPTION:${e.description.replace(/\n/g, '\\n')}`)
      icsLines.push('END:VEVENT')
    })

    icsLines.push('END:VCALENDAR')
    const rawIcs = icsLines.join('\r\n')

    // Insert into Supabase calendar_backups
    await offlineInsert('calendar_backups', {
        user_id: user.id,
        snapshot_name: name,
        event_count: events.length,
        raw_ics_content: rawIcs
    })

    // Trigger local download
    const blob = new Blob([rawIcs], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${name.replace(/[/\\?%*:|"<> ]/g, '_')}.ics`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    await fetchBackups()
  }, [user?.id, fetchBackups])

  // Approve a proposed event (Commit to confirmed status)
  const approveProposedEvent = async (eventId) => {
    if (!user?.id) return
    await offlineUpdate('calendar_events', { id: eventId, user_id: user.id }, { status: 'confirmed', updated_at: new Date().toISOString() })
    await fetchSupabaseSchedule()
  }

  // Reject a proposed event
  const rejectProposedEvent = async (eventId) => {
    if (!user?.id) return
    await offlineDelete('calendar_events', { id: eventId, user_id: user.id })
    await fetchSupabaseSchedule()
  }

  // Find or create dedicated secondary "Polaris" subcalendar (never writes to 'primary')
  const createPolarisFocusBlock = useCallback(async ({ title, startIso, endIso, description = '' }) => {
    if (!user?.id) {
      return { error: 'Please sign in to block focus time in Google Calendar.' }
    }
    if (!providerToken) {
      return { error: 'Google Calendar is disconnected or your token expired. Please reconnect Google Calendar in Settings.' }
    }
    if (!title || !startIso || !endIso) {
      return { error: 'Focus block requires title, start time, and end time.' }
    }

    try {
      const calListRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
        headers: { Authorization: `Bearer ${providerToken}` }
      })

      if (calListRes.status === 401 || calListRes.status === 403) {
        return { error: 'Google Calendar session expired or lacks permission. Please reconnect Google Calendar in Settings.' }
      }
      if (!calListRes.ok) {
        return { error: `Failed to list Google Calendars (${calListRes.status}).` }
      }

      const calListData = await calListRes.json()
      let polarisCal = (calListData.items || []).find(
        (c) => !c.primary && (c.summary || '').trim().toLowerCase() === 'polaris'
      )

      if (!polarisCal) {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        const createCalRes = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${providerToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            summary: 'Polaris',
            description: 'Polaris Hyperfocus & Deep Work Blocks',
            timeZone
          })
        })

        if (createCalRes.status === 401 || createCalRes.status === 403) {
          return { error: 'Google Calendar session expired or lacks calendar creation permission. Please reconnect Google Calendar.' }
        }
        if (!createCalRes.ok) {
          return { error: `Failed to create Polaris subcalendar (${createCalRes.status}).` }
        }
        polarisCal = await createCalRes.json()
      }

      const insertRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(polarisCal.id)}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${providerToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            summary: title,
            description: description || 'Polaris Hyperfocus Anchor',
            start: { dateTime: startIso },
            end: { dateTime: endIso }
          })
        }
      )

      if (insertRes.status === 401 || insertRes.status === 403) {
        return { error: 'Google Calendar session expired. Please reconnect Google Calendar in Settings.' }
      }
      if (!insertRes.ok) {
        return { error: `Failed to create focus block (${insertRes.status}).` }
      }

      const createdEvent = await insertRes.json()
      await offlineUpsert('calendar_events', {
        user_id: user.id,
        gcal_event_id: createdEvent.id,
        summary: createdEvent.summary || title,
        description: createdEvent.description || description || '',
        start_time: new Date(createdEvent.start?.dateTime || startIso).toISOString(),
        end_time: new Date(createdEvent.end?.dateTime || endIso).toISOString(),
        is_all_day: false,
        color_id: createdEvent.colorId || polarisCal.colorId || null,
        location: '[Polaris]',
        source: 'gcal',
        status: 'confirmed',
        raw_payload: { ...createdEvent, calendar_name: 'Polaris' },
        updated_at: new Date().toISOString()
      })

      await fetchSupabaseSchedule()
      return { event: createdEvent, calendarId: polarisCal.id, error: null }
    } catch (e) {
      console.error('Failed to create Polaris focus block:', e)
      return { error: e?.message || 'Unexpected error creating Google Calendar focus block.' }
    }
  }, [user?.id, providerToken, fetchSupabaseSchedule])

  // Initial load & Auto-sync effect
  useEffect(() => {
    if (user?.id) {
      fetchSupabaseSchedule()
      fetchBackups()
      if (autoSyncEnabled && providerToken) {
        syncNow()
      }
    }
  }, [user?.id, providerToken, autoSyncEnabled])

  return {
    syncedEvents,
    proposedEvents,
    backups,
    isSyncing,
    autoSyncEnabled,
    lastSyncedAt,
    setAutoSync,
    syncNow,
    createBackup,
    createPolarisFocusBlock,
    approveProposedEvent,
    rejectProposedEvent,
    refetch: fetchSupabaseSchedule
  }
}


