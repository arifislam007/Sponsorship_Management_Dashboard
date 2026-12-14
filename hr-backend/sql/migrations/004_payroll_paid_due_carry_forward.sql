-- Tracks actual Paid Amount separately from the computed Net Salary, and
-- carries forward any outstanding Due Amount from an employee's most recent
-- prior payroll month into brought_forward_due on the next one.

ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS brought_forward_due NUMERIC(12,2) DEFAULT 0;
ALTER TABLE hr_payrolls ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) DEFAULT 0;
