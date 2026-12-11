import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3'
import Parser from 'npm:rss-parser'
import { extractJsonFromLlm, getBestGroqModel, generateWithFallback } from '../_shared/llm_utils.ts'
import { opportunitiesPrompt } from '../_shared/personal_prompts.ts'
import {
  syncAndRotateWindow,
  buildFirecrawlOpportunityQuery,
  incrementCategoryFetchCounts,
  matchCanonicalCategory
} from '../_shared/scout_tracker.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    let body: any = {}
    try {
      const text = await req.text()
      if (text) {
        body = JSON.parse(text)
      }
    } catch (_) {
      body = {}
    }
    const force = Boolean(body?.force)
    const manual = Boolean(body?.manual)

    const firecrawlApiKey = Deno.env.get('FIRECRAWL_API_KEY') || null
    const groqApiKey = Deno.env.get('GROQ_API_KEY') || null
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY') || null
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

    if (!serviceRoleKey) throw new Error('Configuration error: Missing database key')

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const token = authHeader.replace('Bearer ', '')

    // Create admin client bypassing RLS
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    })

    let resolvedUserId: string | null = null

    const isServiceRole = (token === serviceRoleKey)
    const adminOverride = isServiceRole && (body?.admin_override === true || body?.force_admin === true)

    if (!isServiceRole) {
      const { data: { user: callerUser }, error: authErr } = await supabaseAdmin.auth.getUser(token)
      if (authErr || !callerUser) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      resolvedUserId = callerUser.id
    } else {
      const envTarget = Deno.env.get('TARGET_USER_ID')
      if (envTarget) {
        resolvedUserId = envTarget
      } else {
        const { data: profiles } = await supabaseAdmin.from('profiles').select('id').limit(1)
        if (profiles && profiles.length > 0) {
          resolvedUserId = profiles[0].id
        }
      }
    }

    if (!resolvedUserId) {
      throw new Error('Configuration error: Missing target user')
    }

    const user = { id: resolvedUserId }
    const today = new Date().toLocaleDateString('en-CA')

    const { data: settingsRow, error: settingsErr } = await supabaseAdmin
      .from('user_settings')
      .select('feature_flags')
      .eq('user_id', user.id)
      .limit(1)
      .maybeSingle()

    if (settingsErr) {
      console.warn('Could not read user_settings pause flag:', settingsErr.message || settingsErr)
    }

    const isPaused = settingsRow?.feature_flags?.opportunity_scout_paused === true
    if (isPaused && !manual && !adminOverride) {
      return new Response(JSON.stringify({
        success: true,
        skipped: true,
        paused: true,
        message: 'Opportunity Scout is paused in settings.',
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    if (!adminOverride && !force) {
      const { data: existingBrief } = await supabaseAdmin
        .from('morning_briefs')
        .select('items')
        .eq('user_id', user.id)
        .eq('date', today)
        .maybeSingle()

      const hasOpportunityBrief = Boolean(existingBrief && existingBrief.items?.some((i: any) => i.type === 'opportunity'))

      let hasTodayOpps = false
      if (!hasOpportunityBrief) {
        const { data: todayOpps, error: oppsErr } = await supabaseAdmin
          .from('hardware_opportunities')
          .select('id')
          .eq('user_id', user.id)
          .gte('created_at', `${today}T00:00:00.000Z`)
          .limit(1)

        if (!oppsErr && todayOpps && todayOpps.length > 0) {
          hasTodayOpps = true
        }
      }

      if (hasOpportunityBrief || hasTodayOpps) {
        return new Response(JSON.stringify({
          success: true,
          message: 'Scout already ran for today. Skipping duplicate execution.',
          skipped: true,
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        })
      }
    }

    // Helper function to append previous highly recommended opportunities
    const appendPreviousOpps = async (reason: string) => {
      console.log(`No new opps (${reason}), fetching previous ones...`)
      const { data: previousOpps } = await supabaseAdmin
        .from('hardware_opportunities')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'new')
        .order('created_at', { ascending: false })
        .limit(6)

      // Filter out noisy aggregators or stale placeholder records
      const cleanOpps = (previousOpps || [])
        .filter((o: any) => 
          o.what_offered !== 'Travel and project funding' &&
          !(o.profile_match === 80 && o.acceptance_chance === 60) &&
          !o.project_fit?.startsWith('# Grants and Funding')
        )
        .slice(0, 3)

      if (cleanOpps.length === 0) {
        return new Response(JSON.stringify({ message: `${reason}, and no previous opportunities found` }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        })
      }

      const briefItems = cleanOpps.map((o: any) => ({
        title: o.title,
        url: o.url,
        source_name: 'Previous Scout',
        summary: o.project_fit || 'Highly recommended from previous scout.',
        type: 'opportunity',
        hardware_opportunity_id: o.id,
        is_previous: true,
        profile_match: o.profile_match,
        acceptance_chance: o.acceptance_chance,
        effort: o.effort,
        deadline: o.deadline,
        what_offered: o.what_offered,
        project_fit: o.project_fit
      }))

      const { data: existingBrief } = await supabaseAdmin
        .from('morning_briefs')
        .select('id, items')
        .eq('user_id', user.id)
        .eq('date', today)
        .maybeSingle()

      let insertedCount = 0
      if (existingBrief) {
        const existingItems = existingBrief.items || []
        const existingUrls = new Set(existingItems.map((i: any) => i.url))
        const itemsToAdd = briefItems.filter((item: any) => !existingUrls.has(item.url))

        if (itemsToAdd.length > 0) {
          const updatedItems = [...existingItems, ...itemsToAdd]
          await supabaseAdmin.from('morning_briefs').update({ items: updatedItems }).eq('id', existingBrief.id).eq('user_id', user.id)
          insertedCount = itemsToAdd.length
        }
      } else {
        await supabaseAdmin.from('morning_briefs').insert({
          user_id: user.id, date: today, items: briefItems, seen: false
        })
        insertedCount = briefItems.length
      }

      return new Response(JSON.stringify({ success: true, message: `Appended ${insertedCount} previous opportunities (${reason})` }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    // 1. Opportunity Ingestion (Firecrawl with resilient RSS fallback)
    let searchResults: any[] = []

    const { lowestCountCategories } = await syncAndRotateWindow(supabaseAdmin, user.id, today)

    if (firecrawlApiKey) {
      const query = buildFirecrawlOpportunityQuery(lowestCountCategories)
      console.log('Dynamic Firecrawl opportunity search targeting categories:', lowestCountCategories.join(', '))
      try {
        const firecrawlRes = await fetch('https://api.firecrawl.dev/v1/search', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${firecrawlApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            query: query,
            limit: 8,
            tbs: 'qdr:m', // past month
          })
        })

        if (firecrawlRes.ok) {
          const firecrawlData = await firecrawlRes.json()
          searchResults = firecrawlData.data || []
        } else if (firecrawlRes.status === 402) {
          console.warn('Firecrawl payment required or credit error (status 402): falling back to RSS feeds...')
        } else {
          const errText = await firecrawlRes.text().catch(() => '')
          const lower = errText.toLowerCase()
          if (lower.includes('payment') || lower.includes('credit') || lower.includes('quota') || lower.includes('insufficient')) {
            console.warn('Firecrawl payment required or credit error (status 402): falling back to RSS feeds...')
          } else {
            console.warn('Firecrawl search error:', firecrawlRes.status, errText)
          }
        }
      } catch (crawlErr) {
        console.error("Firecrawl fetch error:", crawlErr)
      }
    }

    // Pre-filter: reject URLs that are obviously not application pages
    const URL_BLOCKLIST_PATTERNS = [
      /substack\.com/i,
      /\/feed\/?$/i,
      /\/category\//i,
      /\/tag\//i,
      /\/archives?\//i,
      /\/listing\//i,
      /grantwatch\.com/i,
      /fws\.gov/i,
      /grants\.gov/i,
      /unv\.org/i
    ]

    searchResults = searchResults.filter(r => {
      const blocked = URL_BLOCKLIST_PATTERNS.some(p => p.test(r.url))
      if (blocked) console.log(`Pre-filter rejected: ${r.url}`)
      return !blocked
    })

    // Multi-Source RSS Fallback if Firecrawl yielded no results
    if (searchResults.length === 0) {
      console.log("Ingesting from curated opportunity RSS feeds...")
      const parser = new Parser({
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
      })
      const opportunityFeeds = [
        { name: 'Opportunity Desk', url: 'https://opportunitydesk.org/feed/' },
        { name: 'FundsForNGOs', url: 'https://www.fundsforngos.org/feed/' }
      ]

      for (const feedConfig of opportunityFeeds) {
        try {
          const feed = await parser.parseURL(feedConfig.url)
          for (const item of (feed.items || []).slice(0, 5)) {
            if (item.title && item.link) {
              const rawDesc = item.contentSnippet || item.content || item.summary || item.title || ''
              const cleanDesc = rawDesc.replace(/<[^>]*>?/gm, '').replace(/\s+/g, ' ').trim()
              searchResults.push({
                title: item.title.trim(),
                url: item.link.trim(),
                description: cleanDesc.length > 350 ? cleanDesc.slice(0, 347) + '...' : cleanDesc,
                source_name: feedConfig.name
              })
            }
          }
        } catch (feedErr) {
          console.warn(`Failed to parse opportunity feed ${feedConfig.name}:`, feedErr)
        }
      }
    }

    if (searchResults.length === 0) {
      return await appendPreviousOpps('No results from Firecrawl or Opportunity Feeds')
    }

    // 2. Query LLM with Learned Rejection Feedback
    const { data: rejectedFeedback } = await supabaseAdmin
      .from('hardware_opportunities')
      .select('title, rejection_reason')
      .eq('user_id', user.id)
      .eq('status', 'rejected')
      .not('rejection_reason', 'is', null)
      .order('rejected_at', { ascending: false, nullsFirst: false })
      .limit(6)

    let learnedFeedback = ''
    if (rejectedFeedback && rejectedFeedback.length > 0) {
      learnedFeedback = rejectedFeedback
        .filter(rf => rf.rejection_reason && rf.rejection_reason.trim())
        .map(rf => `- ${rf.title}: ${rf.rejection_reason.trim()}`)
        .join('\n')
    }

    // Token optimization: Clean candidate pool snippets to 300 chars max, omit URLs to save tokens
    const minifiedPool = searchResults.slice(0, 5).map((r: any, idx: number) => {
      const raw = r.description || r.snippet || r.content || r.markdown || ''
      const clean = raw
        .replace(/!\[.*?\]\(.*?\)/g, '')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/<[^>]*>?/gm, '')
        .replace(/\s+/g, ' ')
        .trim()
      return {
        id: idx,
        title: r.title,
        content: clean.substring(0, 300)
      }
    })

    const prompt = opportunitiesPrompt(JSON.stringify(minifiedPool), learnedFeedback)
  
    let parsedOpps: any[] = []
    try {
      if (groqApiKey || geminiApiKey) {
        const parsed = await generateWithFallback(prompt, groqApiKey, geminiApiKey, true, 768)
        parsedOpps = parsed?.opportunities || parsed?.items || []
        
        const rejectedItems = parsed?.rejected || []
        if (rejectedItems.length > 0) {
          console.log(`LLM rejected ${rejectedItems.length} items:`,
            rejectedItems.map((r: any) => `${r.title}: ${r.reason}`).join('; '))
        }
      }
    } catch (err) {
      console.error("Failed LLM generation or parsing for scout opportunities:", err)
    }

    // Map parsed opportunities back to candidate pool to resolve original URL
    const enrichedOpps = parsedOpps.map((o: any) => {
      let matchedResult = null
      if (typeof o.id === 'number' && searchResults[o.id]) {
        matchedResult = searchResults[o.id]
      } else if (o.url) {
        matchedResult = searchResults.find(r => r.url === o.url)
      } else if (o.title) {
        matchedResult = searchResults.find(r => r.title.toLowerCase() === o.title.toLowerCase())
      }

      return {
        ...o,
        title: o.title || matchedResult?.title || '',
        url: matchedResult?.url || o.url || ''
      }
    }).filter(o => o.title && o.url)

    // Post-LLM gate: reject items with profile_match <= 20
    const filteredOpps = enrichedOpps.filter(o => {
      if (o.profile_match != null && o.profile_match <= 20) {
        console.log(`LLM-rejected (low match): ${o.title} (${o.profile_match}%)`)
        return false
      }
      return true
    })

    if (filteredOpps.length === 0) {
      return await appendPreviousOpps('LLM found no qualifying opportunities in today\'s pool')
    }

    // 3. Idempotency Check
    const urls = filteredOpps.map((o: any) => o.url).filter(Boolean)
    let existingUrls = new Set()
    
    if (urls.length > 0) {
      const { data: existingOpps } = await supabaseAdmin
        .from('hardware_opportunities')
        .select('url')
        .eq('user_id', user.id)
        .in('url', urls)
        
      if (existingOpps) {
        existingOpps.forEach((o: any) => existingUrls.add(o.url))
      }
    }

    const newOpps = filteredOpps.filter((o: any) => !existingUrls.has(o.url))

    if (newOpps.length === 0) {
      return await appendPreviousOpps('All found opportunities already exist in the database')
    }

    // 4. Insert into hardware_opportunities
    const opsToInsert = newOpps
      .filter((o: any) => o.url && /^https?:\/\//i.test(o.url))
      .map((o: any) => ({
        user_id: user.id,
        title: o.title,
        url: o.url,
        deadline: (o.deadline && String(o.deadline).match(/^\d{4}-\d{2}-\d{2}$/)) ? o.deadline : null,
        effort: ['low', 'med', 'high'].includes(o.effort) ? o.effort : 'med',
        profile_match: typeof o.profile_match === 'number' ? Math.min(100, Math.max(0, o.profile_match)) : 70,
        acceptance_chance: typeof o.acceptance_chance === 'number' ? Math.min(100, Math.max(0, o.acceptance_chance)) : 30,
        project_fit: o.project_fit || 'Scouted fellowship or funding opportunity matching applicant profile.',
        what_offered: o.what_offered || 'See program call for full award terms.',
        status: 'new'
      }))

    if (opsToInsert.length === 0) {
      return await appendPreviousOpps('All found opportunities had invalid URLs')
    }

    const { data: insertedRows, error: insertErr } = await supabaseAdmin
      .from('hardware_opportunities')
      .insert(opsToInsert)
      .select('id, title, url, project_fit, profile_match, acceptance_chance, effort, deadline, what_offered')

    if (insertErr) throw insertErr

    // Increment category fetch counts in scout_category_tracker
    const categoriesFound: string[] = []
    for (const opp of (insertedRows || [])) {
      const matched = matchCanonicalCategory(opp.project_fit) ||
                      matchCanonicalCategory(opp.title) ||
                      (lowestCountCategories.length > 0 ? lowestCountCategories[0] : null)
      if (matched) categoriesFound.push(matched)
    }
    await incrementCategoryFetchCounts(supabaseAdmin, user.id, categoriesFound)

    // 5. Append to morning_briefs
    const briefItems = (insertedRows || []).map((o: any) => ({
      title: o.title,
      url: o.url,
      source_name: 'Firecrawl Scout',
      summary: o.project_fit,
      type: 'opportunity',
      hardware_opportunity_id: o.id,
      profile_match: o.profile_match,
      acceptance_chance: o.acceptance_chance,
      effort: o.effort,
      deadline: o.deadline,
      what_offered: o.what_offered,
      project_fit: o.project_fit
    }))

    const { data: existingBrief } = await supabaseAdmin
      .from('morning_briefs')
      .select('id, items')
      .eq('user_id', user.id)
      .eq('date', today)
      .maybeSingle()

    if (existingBrief) {
      const existingItems = existingBrief.items || []
      const updatedItems = [...existingItems, ...briefItems]
      await supabaseAdmin.from('morning_briefs').update({ items: updatedItems }).eq('id', existingBrief.id).eq('user_id', user.id)
    } else {
      await supabaseAdmin.from('morning_briefs').insert({
        user_id: user.id, date: today, items: briefItems, seen: false
      })
    }

    return new Response(JSON.stringify({ success: true, inserted: insertedRows?.length || 0 }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    })

  } catch (error: any) {
    console.error('Edge Function Error:', error.message || error)
    return new Response(JSON.stringify({ error: error.message || 'Unknown error' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})
