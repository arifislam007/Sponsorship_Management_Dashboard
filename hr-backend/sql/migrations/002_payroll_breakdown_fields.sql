-- Adds the employee "Project" tag and the per-component payroll breakdown
-- fields (overtime, coaching salary, late/absent deductions) needed by the
-- rebuilt Salary Sheet report. Safe to re-run: all ADD COLUMN are IF NOT
-- EXISTS, so this is a no-op once applied.

ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS project VARCHAR(150);

ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS working_days NUMERIC(5,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS overtime_hours NUMERIC(6,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS overtime_pay NUMERIC(12,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS coaching_salary NUMERIC(12,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS advance_deduction NUMERIC(12,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS late_days NUMERIC(5,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS late_fee NUMERIC(12,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS absent_days NUMERIC(5,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS absent_pay NUMERIC(12,2) DEFAULT 0;
