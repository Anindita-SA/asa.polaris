import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import './lib/env_loader.js';
import { resolveLockedUserId } from './lib/db_schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const lastOpportunityScoutDateFile = path.join(__dirname, '.last_opportunity_scout_date');
const lastMorningBriefDateFile = path.join(__dirname, '.last_morning_brief_date');

async function run() {
  const args = process.argv.slice(2);
  const forceAdmin = args.includes('--force-admin') || args.includes('--admin-override');
  const today = new Date().toLocaleDateString('en-CA');

  try {
    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY or URL in env');
    }

    const userId = resolveLockedUserId();
    const supabase = createClient(url, key, { auth: { persistSession: false } });

    let featureFlags = {};
    try {
      const { data: settingsRow, error: settingsErr } = await supabase
        .from('user_settings')
        .select('feature_flags')
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle();

      if (settingsErr) {
        console.warn('Could not read user_settings pause flags (failing open):', settingsErr.message || settingsErr);
      } else if (settingsRow?.feature_flags) {
        featureFlags = settingsRow.feature_flags;
      }
    } catch (settingsReadErr) {
      console.warn('Error querying user_settings pause flags (failing open):', settingsReadErr.message || settingsReadErr);
    }

    const oppLastDate = fs.existsSync(lastOpportunityScoutDateFile)
      ? fs.readFileSync(lastOpportunityScoutDateFile, 'utf8').trim()
      : '';
    const oppPaused = !forceAdmin && featureFlags?.opportunity_scout_paused === true;
    const oppAlreadyRanToday = !forceAdmin && oppLastDate === today;

    if (oppPaused) {
      console.log('Opportunity Scout is paused in settings. Skipping scout-opportunities.');
    } else if (oppAlreadyRanToday) {
      console.log(`Opportunity Scout already ran today (${today}). Skipping duplicate run.`);
    } else {
      console.log('Invoking scout-opportunities...');
      const scoutPayload = forceAdmin
        ? { force: true, admin_override: true }
        : { force: false };

      const { data: scoutData, error: scoutErr } = await supabase.functions.invoke('scout-opportunities', {
        body: scoutPayload
      });
      if (scoutErr) {
        console.error('scout-opportunities failed:', scoutErr);
      } else {
        console.log('scout-opportunities success:', scoutData);
        if (!scoutData?.paused) {
          fs.writeFileSync(lastOpportunityScoutDateFile, today, 'utf8');
        }
      }
    }

    const mbLastDate = fs.existsSync(lastMorningBriefDateFile)
      ? fs.readFileSync(lastMorningBriefDateFile, 'utf8').trim()
      : '';
    const mbPaused = !forceAdmin && featureFlags?.morning_brief_scout_paused === true;
    const mbAlreadyRanToday = !forceAdmin && mbLastDate === today;

    if (mbPaused) {
      console.log('Morning Brief Scout is paused in settings. Skipping generate-morning-brief.');
    } else if (mbAlreadyRanToday) {
      console.log(`Morning Brief Scout already ran today (${today}). Skipping duplicate run.`);
    } else {
      console.log('Invoking generate-morning-brief...');
      const mbPayload = forceAdmin
        ? { force: true, admin_override: true }
        : { force: true };

      const { data: mbData, error: mbErr } = await supabase.functions.invoke('generate-morning-brief', {
        body: mbPayload
      });
      if (mbErr) {
        console.error('generate-morning-brief failed:', mbErr);
      } else {
        console.log('generate-morning-brief success:', mbData);
        if (!mbData?.paused) {
          fs.writeFileSync(lastMorningBriefDateFile, today, 'utf8');
        }
      }
    }

    console.log('Cloud scouts executed successfully.');
  } catch (err) {
    console.error('Failed to run cloud scouts:', err);
    process.exit(1);
  }
}

run();
