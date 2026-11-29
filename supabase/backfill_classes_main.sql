-- ========================================================================
-- Backfill Main / Mukhayyam Student Classes & Missing ITS (23 students)
-- Verified from Takhteet .xlsx (2026) + Mega list Shbrbd.xlsx
-- ========================================================================
alter table public.students add column if not exists class_name text;
alter table public.students add column if not exists scheduled_days text default 'Mon,Tue,Wed,Thu,Fri,Sat';

update public.students as s
set class_name = v.class_name,
    its = coalesce(nullif(trim(s.its), ''), v.its)
from (values
  ('Amatullah Taha Darugar Wala', 'Class 5-A', '50488272'),
  ('Arwa Zoeb Ujjain Wala', 'Class 5-A', '40160362'),
  ('Batool Shk Ali Asgher Maimoon', 'Class 5-A', '40162143'),
  ('Burhanuddin Abbas Mandvi Wala', 'Class 5-A', '50488258'),
  ('Burhanuddin Ammar Dawoodi', 'Class 5-A', '50488279'),
  ('Burhanuddin Hamza Ujjain Wala', 'Class 5-A', '50183034'),
  ('Burhanuddin Idrees Hussain Master', 'Class 5-A', '40160322'),
  ('Burhanuddin Moiz Burhani', 'Class 5-A', '40160376'),
  ('Burhanuddin Mulla Ali Asgher Marvi', 'Class 5-A', '50172041'),
  ('Burhanuddin Mulla Murtaza Burhani', 'Class 5-A', '40914078'),
  ('Hussaina Hussain Patan Wala', 'Class 5-A', '40160347'),
  ('Hussaina Mulla Mohammad Peti Wala', 'Class 5-A', '40160310'),
  ('Insiyah Mufaddal Ghee Wala', 'Class 5-A', '50488256'),
  ('Insiyah Shabbir Kerai Wala', 'Class 5-A', '50488295'),
  ('Insiyah Shk Murtaza Amin', 'Class 6-A', NULL),
  ('Insiyah Yousuf Bhurya Wala', 'Class 5-A', '40160391'),
  ('Kumail Mufaddal Kapasi', 'Class 5-A', '40160113'),
  ('Malikulashter Moiz Kapasi', 'Class 5-A', '40905655'),
  ('Ruqaiyah Ali Asgher Hazari', 'Class 5-A', '40160343'),
  ('Saifuddin Hussain Multan', 'Class 5-A', '50181033'),
  ('Taha Mufaddal Rassa Wala', 'Class 5-A', '40160307'),
  ('Tasneem Shabbir Kutyana Wala', 'Class 5-A', '50488270'),
  ('Zahra Mufaddal Hamid', 'Class 5-A', '40184379')
) as v(full_name, class_name, its)
where s.full_name = v.full_name;

select count(*) as total, count(class_name) as with_class, count(its) as with_its from public.students;
