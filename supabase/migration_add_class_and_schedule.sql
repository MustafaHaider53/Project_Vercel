-- ========================================================================
-- NON-BREAKING UPGRADE FOR ALL 4 SUPABASE DATABASES
-- Adds optional student class_name and future-ready scheduled_days columns.
-- Safe to run on Main, Inter-School, After-School, and Sibyaan right now!
-- ========================================================================

alter table public.students
  add column if not exists class_name text;

alter table public.students
  add column if not exists scheduled_days text default 'Mon,Tue,Wed,Thu,Fri,Sat';

-- Verify columns exist:
select count(*) as total_students, count(class_name) as with_class, count(scheduled_days) as with_schedule
from public.students;

