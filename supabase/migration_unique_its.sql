-- ============================================================================
-- Migration: Prevent Duplicate Student ITS Within the Same Program Database
-- Run on: Main (Mukhayyam), Inter-School, After-School, and Sibyaan
--
-- IMPORTANT for Sibyaan BEFORE running:
--   ITS 50193444 is currently shared by two distinct students:
--     1. Badruljamali Hamza Jamali (Class 3-A)
--     2. Khadija Abdeali Arsiwala  (Class 2-C)
--   Verify & fix the incorrect ITS in Sibyaan first, then run this migration.
-- ============================================================================

-- Trim stray whitespace from existing ITS values
UPDATE public.students
SET its = trim(its)
WHERE its IS NOT NULL AND its <> trim(its);

-- Partial unique index: enforces unique non-empty ITS within this program
-- while allowing legacy rows with NULL / empty ITS to remain until filled.
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_its_unique
ON public.students (its)
WHERE its IS NOT NULL AND trim(its) <> '';
