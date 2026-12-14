-- Overtime is now entered as whole days (like Late Day/Absent Day), not
-- hours, and "Coaching Salary" is renamed to "Extra Allowance". Renames the
-- columns in place (no data lost) rather than adding new ones, since these
-- were only just introduced in migration 002 and real payroll rows haven't
-- been built on them yet. Safe to re-run: no-op once renamed.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'hr_payrolls' AND column_name = 'overtime_hours')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'hr_payrolls' AND column_name = 'overtime_days') THEN
    ALTER TABLE hr_payrolls RENAME COLUMN overtime_hours TO overtime_days;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'hr_payrolls' AND column_name = 'coaching_salary')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'hr_payrolls' AND column_name = 'extra_allowance') THEN
    ALTER TABLE hr_payrolls RENAME COLUMN coaching_salary TO extra_allowance;
  END IF;
END $$;
