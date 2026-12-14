import { Router } from 'express';
import { query } from '../db.js';

export const payrollRouter = Router();

// Looks up the employee's most recent payroll before the given month and
// returns its outstanding due (Net Salary + any due it carried forward,
// minus what was actually paid), clamped to zero.
async function getCarryForwardDue(employeeId, payrollMonth) {
  const r = await query(
    `SELECT net_salary::float8, brought_forward_due::float8, paid_amount::float8
     FROM hr_payrolls
     WHERE employee_id=$1 AND payroll_month < $2
     ORDER BY payroll_month DESC LIMIT 1`,
    [employeeId, payrollMonth]
  );
  if (!r.rows.length) return 0;
  const prev = r.rows[0];
  const due = (prev.net_salary + prev.brought_forward_due) - prev.paid_amount;
  return Math.max(due, 0);
}

// ── List Payrolls ─────────────────────────────────────────────────────────────

payrollRouter.get('/', async (req, res, next) => {
  try {
    const { payroll_month, employee_id, payment_status, search, limit = 100, offset = 0 } = req.query;
    const params = [];
    const clauses = [];

    if (payroll_month)   { params.push(payroll_month);       clauses.push(`p.payroll_month = $${params.length}`); }
    if (employee_id)     { params.push(Number(employee_id)); clauses.push(`p.employee_id = $${params.length}`); }
    if (payment_status)  { params.push(payment_status);      clauses.push(`p.payment_status = $${params.length}`); }
    if (search) {
      params.push(`%${search}%`);
      clauses.push(`(e.full_name ILIKE $${params.length} OR e.employee_code ILIKE $${params.length})`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const countResult = await query(
      `SELECT COUNT(*)::int AS total FROM hr_payrolls p
       JOIN hr_employees e ON e.id = p.employee_id ${where}`, params
    );

    params.push(Math.min(Number(limit), 500), Math.max(Number(offset), 0));

    const result = await query(
      `SELECT p.*,
              p.basic_salary::float8, p.total_allowance::float8,
              p.total_deduction::float8, p.net_salary::float8,
              p.working_days::float8, p.overtime_days::float8, p.overtime_pay::float8,
              p.extra_allowance::float8, p.advance_deduction::float8,
              p.late_days::float8, p.late_fee::float8, p.absent_days::float8, p.absent_pay::float8,
              p.brought_forward_due::float8, p.paid_amount::float8,
              (p.net_salary + p.brought_forward_due)::float8 AS total_payable,
              GREATEST(p.net_salary + p.brought_forward_due - p.paid_amount, 0)::float8 AS due_amount,
              e.full_name AS employee_name, e.employee_code, e.project,
              d.name AS department_name, des.title AS designation_title
       FROM hr_payrolls p
       JOIN hr_employees e ON e.id = p.employee_id
       LEFT JOIN hr_departments d ON d.id = e.department_id
       LEFT JOIN hr_designations des ON des.id = e.designation_id
       ${where}
       ORDER BY p.payroll_month DESC, e.full_name
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ data: result.rows, total: countResult.rows[0].total });
  } catch (err) { next(err); }
});

// ── Payroll Detail ────────────────────────────────────────────────────────────

payrollRouter.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [payResult, itemsResult] = await Promise.all([
      query(
        `SELECT p.*,
                p.basic_salary::float8, p.total_allowance::float8,
                p.total_deduction::float8, p.net_salary::float8,
                p.working_days::float8, p.overtime_days::float8, p.overtime_pay::float8,
                p.extra_allowance::float8, p.advance_deduction::float8,
                p.late_days::float8, p.late_fee::float8, p.absent_days::float8, p.absent_pay::float8,
                p.brought_forward_due::float8, p.paid_amount::float8,
                (p.net_salary + p.brought_forward_due)::float8 AS total_payable,
                GREATEST(p.net_salary + p.brought_forward_due - p.paid_amount, 0)::float8 AS due_amount,
                e.full_name AS employee_name, e.employee_code, e.project,
                e.mobile, e.email, e.work_email, e.joining_date, e.payment_method AS emp_payment_method,
                e.bank_name, e.account_number,
                d.name AS department_name, des.title AS designation_title
         FROM hr_payrolls p
         JOIN hr_employees e ON e.id = p.employee_id
         LEFT JOIN hr_departments d ON d.id = e.department_id
         LEFT JOIN hr_designations des ON des.id = e.designation_id
         WHERE p.id = $1`,
        [id]
      ),
      query(
        `SELECT *, amount::float8 FROM hr_payroll_items WHERE payroll_id=$1 ORDER BY component_type, id`,
        [id]
      ),
    ]);

    if (!payResult.rows.length) return res.status(404).json({ message: 'Payroll not found' });
    res.json({ ...payResult.rows[0], items: itemsResult.rows });
  } catch (err) { next(err); }
});

// ── Create Single Payroll ─────────────────────────────────────────────────────

payrollRouter.post('/', async (req, res, next) => {
  try {
    const {
      employee_id, payroll_month, items = [], notes,
      payment_method, payment_reference,
      working_days, overtime_days, overtime_pay, extra_allowance,
      advance_deduction, late_days, late_fee, absent_days, absent_pay,
    } = req.body;

    if (!employee_id || !payroll_month)
      return res.status(400).json({ message: 'employee_id and payroll_month are required' });

    // Get employee basic salary
    const empResult = await query(
      `SELECT id, full_name, basic_salary::float8 FROM hr_employees WHERE id=$1 AND NOT is_deleted`,
      [Number(employee_id)]
    );
    if (!empResult.rows.length) return res.status(404).json({ message: 'Employee not found' });
    const emp = empResult.rows[0];

    const created_by_name = req.user?.username || 'System';

    // Build items: if none provided, default to basic salary only
    const allItems = items.length > 0 ? items : [
      { component_name: 'Basic Salary', component_type: 'Earning', amount: emp.basic_salary },
    ];

    const totalEarnings  = allItems.filter(i => i.component_type === 'Earning').reduce((s, i) => s + Number(i.amount), 0);
    const totalDeduction = allItems.filter(i => i.component_type === 'Deduction').reduce((s, i) => s + Number(i.amount), 0);
    const basicItem      = allItems.find(i => i.component_name === 'Basic Salary');
    const basicSalary    = basicItem ? Number(basicItem.amount) : emp.basic_salary;
    const totalAllowance = totalEarnings - basicSalary;
    // Net = earnings (basic+allowance items) + overtime pay + extra allowance
    // - item deductions - advance/late/absent deductions. Matches the
    // reference Salary Sheet formula (e.g. Basic + OT Pay + Extra Allowance − Late Fee).
    const otPay           = Number(overtime_pay) || 0;
    const extraAllowance  = Number(extra_allowance) || 0;
    const advanceDed      = Number(advance_deduction) || 0;
    const lateFeeAmt      = Number(late_fee) || 0;
    const absentPayAmt    = Number(absent_pay) || 0;
    const netSalary = totalEarnings + otPay + extraAllowance - totalDeduction - advanceDed - lateFeeAmt - absentPayAmt;
    const broughtForwardDue = await getCarryForwardDue(Number(employee_id), payroll_month);

    const payResult = await query(
      `INSERT INTO hr_payrolls
         (employee_id, payroll_month, basic_salary, total_allowance, total_deduction, net_salary,
          working_days, overtime_days, overtime_pay, extra_allowance,
          advance_deduction, late_days, late_fee, absent_days, absent_pay,
          brought_forward_due,
          payment_method, payment_reference, notes, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      [
        Number(employee_id), payroll_month,
        basicSalary, Math.max(totalAllowance, 0), totalDeduction, netSalary,
        Number(working_days) || 0, Number(overtime_days) || 0, otPay, extraAllowance,
        advanceDed, Number(late_days) || 0, lateFeeAmt, Number(absent_days) || 0, absentPayAmt,
        broughtForwardDue,
        payment_method || null, payment_reference || null,
        notes || null, created_by_name,
      ]
    );

    const payrollId = payResult.rows[0].id;
    for (const item of allItems) {
      await query(
        `INSERT INTO hr_payroll_items (payroll_id, component_name, component_type, amount)
         VALUES ($1,$2,$3,$4)`,
        [payrollId, item.component_name, item.component_type, Number(item.amount)]
      );
    }

    res.status(201).json({ id: payrollId, message: 'Payroll created' });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'Payroll already exists for this employee and month' });
    next(err);
  }
});

// ── Bulk Generate ─────────────────────────────────────────────────────────────

payrollRouter.post('/bulk-generate', async (req, res, next) => {
  try {
    const { payroll_month } = req.body;
    if (!payroll_month) return res.status(400).json({ message: 'payroll_month is required (YYYY-MM)' });

    const created_by_name = req.user?.username || 'System';

    const empResult = await query(
      `SELECT id, basic_salary::float8 FROM hr_employees
       WHERE NOT is_deleted AND employment_status IN ('Active','Probation')`
    );

    let created = 0, skipped = 0;

    for (const emp of empResult.rows) {
      try {
        const payRow = await query(
          `INSERT INTO hr_payrolls
             (employee_id, payroll_month, basic_salary, total_allowance, total_deduction, net_salary, created_by_name)
           VALUES ($1,$2,$3,0,0,$3,$4)
           ON CONFLICT (employee_id, payroll_month) DO NOTHING
           RETURNING id`,
          [emp.id, payroll_month, emp.basic_salary, created_by_name]
        );
        if (payRow.rows.length) {
          await query(
            `INSERT INTO hr_payroll_items (payroll_id, component_name, component_type, amount)
             VALUES ($1,'Basic Salary','Earning',$2)`,
            [payRow.rows[0].id, emp.basic_salary]
          );
          created++;
        } else {
          skipped++;
        }
      } catch { skipped++; }
    }

    res.json({ message: `Payroll generated for ${payroll_month}`, created, skipped });
  } catch (err) { next(err); }
});

// ── Update Payroll Items ──────────────────────────────────────────────────────

payrollRouter.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const {
      items = [], notes, payment_method, payment_reference,
      working_days, overtime_days, overtime_pay, extra_allowance,
      advance_deduction, late_days, late_fee, absent_days, absent_pay,
    } = req.body;

    const existing = await query(
      `SELECT payment_status FROM hr_payrolls WHERE id=$1`, [id]
    );
    if (!existing.rows.length) return res.status(404).json({ message: 'Payroll not found' });
    if (existing.rows[0].payment_status !== 'Draft')
      return res.status(400).json({ message: 'Only Draft payrolls can be edited' });

    const totalEarnings  = items.filter(i => i.component_type === 'Earning').reduce((s, i) => s + Number(i.amount), 0);
    const totalDeduction = items.filter(i => i.component_type === 'Deduction').reduce((s, i) => s + Number(i.amount), 0);
    const basicItem      = items.find(i => i.component_name === 'Basic Salary');
    const basicSalary    = basicItem ? Number(basicItem.amount) : 0;
    const totalAllowance = totalEarnings - basicSalary;
    const otPay           = Number(overtime_pay) || 0;
    const extraAllowance  = Number(extra_allowance) || 0;
    const advanceDed      = Number(advance_deduction) || 0;
    const lateFeeAmt      = Number(late_fee) || 0;
    const absentPayAmt    = Number(absent_pay) || 0;
    const netSalary = totalEarnings + otPay + extraAllowance - totalDeduction - advanceDed - lateFeeAmt - absentPayAmt;

    await query(`DELETE FROM hr_payroll_items WHERE payroll_id=$1`, [id]);
    for (const item of items) {
      await query(
        `INSERT INTO hr_payroll_items (payroll_id, component_name, component_type, amount)
         VALUES ($1,$2,$3,$4)`,
        [id, item.component_name, item.component_type, Number(item.amount)]
      );
    }

    await query(
      `UPDATE hr_payrolls SET
         basic_salary=$1, total_allowance=$2, total_deduction=$3, net_salary=$4,
         working_days=$5, overtime_days=$6, overtime_pay=$7, extra_allowance=$8,
         advance_deduction=$9, late_days=$10, late_fee=$11, absent_days=$12, absent_pay=$13,
         notes=$14, payment_method=$15, payment_reference=$16, updated_at=CURRENT_TIMESTAMP
       WHERE id=$17`,
      [basicSalary, Math.max(totalAllowance, 0), totalDeduction, netSalary,
       Number(working_days) || 0, Number(overtime_days) || 0, otPay, extraAllowance,
       advanceDed, Number(late_days) || 0, lateFeeAmt, Number(absent_days) || 0, absentPayAmt,
       notes || null, payment_method || null, payment_reference || null, id]
    );

    res.json({ message: 'Payroll updated' });
  } catch (err) { next(err); }
});

// ── Approve ───────────────────────────────────────────────────────────────────

payrollRouter.post('/:id/approve', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const approved_by_name = req.user?.username || 'System';

    const r = await query(
      `UPDATE hr_payrolls SET payment_status='Approved', approved_by_name=$1,
       approved_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
       WHERE id=$2 AND payment_status='Draft' RETURNING id`,
      [approved_by_name, id]
    );
    if (!r.rows.length) return res.status(400).json({ message: 'Payroll not in Draft status' });
    res.json({ message: 'Payroll approved' });
  } catch (err) { next(err); }
});

// ── Mark Paid ─────────────────────────────────────────────────────────────────

payrollRouter.post('/:id/pay', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { payment_date, payment_method, payment_reference, paid_amount } = req.body;

    const existing = await query(
      `SELECT net_salary::float8, brought_forward_due::float8 FROM hr_payrolls
       WHERE id=$1 AND payment_status='Approved'`,
      [id]
    );
    if (!existing.rows.length) return res.status(400).json({ message: 'Payroll not in Approved status' });

    const totalPayable = existing.rows[0].net_salary + existing.rows[0].brought_forward_due;
    const paidAmt = paid_amount !== undefined && paid_amount !== null && paid_amount !== ''
      ? Number(paid_amount)
      : totalPayable;

    const r = await query(
      `UPDATE hr_payrolls SET
         payment_status='Paid',
         paid_amount=$1,
         payment_date=COALESCE($2::date, CURRENT_DATE),
         payment_method=COALESCE($3, payment_method),
         payment_reference=COALESCE($4, payment_reference),
         updated_at=CURRENT_TIMESTAMP
       WHERE id=$5 AND payment_status='Approved' RETURNING id`,
      [paidAmt, payment_date || null, payment_method || null, payment_reference || null, id]
    );
    if (!r.rows.length) return res.status(400).json({ message: 'Payroll not in Approved status' });
    res.json({ message: 'Payroll marked as paid' });
  } catch (err) { next(err); }
});

// ── Revert to Draft ───────────────────────────────────────────────────────────

payrollRouter.post('/:id/revert', async (req, res, next) => {
  try {
    const r = await query(
      `UPDATE hr_payrolls SET payment_status='Draft', approved_by_name=NULL,
       approved_at=NULL, updated_at=CURRENT_TIMESTAMP
       WHERE id=$1 AND payment_status='Approved' RETURNING id`,
      [Number(req.params.id)]
    );
    if (!r.rows.length) return res.status(400).json({ message: 'Can only revert Approved payrolls' });
    res.json({ message: 'Reverted to Draft' });
  } catch (err) { next(err); }
});

// ── Delete Draft ──────────────────────────────────────────────────────────────

payrollRouter.delete('/:id', async (req, res, next) => {
  try {
    const r = await query(
      `DELETE FROM hr_payrolls WHERE id=$1 AND payment_status='Draft' RETURNING id`,
      [Number(req.params.id)]
    );
    if (!r.rows.length) return res.status(400).json({ message: 'Only Draft payrolls can be deleted' });
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
});

// ── Salary Slip Data ──────────────────────────────────────────────────────────

payrollRouter.get('/:id/slip', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [payResult, itemsResult] = await Promise.all([
      query(
        `SELECT p.*,
                p.basic_salary::float8, p.total_allowance::float8,
                p.total_deduction::float8, p.net_salary::float8,
                e.full_name AS employee_name, e.employee_code,
                e.mobile, e.joining_date, e.payment_method AS emp_payment_method,
                e.bank_name, e.account_number, e.tax_id,
                d.name AS department_name, des.title AS designation_title
         FROM hr_payrolls p
         JOIN hr_employees e ON e.id = p.employee_id
         LEFT JOIN hr_departments d ON d.id = e.department_id
         LEFT JOIN hr_designations des ON des.id = e.designation_id
         WHERE p.id = $1`,
        [id]
      ),
      query(
        `SELECT component_name, component_type, amount::float8
         FROM hr_payroll_items WHERE payroll_id=$1 ORDER BY component_type DESC, id`,
        [id]
      ),
    ]);

    if (!payResult.rows.length) return res.status(404).json({ message: 'Payroll not found' });
    const slip = { ...payResult.rows[0], items: itemsResult.rows };
    const earnings   = itemsResult.rows.filter(i => i.component_type === 'Earning');
    const deductions = itemsResult.rows.filter(i => i.component_type === 'Deduction');
    res.json({ ...slip, earnings, deductions });
  } catch (err) { next(err); }
});

// ── Reports ───────────────────────────────────────────────────────────────────

payrollRouter.get('/reports/salary-register', async (req, res, next) => {
  try {
    const { payroll_month, department_id, project } = req.query;
    const params = [];
    const clauses = [];

    if (payroll_month)   { params.push(payroll_month);          clauses.push(`p.payroll_month = $${params.length}`); }
    if (department_id)   { params.push(Number(department_id));  clauses.push(`e.department_id = $${params.length}`); }
    if (project)          { params.push(project);                clauses.push(`e.project = $${params.length}`); }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const r = await query(
      `SELECT p.payroll_month, p.payment_status, p.payment_date,
              p.basic_salary::float8, p.total_allowance::float8,
              p.total_deduction::float8, p.net_salary::float8,
              p.working_days::float8, p.overtime_days::float8, p.overtime_pay::float8,
              p.extra_allowance::float8, p.advance_deduction::float8,
              p.late_days::float8, p.late_fee::float8, p.absent_days::float8, p.absent_pay::float8,
              p.brought_forward_due::float8, p.paid_amount::float8,
              (p.net_salary + p.brought_forward_due)::float8 AS total_payable,
              GREATEST(p.net_salary + p.brought_forward_due - p.paid_amount, 0)::float8 AS due_amount,
              e.employee_code, e.full_name AS employee_name, e.project,
              d.name AS department_name, des.title AS designation_title
       FROM hr_payrolls p
       JOIN hr_employees e ON e.id = p.employee_id
       LEFT JOIN hr_departments d ON d.id = e.department_id
       LEFT JOIN hr_designations des ON des.id = e.designation_id
       ${where}
       ORDER BY p.payroll_month DESC, e.full_name`,
      params
    );
    res.json({ data: r.rows });
  } catch (err) { next(err); }
});

// Bulk payslip data for a month — powers the "Print All Payslips" PDF so the
// frontend doesn't need one request per employee.
payrollRouter.get('/reports/payslips', async (req, res, next) => {
  try {
    const { payroll_month, payment_status } = req.query;
    if (!payroll_month) return res.status(400).json({ message: 'payroll_month is required' });

    const params = [payroll_month];
    const clauses = ['p.payroll_month = $1'];
    if (payment_status) { params.push(payment_status); clauses.push(`p.payment_status = $${params.length}`); }

    const payResult = await query(
      `SELECT p.*,
              p.basic_salary::float8, p.total_allowance::float8,
              p.total_deduction::float8, p.net_salary::float8,
              e.full_name AS employee_name, e.employee_code,
              e.mobile, e.joining_date, e.payment_method AS emp_payment_method,
              e.bank_name, e.account_number, e.tax_id,
              d.name AS department_name, des.title AS designation_title
       FROM hr_payrolls p
       JOIN hr_employees e ON e.id = p.employee_id
       LEFT JOIN hr_departments d ON d.id = e.department_id
       LEFT JOIN hr_designations des ON des.id = e.designation_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.full_name`,
      params
    );

    const payrollIds = payResult.rows.map(r => r.id);
    const itemsResult = payrollIds.length
      ? await query(
          `SELECT payroll_id, component_name, component_type, amount::float8
           FROM hr_payroll_items WHERE payroll_id = ANY($1) ORDER BY payroll_id, component_type DESC, id`,
          [payrollIds]
        )
      : { rows: [] };

    const itemsByPayroll = new Map();
    for (const item of itemsResult.rows) {
      if (!itemsByPayroll.has(item.payroll_id)) itemsByPayroll.set(item.payroll_id, []);
      itemsByPayroll.get(item.payroll_id).push(item);
    }

    const data = payResult.rows.map(p => {
      const items = itemsByPayroll.get(p.id) || [];
      return {
        ...p,
        earnings: items.filter(i => i.component_type === 'Earning'),
        deductions: items.filter(i => i.component_type === 'Deduction'),
      };
    });

    res.json({ data });
  } catch (err) { next(err); }
});

// ── Report PDFs (saved history) ─────────────────────────────────────────────────

payrollRouter.post('/reports/salary-report-pdf', async (req, res, next) => {
  try {
    const { payroll_month, department_id, employee_count, total_net_salary, pdf_base64 } = req.body;
    if (!payroll_month) return res.status(400).json({ message: 'payroll_month is required' });
    if (!pdf_base64) return res.status(400).json({ message: 'pdf_base64 is required' });

    const pdfBuffer = Buffer.from(pdf_base64, 'base64');
    const r = await query(
      `INSERT INTO hr_salary_report_pdfs
         (payroll_month, department_id, employee_count, total_net_salary, pdf_data, generated_by_name)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, payroll_month, department_id, employee_count, total_net_salary::float8, created_at`,
      [payroll_month, department_id || null, Number(employee_count) || 0, Number(total_net_salary) || 0,
       pdfBuffer, req.user?.username || null]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) { next(err); }
});

payrollRouter.get('/reports/salary-report-pdf', async (req, res, next) => {
  try {
    const { payroll_month } = req.query;
    const params = [];
    const clauses = [];
    if (payroll_month) { params.push(payroll_month); clauses.push(`r.payroll_month = $${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const r = await query(
      `SELECT r.id, r.payroll_month, r.department_id, d.name AS department_name,
              r.employee_count, r.total_net_salary::float8, r.generated_by_name, r.created_at
       FROM hr_salary_report_pdfs r
       LEFT JOIN hr_departments d ON d.id = r.department_id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT 50`,
      params
    );
    res.json({ data: r.rows });
  } catch (err) { next(err); }
});

payrollRouter.get('/reports/salary-report-pdf/:id/pdf', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const r = await query('SELECT pdf_data, payroll_month FROM hr_salary_report_pdfs WHERE id = $1', [id]);
    if (!r.rows.length) return res.status(404).json({ message: 'Not found' });
    const { pdf_data, payroll_month } = r.rows[0];
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="salary-report-${payroll_month}.pdf"`);
    res.send(pdf_data);
  } catch (err) { next(err); }
});

payrollRouter.post('/reports/payslip-batch-pdf', async (req, res, next) => {
  try {
    const { payroll_month, payment_status_filter, employee_count, pdf_base64 } = req.body;
    if (!payroll_month) return res.status(400).json({ message: 'payroll_month is required' });
    if (!pdf_base64) return res.status(400).json({ message: 'pdf_base64 is required' });

    const pdfBuffer = Buffer.from(pdf_base64, 'base64');
    const r = await query(
      `INSERT INTO hr_payslip_batch_pdfs
         (payroll_month, payment_status_filter, employee_count, pdf_data, generated_by_name)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, payroll_month, payment_status_filter, employee_count, created_at`,
      [payroll_month, payment_status_filter || null, Number(employee_count) || 0, pdfBuffer, req.user?.username || null]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) { next(err); }
});

payrollRouter.get('/reports/payslip-batch-pdf', async (req, res, next) => {
  try {
    const { payroll_month } = req.query;
    const params = [];
    const clauses = [];
    if (payroll_month) { params.push(payroll_month); clauses.push(`payroll_month = $${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const r = await query(
      `SELECT id, payroll_month, payment_status_filter, employee_count, generated_by_name, created_at
       FROM hr_payslip_batch_pdfs
       ${where}
       ORDER BY created_at DESC
       LIMIT 50`,
      params
    );
    res.json({ data: r.rows });
  } catch (err) { next(err); }
});

payrollRouter.get('/reports/payslip-batch-pdf/:id/pdf', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const r = await query('SELECT pdf_data, payroll_month FROM hr_payslip_batch_pdfs WHERE id = $1', [id]);
    if (!r.rows.length) return res.status(404).json({ message: 'Not found' });
    const { pdf_data, payroll_month } = r.rows[0];
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="payslips-${payroll_month}.pdf"`);
    res.send(pdf_data);
  } catch (err) { next(err); }
});
