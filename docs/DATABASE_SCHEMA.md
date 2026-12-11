# Polaris Database Schema

> **Source of Truth**: Canonical documentation for all Supabase tables, columns, and constraints in the Polaris project.

## Database Guidelines & Table Creation Rules

### Supabase Data API Grants (Post-October 30, 2026 Requirement)
Supabase does not automatically grant Data API (PostgREST / `supabase-js`) access to new tables in the `public` schema. When creating any new table or writing migration scripts, you must include explicit grants in addition to enabling RLS:

```sql
-- Standard Table Migration Pattern:
CREATE TABLE public.<table_name> (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  created_at timestamptz DEFAULT now()
  -- ...columns...
);

ALTER TABLE public.<table_name> ENABLE ROW LEVEL SECURITY;

-- PostgREST API Role Grants (Mandatory)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table_name> TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table_name> TO service_role;
-- Optional: if public unauthenticated reading is required
-- GRANT SELECT ON public.<table_name> TO anon;
```

---

## Table `meal_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `food_id` | `text` |  Nullable |
| `food_name` | `text` |  |
| `protein` | `numeric` |  |
| `carbs` | `numeric` |  |
| `fat` | `numeric` |  |
| `kcal` | `numeric` |  |
| `meal_tag` | `text` |  Nullable |
| `fiber` | `numeric` |  Nullable |
| `iron` | `numeric` |  Nullable |
| `calcium` | `numeric` |  Nullable |
| `vitamin_c` | `numeric` |  Nullable |
| `vitamin_d` | `numeric` |  Nullable |
| `vitamin_b12` | `numeric` |  Nullable |
| `cost` | `numeric` |  Nullable |
| `ai_grade` | `text` |  Nullable |
| `health_tags` | `jsonb` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `workout_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `day_type` | `text` |  |
| `done` | `bool` |  Nullable |
| `plan_exercise_id` | `uuid` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `weight_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `weight_kg` | `numeric` |  |
| `user_id` | `uuid` |  Nullable |

## Table `profiles`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `clarity_anchor` | `text` |  Nullable |
| `current_chapter` | `text` |  Nullable |
| `xp` | `int4` |  Nullable |
| `level` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `nodes`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `parent_id` | `uuid` |  Nullable |
| `type` | `text` |  Nullable |
| `title` | `text` |  |
| `description` | `text` |  Nullable |
| `x_pos` | `float8` |  Nullable |
| `y_pos` | `float8` |  Nullable |
| `status` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `goals`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `node_id` | `uuid` |  Nullable |
| `scope` | `text` |  Nullable |
| `title` | `text` |  |
| `target` | `numeric` |  |
| `current` | `numeric` |  Nullable |
| `unit` | `text` |  Nullable |
| `xp_reward` | `int4` |  Nullable |
| `completed` | `bool` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `parent_goal_id` | `uuid` |  Nullable |
| `reminder_time` | `timestamptz` |  Nullable |
| `google_event_id` | `text` |  Nullable |
| `description` | `text` |  Nullable |
| `deadline` | `date` |  Nullable |

## Table `focus_items`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `category` | `text` |  Nullable |
| `why_now` | `text` |  Nullable |
| `status` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `position` | `int4` |  Nullable |

## Table `backburner`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `why_deferred` | `text` |  Nullable |
| `context_snapshot` | `text` |  Nullable |
| `revisit_after` | `date` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `milestones`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `deadline` | `date` |  |
| `status` | `text` |  Nullable |
| `note` | `text` |  Nullable |
| `xp_reward` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `highlights`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `date` | `date` |  Nullable |
| `text` | `text` |  Nullable |
| `photo_url` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `habits`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `frequency` | `text` |  Nullable |
| `xp_reward` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `habit_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `habit_id` | `uuid` |  Nullable |
| `date` | `date` |  Nullable |
| `completed` | `bool` |  Nullable |

## Table `eulogies`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `content` | `text` |  |
| `version_label` | `text` |  Nullable |
| `written_date` | `date` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `pomodoro_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `date` | `date` |  Nullable |
| `duration_minutes` | `int4` |  |
| `node_id` | `uuid` |  Nullable |
| `label` | `text` |  Nullable |
| `plan_id` | `uuid` | Nullable, References `daily_plan(id)` on delete set null |
| `created_at` | `timestamptz` |  Nullable |

## Table `subtasks`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `parent_id` | `uuid` |  Nullable |
| `parent_type` | `text` |  Nullable |
| `title` | `text` |  |
| `completed` | `bool` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `mood_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `mood` | `text` |  Nullable |
| `energy` | `text` |  Nullable |
| `anxiety` | `text` |  Nullable |
| `menstruating` | `bool` |  Nullable |
| `mood_score` | `int2` |  Nullable |
| `energy_score` | `int2` |  Nullable |
| `stress_score` | `int2` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `supplements`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `dose` | `text` |  Nullable |
| `timing` | `text` |  Nullable |
| `active` | `bool` |  Nullable |
| `sort_order` | `int4` |  Nullable |
| `protein` | `numeric` |  Nullable |
| `carbs` | `numeric` |  Nullable |
| `fat` | `numeric` |  Nullable |
| `kcal` | `numeric` |  Nullable |
| `fiber` | `numeric` |  Nullable |
| `iron` | `numeric` |  Nullable |
| `calcium` | `numeric` |  Nullable |
| `vitamin_c` | `numeric` |  Nullable |
| `user_id` | `uuid` |  |
| `cost` | `numeric` |  Nullable |

## Table `supplement_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `supplement_id` | `uuid` |  Nullable |
| `taken` | `bool` |  Nullable |
| `user_id` | `uuid` |  Nullable |
| `cost` | `numeric` |  Nullable |

## Table `workout_goals`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Foreign Key (`auth.users`), Nullable |
| `day_type` | `text` |  |
| `exercise_name` | `text` |  |
| `target_sets` | `int4` |  Nullable |
| `target_reps` | `text` |  Nullable |
| `personal_best` | `text` |  Nullable |
| `updated_at` | `timestamptz` |  Nullable |

## Table `workout_performance`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Foreign Key (`auth.users`), Nullable |
| `logged_at` | `timestamptz` |  Nullable |
| `log_date` | `date` |  |
| `day_type` | `text` |  |
| `exercise_name` | `text` |  |
| `sets_done` | `int4` |  Nullable |
| `reps_done` | `text` |  Nullable |
| `notes` | `text` |  Nullable |

## Table `io_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `type` | `text` |  |
| `category` | `text` |  |
| `minutes` | `int4` |  |
| `date` | `date` |  Nullable |
| `plan_id` | `uuid` | Nullable, References `daily_plan(id)` on delete set null |
| `created_at` | `timestamptz` |  Nullable |

## Table `curriculum_chapters`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `description` | `text` |  Nullable |
| `node_title` | `text` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `curriculum_topics`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `chapter_id` | `uuid` |  Nullable |
| `title` | `text` |  |
| `description` | `text` |  Nullable |
| `status` | `text` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `curriculum_id` | `uuid` |  Nullable |
| `estimated_hours` | `numeric` |  Nullable |
| `is_recommended_next` | `bool` |  Nullable |
| `date_started` | `date` |  Nullable |
| `date_completed` | `date` |  Nullable |
| `notes` | `text` |  Nullable |

## Table `ritual_items`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `time_of_day` | `text` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `ritual_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `item_id` | `uuid` |  Nullable |
| `date` | `date` |  Nullable |
| `completed_at` | `timestamptz` |  Nullable |

## Table `daily_tasks`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `completed` | `bool` |  Nullable |
| `date` | `date` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `curriculum_categories`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `accent_color` | `text` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `curricula`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `category_id` | `uuid` |  Nullable |
| `title` | `text` |  |
| `description` | `text` |  Nullable |
| `cover_url` | `text` |  Nullable |
| `banner_url` | `text` |  Nullable |
| `estimated_hours` | `int4` |  Nullable |
| `position` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `curriculum_resources`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `curriculum_id` | `uuid` |  Nullable |
| `title` | `text` |  |
| `author` | `text` |  Nullable |
| `resource_type` | `text` |  Nullable |
| `url` | `text` |  Nullable |
| `recommended_by` | `text` |  Nullable |
| `notes` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `media_log`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` |  |
| `title` | `text` |  |
| `author_or_creator` | `text` |  Nullable |
| `media_type` | `text` |  Nullable |
| `status` | `text` |  Nullable |
| `date_started` | `date` |  Nullable |
| `date_finished` | `date` |  Nullable |
| `recommended_by` | `text` |  Nullable |
| `rating` | `int4` |  Nullable |
| `one_line_takeaway` | `text` |  Nullable |
| `full_review` | `text` |  Nullable |
| `tags` | `_text` |  Nullable |
| `cover_url` | `text` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `custom_foods`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `portion` | `text` |  Nullable |
| `protein` | `numeric` |  Nullable |
| `carbs` | `numeric` |  Nullable |
| `fat` | `numeric` |  Nullable |
| `kcal` | `numeric` |  Nullable |
| `cost` | `numeric` |  Nullable |
| `is_homemade` | `bool` |  Nullable |
| `sort_order` | `int4` |  Nullable |
| `active` | `bool` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `ai_grade` | `text` |  Nullable |
| `health_tags` | `jsonb` |  Nullable |
| `user_id` | `uuid` |  Nullable |
| `fiber` | `numeric` |  Nullable |
| `iron` | `numeric` |  Nullable |
| `calcium` | `numeric` |  Nullable |
| `vitamin_c` | `numeric` |  Nullable |
| `vitamin_d` | `numeric` |  Nullable |
| `vitamin_b12` | `numeric` |  Nullable |

## Table `workout_plans`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `description` | `text` |  Nullable |
| `days` | `_int4` |  Nullable |
| `sort_order` | `int4` |  Nullable |
| `active` | `bool` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  |

## Table `plan_exercises`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Foreign Key (`auth.users`), Nullable |
| `plan_id` | `uuid` |  Nullable |
| `name` | `text` |  |
| `sets` | `text` |  Nullable |
| `target` | `text` |  Nullable |
| `badge` | `text` |  Nullable |
| `sort_order` | `int4` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |

## Table `weekly_reports`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `week_start` | `date` |  |
| `week_end` | `date` |  |
| `report_json` | `jsonb` |  Nullable |
| `generated_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  |

## Table `custom_recipes`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `name` | `text` |  |
| `ingredients` | `jsonb` |  Nullable |
| `instructions` | `text` |  Nullable |
| `protein` | `numeric` |  Nullable |
| `carbs` | `numeric` |  Nullable |
| `fat` | `numeric` |  Nullable |
| `kcal` | `numeric` |  Nullable |
| `cost` | `numeric` |  Nullable |
| `active` | `bool` |  Nullable |
| `created_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  |

## Table `sleep_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `log_date` | `date` |  |
| `hours` | `numeric` |  |
| `created_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `water_logs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `log_date` | `date` |  |
| `amount_ml` | `int4` |  |
| `created_at` | `timestamptz` |  Nullable |
| `user_id` | `uuid` |  Nullable |

## Table `user_settings`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `int4` | Primary |
| `health_profile` | `text` |  Nullable |
| `birth_year` | `int4` |  Nullable |
| `gender` | `text` |  Nullable |
| `weight` | `numeric` |  Nullable |
| `height` | `numeric` |  Nullable |
| `activity_level` | `text` |  Nullable |
| `sync_cycle` | `bool` |  Nullable |
| `goals` | `text` |  Nullable |
| `conditions` | `text` |  Nullable |
| `restrictions` | `text` |  Nullable |
| `allergens` | `text` |  Nullable |
| `dislikes` | `text` |  Nullable |
| `likes` | `text` |  Nullable |
| `ai_report` | `text` |  Nullable |
| `ai_report_days` | `text` |  Nullable |
| `name` | `text` |  Nullable |
| `user_id` | `uuid` |  Nullable |


## Table `hardware_opportunities`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null |
| `title` | `text` | Not Null |
| `url` | `text` | Nullable |
| `deadline` | `date` | Nullable |
| `effort` | `text` | Nullable |
| `project_fit` | `text` | Nullable |
| `what_offered` | `text` | Nullable |
| `application_draft` | `text` | Nullable |
| `status` | `text` | Default `'new'` |
| `task_id` | `uuid` | Nullable, References `tasks` |
| `profile_match` | `int4` | Nullable |
| `acceptance_chance` | `int4` | Nullable |
| `rejection_reason` | `text` | Nullable |
| `rejected_at` | `timestamptz` | Nullable |
| `is_previous` | `bool` | Default `false` |
| `created_at` | `timestamptz` | Default `now()` |

## Table `day_plan_blocks`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, Default `auth.uid()` |
| `log_date` | `date` | Not Null |
| `start_time` | `text` | Not Null |
| `duration_minutes` | `int4` | Not Null |
| `title` | `text` | Not Null |
| `type` | `text` | Not Null (task \| transition) |
| `source_type` | `text` | Nullable (focus_item \| daily_task \| goal \| custom) |
| `source_id` | `uuid` | Nullable |
| `done` | `bool` | Not Null, Default `false` |
| `created_at` | `timestamptz` | Nullable, Default `now()` |

## Table `tasks`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, Default `auth.uid()` |
| `title` | `text` | Not Null |
| `category` | `text` | Nullable (normal | polaris | reminders | upkeep) |
| `notes` | `text` | Nullable |
| `quadrant` | `text` | Nullable (urgent_important \| important_not_urgent \| urgent_not_important \| neither) |
| canvas_x | float8 |  Nullable |
| canvas_y | float8 |  Nullable |
| `deadline` | `date` | Nullable |
| `deadline_source` | `text` | Nullable, Default `'manual'` (manual \| auto) |
| `estimated_minutes` | `int4` | Nullable |
| `time_estimate_minutes` | `int4` | Nullable |
| `mental_load` | `text` | Nullable (low \| medium \| high) |
| `estimate_source` | `text` | Nullable (user \| ai) |
| `status` | `text` | Not Null, Default `'inbox'` (inbox \| active \| in_progress \| scheduled \| done \| archived \| parked) |
| `position` | `int4` | Nullable, Subtask ordering within parent |
| `box_unit` | `text` | Nullable, Default `'min'` |
| `target_count` | `int4` | Nullable |
| `source_template_id` | `uuid` | Nullable, References `recurring_task_templates` |
| `skip_count` | `int4` | Nullable, Default `0` |
| `completion_count` | `int4` | Nullable, Default `0` |
| `completion_dates` | `jsonb` | Nullable |
| `parent_task_id` | `uuid` | Nullable, References `tasks` |
| `milestone_id` | `uuid` | Nullable, References `milestones` |
| `created_at` | `timestamptz` | Nullable, Default `now()` |

## Table `wins`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `text` | `text` |  |
| `size` | `text` | Nullable |
| `node_id` | `uuid` | Nullable |
| `log_date` | `date` |  |
| `created_at` | `timestamptz` | Nullable |

## Table `contacts`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `name` | `text` |  |
| `tier` | `text` | Nullable |
| `frequency_days` | `int4` | Nullable |
| `category` | `text` | Nullable |
| `contact_number` | `text` | Nullable |
| `social_handle` | `text` | Nullable |
| `notes` | `text` | Nullable |
| `active` | `bool` | Nullable, Default `true` |
| `last_contacted_at` | `date` | Nullable |
| `created_at` | `timestamptz` | Nullable |

## Table `nudges`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `title` | `text` |  |
| `interval_minutes` | `int4` |  |
| `active` | `bool` | Default `true` |
| `created_at` | `timestamptz` | Nullable |

## Table `focus_sessions`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `duration_minutes` | `int4` |  |
| `mode` | `text` |  |
| `io_type` | `text` | Nullable |
| `comment` | `text` | Nullable |
| `node_title` | `text` | Nullable |
| `goal_id` | `uuid` | Nullable |
| `created_at` | `timestamptz` | Nullable |

## Table `calendar_events`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `gcal_event_id` | `text` | Nullable |
| `summary` | `text` |  |
| `description` | `text` | Nullable |
| `start_time` | `timestamptz` |  |
| `end_time` | `timestamptz` |  |
| `is_all_day` | `bool` | Nullable |
| `color_id` | `text` | Nullable |
| `location` | `text` | Nullable |
| `source` | `text` | Nullable |
| `status` | `text` | Nullable |
| `raw_payload` | `jsonb` | Nullable |
| `created_at` | `timestamptz` | Nullable |
| `updated_at` | `timestamptz` | Nullable |

## Table `calendar_backups`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `snapshot_name` | `text` |  |
| `event_count` | `int4` |  |
| `raw_ics_content` | `text` |  |
| `created_at` | `timestamptz` | Nullable |

## Table `mini_games`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary |
| `user_id` | `uuid` | Not Null |
| `title` | `text` |  |
| `url` | `text` | Nullable |
| `type` | `text` | Nullable |
| `icon` | `text` | Nullable |
| `category` | `text` | Nullable |
| `sort_order` | `int4` | Nullable |
| `active` | `bool` | Default `true` |
| `created_at` | `timestamptz` | Nullable |


## Storage Buckets

| Bucket Name | Description |
|-------------|-------------|
| `journal-photos` | Stores photos uploaded alongside daily journal wins |

## Table `recurring_task_templates`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users` |
| `title` | `text` | Not Null |
| `notes` | `text` | Nullable |
| `quadrant` | `text` | Nullable, Default `'important_not_urgent'` |
| `estimated_minutes` | `int4` | Nullable, Default `30` |
| `frequency` | `text` | Nullable, Default `'daily'` |
| `is_habit` | `bool` | Nullable, Default `false` |
| `last_generated_date` | `date` | Nullable |
| `is_active` | `bool` | Nullable, Default `true` |
| `end_date` | `date` | Nullable, Recurrence cutoff date (null = no expiry) |
| `created_at` | `timestamptz` | Not Null, Default `now()` |


## Table `morning_briefs`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, Default `auth.uid()` |
| `date` | `date` | Not Null |
| `items` | `jsonb` | Nullable |
| `seen` | `bool` | Default `false` |
| `created_at` | `timestamptz` | Default `now()` |

## Table `outreach_targets`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null |
| `name` | `text` | Not Null |
| `institution` | `text` | Not Null |
| `email` | `text` | Nullable |
| `status` | `text` | Not Null, Default `'researching'` |
| `fit_brief` | `text` | Nullable |
| `draft_text` | `text` | Nullable |
| `source_papers` | `text` | Nullable |
| `sent_date` | `date` | Nullable |
| `follow_up_due` | `date` | Nullable |
| `profile_url` | `text` | Nullable |
| `created_at` | `timestamptz` | Nullable, Default `now()` |

### RLS Policies & Grants

- **RLS Enabled**: Yes
- **Policy**: `Users can manage their own outreach targets` (`FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`)
- **Data API Grants**: `SELECT, INSERT, UPDATE, DELETE` to `authenticated`; full access to `service_role`. `anon` access revoked.

## Table `task_estimate_calibration`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, Default `auth.uid()` |
| `task_id` | `uuid` | Nullable, References `tasks(id)` on delete cascade |
| `estimated_minutes` | `int4` | Not Null |
| `actual_minutes` | `int4` | Nullable |
| `created_at` | `timestamptz` | Nullable, Default `now()` |

## Table `user_settings`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, Unique, References `auth.users(id)` on delete cascade |
| `feature_flags` | `jsonb` | Not Null, Default `{"auto_quadrant_suggest": false, "nudges_enabled": true, "nudge_intervals": {}, "contact_reminders_enabled": true, "celebration_sounds": true, "ambient_audio_default": "lofi", "opportunity_scout_paused": false, "morning_brief_scout_paused": false}` |
| `updated_at` | `timestamptz` | Nullable, Default `now()` |

### Feature Flags JSONB Schema

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `auto_quadrant_suggest` | `boolean` | `false` | Enables smart quadrant suggestion chips on task cards based on mental load and deadline proximity |
| `nudges_enabled` | `boolean` | `true` | Master toggle for system habit and routine prompt nudges |
| `nudge_intervals` | `jsonb` | `{}` | Custom per-nudge frequency override mappings |
| `contact_reminders_enabled` | `boolean` | `true` | Enables reach out reminder prompts for relationship tiers |
| `celebration_sounds` | `boolean` | `true` | Enables audio sound effects and confetti animations on task/milestone completion |
| `ambient_audio_default` | `text` | `'lofi'` | Default background soundscape preset (lofi, rain, brown_noise, synth) |
| `opportunity_scout_paused` | `boolean` | `false` | Pauses automated/scheduled Opportunity Scout runs while leaving manual UI runs enabled |
| `morning_brief_scout_paused` | `boolean` | `false` | Pauses automated Morning Brief generation and suppresses HUD missing-brief alerts while leaving manual brief generation enabled |

## Table `practice_scores`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `curriculum_id` | `uuid` | Nullable, References `curricula(id)` on delete cascade |
| `title` | `text` | Not Null |
| `category` | `text` | Not Null |
| `score` | `numeric` | Not Null |
| `total` | `numeric` | Nullable |
| `band` | `numeric` | Nullable |
| `url` | `text` | Nullable |
| `date` | `timestamptz` | Not Null, Default `now()` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |

## Table `daily_plan`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `plan_date` | `date` | Not Null |
| `slot` | `int2` | Not Null, Check `(slot BETWEEN 1 AND 4)` |
| `task_id` | `uuid` | Nullable, References `tasks(id)` on delete set null |
| `unit` | `text` | Not Null, Default `'min'`, Check `(unit IN ('min', 'count'))` |
| `target_boxes` | `int4` | Not Null, Default `1`, Check `(target_boxes >= 1)` |
| `done_boxes` | `int4` | Not Null, Default `0`, Check `(done_boxes >= 0)` |
| `manual_boxes` | `int4` | Deprecated. Default `0`. Maintained in DB and Dexie for schema safety; done_boxes is the single source of truth |
| `source` | `text` | Not Null, Default `'auto'`, Check `(source IN ('auto', 'manual', 'rollover'))` |
| `locked` | `bool` | Not Null, Default `false` |
| `status` | `text` | Not Null, Default `'planned'`, Check `(status IN ('planned', 'cleared', 'swapped', 'skipped'))` |
| `energy_tier` | `text` | Nullable, Check `(energy_tier IN ('Low', 'Medium', 'High', 'Unwell'))` |
| `swapped_from` | `uuid` | Nullable, References `tasks(id)` on delete set null |
| `xp_awarded` | `int4` | Not Null, Default `0` |
| `auto_completed` | `bool` | Not Null, Default `false` |
| `target_overridden` | `bool` | Not Null, Default `false` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |
| `updated_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (user_id, plan_date, slot)`

## Table `daily_plan_streams`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `plan_id` | `uuid` | Not Null, References `daily_plan(id)` on delete cascade |
| `label` | `text` | Not Null |
| `unit` | `text` | Not Null, Default `'min'`, Check `(unit IN ('min', 'count'))` |
| `target_boxes` | `int4` | Not Null, Default `1`, Check `(target_boxes >= 1)` |
| `done_boxes` | `int4` | Not Null, Default `0`, Check `(done_boxes >= 0)` |
| `position` | `int4` | Not Null, Default `1` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |

## Table `day_state`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `day` | `date` | Not Null |
| `energy_tier` | `text` | Nullable, Check `(energy_tier IN ('Low', 'Medium', 'High', 'Unwell'))` |
| `unwell` | `bool` | Not Null, Default `false` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |
| `updated_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (user_id, day)`

## Table `exam_dates`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `name` | `text` | Not Null |
| `exam_date` | `date` | Not Null |
| `confirmed` | `bool` | Not Null, Default `true` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (user_id, name, exam_date)`

## Table `daily_plan_items`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `plan_id` | `uuid` | Not Null, References `daily_plan(id)` on delete cascade |
| `task_id` | `uuid` | Not Null, References `tasks(id)` on delete cascade |
| `position` | `int4` | Not Null, Default `0` |
| `completed_by_slot` | `bool` | Not Null, Default `false` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (plan_id, task_id)`

## Table `scout_category_tracker`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `category` | `text` | Not Null |
| `fetch_count` | `int4` | Not Null, Default `0` |
| `window_start_date` | `date` | Not Null, Default `CURRENT_DATE` |
| `last_fetched_at` | `timestamptz` | Nullable |
| `created_at` | `timestamptz` | Not Null, Default `now()` |
| `updated_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (user_id, category)`

## Table `brief_sources`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `name` | `text` | Not Null |
| `url` | `text` | Nullable |
| `active` | `bool` | Not Null, Default `true` |
| `created_at` | `timestamptz` | Nullable, Default `now()` |

## Table `workload_snapshots`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `snapshot_date` | `date` | Not Null |
| `day_mode` | `text` | Not Null, Check `(day_mode IN ('hyperfocus', 'maintenance', 'recovery'))` |
| `burst_streak` | `int4` | Not Null, Default `0` |
| `available_focus_minutes` | `int4` | Not Null, Default `0` |
| `scheduled_load_minutes` | `int4` | Not Null, Default `0` |
| `pressure_ratio` | `numeric` | Not Null, Default `0` |
| `rubric_scores` | `jsonb` | Not Null, Default `'{}'::jsonb` |
| `active_flags` | `jsonb` | Not Null, Default `'[]'::jsonb` |
| `days_14` | `jsonb` | Not Null, Default `'[]'::jsonb` |
| `pillar_balance` | `jsonb` | Not Null, Default `'{}'::jsonb` |
| `calendar_summary` | `jsonb` | Not Null, Default `'{}'::jsonb` |
| `created_at` | `timestamptz` | Not Null, Default `now()` |
| `updated_at` | `timestamptz` | Not Null, Default `now()` |

Unique Constraint: `UNIQUE (user_id, snapshot_date)`

## Table `push_subscriptions`

### Columns

| Name | Type | Constraints |
|------|------|-------------|
| `id` | `uuid` | Primary, Default `gen_random_uuid()` |
| `user_id` | `uuid` | Not Null, References `auth.users(id)` on delete cascade |
| `endpoint` | `text` | Not Null |
| `p256dh` | `text` | Not Null |
| `auth` | `text` | Not Null |
| `created_at` | `timestamptz` | Not Null, Default `now()` |






