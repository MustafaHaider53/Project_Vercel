-- ========================================================================
-- ADD 31 NEW FARZAND + UPDATE EXISTING INSIYAH AMIN IN MAIN / MUKHAYYAM
-- Total covered: 32/32 ITS | 32/32 Classes | 32/32 Verified Parent Emails
-- Run this in your MAIN / MUKHAYYAM Supabase SQL Editor (zpumlchzlyqdlxbgugcn)
-- ========================================================================

-- 1. Update existing 'Insiyah Shk Murtaza Amin' in place (avoids duplicate & keeps her Hifz history!)
update public.students
set its = '40152578',
    class_name = 'Class 6-A',
    email = coalesce(nullif(trim(email), ''), 'alefiamurtaza@gmail.com')
where full_name = 'Insiyah Shk Murtaza Amin';

-- 2. Insert 31 new Mukhayyam students (idempotent via on conflict)
insert into public.students (full_name, its, email, class_name)
values
  ('Batool Husain Patanwala', '40499847', 'khadija.geminie@gmail.com', 'Class 8-A'),
  ('Batool Hussain Tinwala', '30115634', 'f_fairy_21@hotmail.com', 'Class 8-A'),
  ('Batool Taher Zaveri', '40160107', 'tasneem.shabbir.521@gmail.com', 'Class 6-A'),
  ('Burhannuddin Sh Hussain Ezzy', '40152526', 'fatezzy53@gmail.com', 'Class 6-A'),
  ('Burhanuddin Aliasgar Burhanpurwala', '40913122', 'aqeela.aliasghar@gmail.com', 'Class 9-A'),
  ('Burhanuddin Hatim Patan', '40160350', 'khadijahatim91@gmail.com', 'Class 7-A'),
  ('Burhanuddin M. Younus Multanwala', '30115583', 'farida.younus52@gmail.com', 'Class 9-A'),
  ('Burhanuddin Mustafa Bhujwala', '50162589', 'amatullahdahod@gmail.com', 'Class 6-A'),
  ('Burhanuddin Mustafa Gadriwala', '40152510', 'mustafa.87@live.com', 'Class 6-A'),
  ('Burhanuddin Mustafa Zari Wala', '40915747', 'alifyaqasim@yahoo.com', 'Class 9-A'),
  ('Burhanuddin Sh Hussain Lokhandwala', '40152400', 'arwa.hunaid@gmail.com', 'Class 7-A'),
  ('Burhanuddin Sh Yousuf Jamali', '40160311', 'whyjamali@yahoo.com', 'Class 6-A'),
  ('Burhanuddin Shk Abdeali Jasden', '40152333', 'rashujasden@gmail.com', 'Class 7-A'),
  ('Burhanuddin Yousuf Bhinderwala', '60462192', 'super_fairy93@hotmail.com', 'Class 9-A'),
  ('Fatema Yusufali Bhai Madhwala', '40915708', 'khadijayousuf383@gmail.com', 'Class 8-A'),
  ('Hawra Aliasgar Bhai Dhanerawala', '30115535', 'ammarhardware52@gmail.com', 'Class 9-A'),
  ('Husain Adnan Junagadh', '50172154', 'sakinaadnan1152@gmail.com', 'Class 7-A'),
  ('Hussain Mustafa Bhujwala', '50162590', 'amatullahdahod@gmail.com', 'Class 6-A'),
  ('Hussaina Tahir Topiwala', '50171563', 'sakinatahir.tw@gmail.com', 'Class 7-A'),
  ('Insiyah Shoaib Lucky', '40171370', 'khadija.slucky@gmail.com', 'Class 6-A'),
  ('Joon Abizer Ghatila', '40154640', 'mrs.abizer94@gmail.com', 'Class 6-A'),
  ('Maryam Sh Ali Akbar Valika', '40915692', 'alafiavalika@yahoo.com', 'Class 8-A'),
  ('Mohammad Moiz Ratlam', '40160390', 'aliamreliwala@gmail.com', 'Class 6-A'),
  ('Qusai Adnan Bharmal', '40438153', 'bharmaladnan@gmail.com', 'Class 6-A'),
  ('Sakina Abbas Ice Cream Wala', '40499884', 'sarrahabbas94@gmail.com', 'Class 7-A'),
  ('Zahra Huzaifa Pithapurwala', '40499853', 'huzaifashussain@gmail.com', 'Class 7-A'),
  ('Zahra Ibrahim Bookbinder', '40499893', 'insiyah.shkshabbir@gmail.com', 'Class 6-A'),
  ('Zahra M. Huzaifa Cyclewala', '40915680', 'huzaifaanwerali@hotmail.com', 'Class 8-A'),
  ('Zahra Mufaddal Pithapurwala', '40499867', 'tasneem_82@hotmail.com', 'Class 8-A'),
  ('Zahra Murtaza Udaipur', '50488254', 'murxa@gmail.com', 'Class 7-A'),
  ('Zahra Shabbir Hamid', '40499835', 'shabbir_canci@hotmail.com', 'Class 7-A')
on conflict (full_name) do update
set its = excluded.its,
    email = coalesce(excluded.email, public.students.email),
    class_name = excluded.class_name;

-- Verify totals (should show 55 total including test_student = 54 active, 54 with_its, 54 with_class, 55 with_email):
select count(*) as total_students, count(its) as with_its, count(class_name) as with_class, count(email) as with_email from public.students;
