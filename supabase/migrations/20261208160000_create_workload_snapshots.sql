-- Migration: 20261208160000_create_workload_snapshots.sql
-- Daily Workload & Rhythm Snapshots (14-Day Pressure Map + Rubric v2 Pulse)

CREATE TABLE IF NOT EXISTS public.workload_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    snapshot_date date NOT NULL,
    day_mode text NOT NULL CHECK (day_mode IN ('hyperfocus', 'maintenance', 'recovery')),
    burst_streak int4 NOT NULL DEFAULT 0,
    available_focus_minutes int4 NOT NULL DEFAULT 0,
    scheduled_load_minutes int4 NOT NULL DEFAULT 0,
    pressure_ratio numeric NOT NULL DEFAULT 0,
    rubric_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    active_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
    days_14 jsonb NOT NULL DEFAULT '[]'::jsonb,
    pillar_balance jsonb NOT NULL DEFAULT '{}'::jsonb,
    calendar_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workload_snapshots_user_date_unique UNIQUE (user_id, snapshot_date)
);

ALTER TABLE public.workload_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can select own workload_snapshots"
ON public.workload_snapshots
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own workload_snapshots"
ON public.workload_snapshots
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own workload_snapshots"
ON public.workload_snapshots
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own workload_snapshots"
ON public.workload_snapshots
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.workload_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workload_snapshots TO service_role;

CREATE INDEX IF NOT EXISTS idx_workload_snapshots_user_date
ON public.workload_snapshots(user_id, snapshot_date DESC);
