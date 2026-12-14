import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Users, Plus, Search, X, Edit2, Trash2, Eye,
  Building2, UserCheck, AlertTriangle,
  CheckCircle2, Clock, TrendingUp, FileText, Printer, Download,
  BarChart2, RefreshCw, Banknote, CalendarDays, Camera, Mail, Filter, History, Upload
} from 'lucide-react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { ShareEmailModal, buildEmailHtml } from './ShareEmailModal';
import { Modal } from './Modal';
import { LoadingState } from './Spinner';
import { EmptyState } from './EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { TabBar } from './TabBar';
import logo from '../../../logo.png';
import defaultSignature from '../../../default_signature.png';

// ── Types ──────────────────────────────────────────────────────────────────────

type Tab = 'dashboard' | 'employees' | 'payroll' | 'departments' | 'reports' | 'attendance';
type EmpStatus = 'Active' | 'Probation' | 'Resigned' | 'Terminated' | 'Retired';
type EmpType = 'Permanent' | 'Contract' | 'Volunteer' | 'Consultant';
type PayStatus = 'Draft' | 'Approved' | 'Paid';
type CompType = 'Earning' | 'Deduction';

interface Department { id: number; name: string; code?: string; head_name?: string; description?: string; is_active: boolean; employee_count?: number; designation_count?: number; }
interface Designation { id: number; title: string; department_id?: number; department_name?: string; grade?: string; is_active: boolean; employee_count?: number; }
interface Employee {
  id: number; employee_code: string; full_name: string; photo?: string;
  gender?: string; date_of_birth?: string; blood_group?: string;
  national_id?: string; passport_number?: string; mobile?: string; email?: string;
  present_address?: string; permanent_address?: string;
  emergency_contact_name?: string; emergency_contact_number?: string; emergency_contact_relation?: string;
  employee_type: EmpType; department_id?: number; department_name?: string;
  designation_id?: number; designation_title?: string;
  reporting_manager_id?: number; manager_name?: string;
  joining_date?: string; confirmation_date?: string;
  employment_status: EmpStatus; office_location?: string; work_email?: string;
  employee_category?: string; project?: string; basic_salary: number; salary_grade?: string;
  payment_method?: string; bank_name?: string; bank_branch?: string;
  account_number?: string; routing_number?: string;
  mobile_wallet_number?: string; tax_id?: string;
  linked_user_id?: number | null;
  documents?: EmpDoc[];
}
interface EmpDoc { id: number; document_type: string; file_name: string; file_size?: number; uploaded_by_name?: string; created_at: string; }
interface PayrollItem { component_name: string; component_type: CompType; amount: number; }
interface Payroll {
  id: number; employee_id: number; employee_name?: string; employee_code?: string;
  department_name?: string; designation_title?: string; project?: string;
  payroll_month: string; basic_salary: number; total_allowance: number;
  total_deduction: number; net_salary: number; payment_status: PayStatus;
  working_days?: number; overtime_days?: number; overtime_pay?: number;
  extra_allowance?: number; advance_deduction?: number;
  late_days?: number; late_fee?: number; absent_days?: number; absent_pay?: number;
  brought_forward_due?: number; paid_amount?: number; total_payable?: number; due_amount?: number;
  payment_date?: string; payment_method?: string; payment_reference?: string;
  notes?: string; approved_by_name?: string; approved_at?: string;
  created_by_name?: string; items?: PayrollItem[];
  earnings?: PayrollItem[]; deductions?: PayrollItem[];
}
interface SalaryComponent { id: number; name: string; component_type: CompType; is_default: boolean; }
interface DashboardData {
  employee_stats: { total_employees: number; active_employees: number; probation_employees: number; new_this_month: number };
  department_stats: { name: string; employee_count: number }[];
  payroll_stats: { total_payrolls: number; paid: number; approved: number; draft: number; total_paid_amount: number };
  recent_joiners: { id: number; employee_code: string; full_name: string; joining_date?: string; department_name?: string; designation_title?: string }[];
  payroll_this_month: { month: string; total_records: number; total_net: number; total_basic: number };
}

// ── API Helper ────────────────────────────────────────────────────────────────

const HR_API = '/api/hr';

async function hrFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem('authToken');
  const res = await fetch(`${HR_API}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text || `Request failed: ${res.status}`;
    try { message = JSON.parse(text)?.message || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return res.json();
}

// ── Constants ─────────────────────────────────────────────────────────────────

const EMP_STATUSES: EmpStatus[] = ['Active', 'Probation', 'Resigned', 'Terminated', 'Retired'];
const EMP_TYPES: EmpType[] = ['Permanent', 'Contract', 'Volunteer', 'Consultant'];
const PAY_METHODS = ['Bank', 'bKash', 'Nagad', 'Cash'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const DOC_TYPES = ['NID', 'Passport', 'Appointment Letter', 'Contract', 'CV', 'Academic Certificate', 'Experience Certificate', 'Bank Cheque Copy', 'Other'];

const STATUS_COLORS: Record<EmpStatus, string> = {
  Active: 'bg-green-100 text-green-700',
  Probation: 'bg-blue-100 text-blue-700',
  Resigned: 'bg-amber-100 text-amber-700',
  Terminated: 'bg-red-100 text-red-700',
  Retired: 'bg-gray-100 text-gray-600',
};
const PAY_STATUS_COLORS: Record<PayStatus, string> = {
  Draft: 'bg-gray-100 text-gray-700',
  Approved: 'bg-amber-100 text-amber-700',
  Paid: 'bg-green-100 text-green-700',
};
const TYPE_COLORS: Record<EmpType, string> = {
  Permanent: 'bg-purple-100 text-purple-700',
  Contract: 'bg-blue-100 text-blue-700',
  Volunteer: 'bg-teal-100 text-teal-700',
  Consultant: 'bg-orange-100 text-orange-700',
};

function fmt(n?: number | null) { return `৳${Number(n ?? 0).toLocaleString()}`; }
function fmtDate(d?: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtMonth(m?: string) {
  if (!m) return '—';
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
function currentMonth() { return new Date().toISOString().slice(0, 7); }
// Total calendar days in a YYYY-MM month — includes weekends/holidays, since
// "Working Day" on the Salary Sheet means the full month, not a working-days-
// only count.
function daysInMonth(m: string): number {
  const [y, mo] = m.split('-').map(Number);
  if (!y || !mo) return 30;
  return new Date(y, mo, 0).getDate();
}
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Renders a DOM node to a base64 PDF. `mode: 'flow'` auto-paginates one tall
// capture across pages (good for a single continuous document, e.g. a table).
// `mode: 'pages'` captures each ref in `pageRefs` as its own dedicated page
// (good for a fixed layout where content must not split mid-item).
async function waitForImages(root: HTMLElement) {
  await Promise.all(
    Array.from(root.querySelectorAll('img')).map((img) =>
      img.complete ? Promise.resolve() : new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      })
    )
  );
}

// html2canvas 1.4.1 can't parse modern CSS color functions (oklch, oklab,
// color-mix) — and it trips on them even when no *element* actually uses
// them, because Tailwind v4's generated stylesheet declares its entire
// color palette as `--color-*: oklch(...)` custom properties on `:root`,
// and html2canvas parses stylesheet rules directly (not just resolved
// per-element computed styles) while building its internal style model.
// Every HR PDF capture target below is built with plain inline hex styles
// specifically so it never NEEDS the app's stylesheet — so the simplest
// fully robust fix is to strip all stylesheets from the document html2canvas
// actually renders from (the `onclone` hook), which can't affect the live
// page since it only touches the disposable clone.
function neutralizeUnsupportedColorsInClone(clonedDoc: Document) {
  clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach(el => el.remove());
  const style = clonedDoc.createElement('style');
  style.textContent = '* { outline-color: transparent !important; }';
  clonedDoc.head.appendChild(style);
}


async function generatePagedPdfBase64(pageEls: HTMLElement[], orientation: 'portrait' | 'landscape' = 'portrait'): Promise<string | null> {
  try {
    const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let i = 0; i < pageEls.length; i++) {
      const target = pageEls[i];
      await waitForImages(target);
      const canvas = await html2canvas(target, { scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff', logging: false, onclone: neutralizeUnsupportedColorsInClone });
      const imgData = canvas.toDataURL('image/png');
      const scaleRatio = pdfW / canvas.width;
      const scaledH = canvas.height * scaleRatio;
      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, 0, pdfW, Math.min(scaledH, pdfH));
    }

    const bytes = new Uint8Array(pdf.output('arraybuffer'));
    let binary = '';
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary);
  } catch (e) {
    console.error('[HR] Paged PDF generation failed:', e);
    return null;
  }
}

function downloadBlobAsFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function downloadBase64Pdf(base64: string, filename: string) {
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  downloadBlobAsFile(new Blob([buf], { type: 'application/pdf' }), filename);
}

// Saved-PDF history endpoints require the Bearer auth header (JWT lives in
// localStorage, not a cookie), so a plain <a href> download fails with 401 —
// fetch with the header and build a Blob instead, same pattern as
// api.downloadReceiptPDF/downloadLetterPDF elsewhere in the app.
async function downloadHrPdf(path: string, filename: string) {
  const token = localStorage.getItem('authToken');
  const res = await fetch(`${HR_API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text || 'Failed to download PDF';
    try { message = JSON.parse(text)?.message || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  downloadBlobAsFile(await res.blob(), filename);
}

// Letterhead block, mirrored from AcknowledgmentLetter.tsx / Accounting.tsx so
// every printable HR document shares the same brand chrome. Uses plain inline
// hex-color styles (not Tailwind classes) so it's safe inside any html2canvas
// capture target — Tailwind v4's default palette emits oklch() colors, which
// html2canvas 1.4.1 cannot parse and throws on (see the identical convention
// in Accounting.tsx's `#money-receipt-print-root`).
function Letterhead({ compact }: { compact?: boolean }) {
  return (
    <div style={{ textAlign: 'center', borderBottom: '2px solid #14856E', paddingBottom: compact ? '6px' : '12px', marginBottom: compact ? '10px' : '20px' }}>
      <img src={logo} alt="Sombhabona logo" style={{ height: compact ? '28px' : '44px', width: 'auto', margin: '0 auto', display: 'block' }} />
      <p style={{ fontSize: compact ? '9px' : '12px', color: '#4b5563', marginTop: '8px' }}>
        756 West Sewrapara, Mirpur, Dhaka | Phone: 01737243447 | Email: info@sombhabona.org
      </p>
    </div>
  );
}

// ── Dashboard Tab ──────────────────────────────────────────────────────────────

function DashboardTab() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    hrFetch<DashboardData>('/dashboard/')
      .then(setData).catch(console.error).finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading dashboard…" fullHeight />;
  if (!data) return null;

  const { employee_stats: es, payroll_this_month: pm } = data;

  const cards = [
    { label: 'Total Employees', value: es.total_employees, icon: Users, color: 'bg-blue-50 text-blue-600', border: 'border-blue-100' },
    { label: 'Active', value: es.active_employees, icon: UserCheck, color: 'bg-green-50 text-green-600', border: 'border-green-100' },
    { label: 'Probation', value: es.probation_employees, icon: Clock, color: 'bg-amber-50 text-amber-600', border: 'border-amber-100' },
    { label: 'New This Month', value: es.new_this_month, icon: TrendingUp, color: 'bg-purple-50 text-purple-600', border: 'border-purple-100' },
    { label: 'Payroll This Month', value: fmt(pm?.total_net), icon: Banknote, color: 'bg-teal-50 text-teal-600', border: 'border-teal-100' },
    { label: 'Payroll Records', value: pm?.total_records ?? 0, icon: FileText, color: 'bg-indigo-50 text-indigo-600', border: 'border-indigo-100' },
  ];

  const maxEmp = Math.max(...data.department_stats.map(d => d.employee_count), 1);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {cards.map(c => (
          <div key={c.label} className={`bg-white rounded-xl border ${c.border} p-4`}>
            <div className={`w-9 h-9 rounded-lg ${c.color} flex items-center justify-center mb-3`}>
              <c.icon size={18} />
            </div>
            <p className="text-2xl font-bold text-gray-900">{c.value}</p>
            <p className="text-xs text-gray-500 mt-0.5">{c.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
            <Building2 size={16} className="text-[#14856E]" />
            Employees by Department
          </h3>
          {data.department_stats.filter(d => d.employee_count > 0).length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">No employees yet</p>
          ) : (
            <div className="space-y-3">
              {data.department_stats.filter(d => d.employee_count > 0).map(d => (
                <div key={d.name} className="flex items-center gap-3">
                  <span className="w-32 text-sm text-gray-600 flex-shrink-0 truncate">{d.name}</span>
                  <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
                    <div className="bg-[#14856E] h-full rounded-full" style={{ width: `${(d.employee_count / maxEmp) * 100}%` }} />
                  </div>
                  <span className="w-6 text-sm font-bold text-gray-700 text-right">{d.employee_count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
            <Users size={16} className="text-[#14856E]" />
            Recent Joiners
          </h3>
          {data.recent_joiners.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">No employees yet</p>
          ) : (
            <div className="space-y-3">
              {data.recent_joiners.map(e => (
                <div key={e.id} className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#14856E] text-white flex items-center justify-center font-bold text-sm flex-shrink-0">
                    {e.full_name[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800 truncate">{e.full_name}</p>
                    <p className="text-xs text-gray-500">{e.department_name || '—'} · {e.designation_title || '—'}</p>
                  </div>
                  <span className="text-xs text-gray-400 flex-shrink-0">{fmtDate(e.joining_date)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Employee Form Modal ────────────────────────────────────────────────────────

function EmployeeFormModal({ editing, departments, designations, employees, onClose, onSaved }: {
  editing?: Employee | null;
  departments: Department[];
  designations: Designation[];
  employees: Employee[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [section, setSection] = useState<'personal' | 'employment' | 'financial'>('personal');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<string>(editing?.photo ?? '');
  const photoRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    full_name: editing?.full_name ?? '',
    gender: editing?.gender ?? '',
    date_of_birth: editing?.date_of_birth?.slice(0, 10) ?? '',
    blood_group: editing?.blood_group ?? '',
    national_id: editing?.national_id ?? '',
    passport_number: editing?.passport_number ?? '',
    mobile: editing?.mobile ?? '',
    email: editing?.email ?? '',
    present_address: editing?.present_address ?? '',
    permanent_address: editing?.permanent_address ?? '',
    emergency_contact_name: editing?.emergency_contact_name ?? '',
    emergency_contact_number: editing?.emergency_contact_number ?? '',
    emergency_contact_relation: editing?.emergency_contact_relation ?? '',
    employee_type: editing?.employee_type ?? 'Permanent',
    department_id: editing?.department_id ? String(editing.department_id) : '',
    designation_id: editing?.designation_id ? String(editing.designation_id) : '',
    reporting_manager_id: editing?.reporting_manager_id ? String(editing.reporting_manager_id) : '',
    joining_date: editing?.joining_date?.slice(0, 10) ?? '',
    confirmation_date: editing?.confirmation_date?.slice(0, 10) ?? '',
    employment_status: editing?.employment_status ?? 'Probation',
    office_location: editing?.office_location ?? '',
    work_email: editing?.work_email ?? '',
    employee_category: editing?.employee_category ?? '',
    project: editing?.project ?? '',
    basic_salary: editing?.basic_salary ? String(editing.basic_salary) : '',
    salary_grade: editing?.salary_grade ?? '',
    payment_method: editing?.payment_method ?? 'Bank',
    bank_name: editing?.bank_name ?? '',
    bank_branch: editing?.bank_branch ?? '',
    account_number: editing?.account_number ?? '',
    routing_number: editing?.routing_number ?? '',
    mobile_wallet_number: editing?.mobile_wallet_number ?? '',
    tax_id: editing?.tax_id ?? '',
    linked_user_id: editing?.linked_user_id ? String(editing.linked_user_id) : '',
  });
  const [loginAccounts, setLoginAccounts] = useState<{ id: number; username: string; full_name: string }[]>([]);

  useEffect(() => {
    const token = localStorage.getItem('authToken');
    fetch('/api/v1/admin/users', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => setLoginAccounts(data.users ?? data ?? []))
      .catch(() => setLoginAccounts([])); // non-admin users can't list accounts — field just stays empty
  }, []);

  const f = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(p => ({ ...p, [field]: e.target.value }));

  const save = async () => {
    setError('');
    if (!form.full_name.trim()) { setError('Full name is required'); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        photo: photo || null,
        department_id: form.department_id ? Number(form.department_id) : null,
        designation_id: form.designation_id ? Number(form.designation_id) : null,
        reporting_manager_id: form.reporting_manager_id ? Number(form.reporting_manager_id) : null,
        basic_salary: Number(form.basic_salary || 0),
        linked_user_id: form.linked_user_id ? Number(form.linked_user_id) : null,
      };
      if (editing) {
        await hrFetch(`/employees/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await hrFetch('/employees/', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved(); onClose();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const sectionClass = (s: typeof section) =>
    `px-4 py-2 text-sm font-medium border-b-2 transition-colors ${section === s ? 'border-[#14856E] text-[#14856E]' : 'border-transparent text-gray-500 hover:text-gray-700'}`;

  const inp = 'mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]';
  const lbl = 'text-xs font-medium text-gray-600';
  const titleId = useId();

  return (
    <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-2xl my-4">
        <div className="flex items-center justify-between p-5 border-b border-gray-200">
          <h3 id={titleId} className="text-lg font-bold text-gray-900">{editing ? 'Edit Employee' : 'New Employee'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>

        <div className="flex border-b border-gray-200 px-5">
          {(['personal', 'employment', 'financial'] as const).map(s => (
            <button key={s} onClick={() => setSection(s)} className={sectionClass(s)}>
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
          <ErrorBanner message={error} />

          {section === 'personal' && (
            <>
              {/* Photo upload */}
              <div className="flex justify-center mb-2">
                <div className="relative">
                  <div
                    onClick={() => photoRef.current?.click()}
                    className="w-24 h-24 rounded-full border-2 border-dashed border-gray-300 hover:border-[#14856E] cursor-pointer overflow-hidden flex items-center justify-center bg-gray-50 transition-colors"
                  >
                    {photo ? (
                      <img src={photo} alt="Photo" className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex flex-col items-center text-gray-400">
                        <Camera size={22} />
                        <span className="text-[10px] mt-1">Upload Photo</span>
                      </div>
                    )}
                  </div>
                  {photo && (
                    <button onClick={() => setPhoto('')}
                      className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600">
                      <X size={10} />
                    </button>
                  )}
                  <input ref={photoRef} type="file" accept="image/*" className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setPhoto(reader.result as string);
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }} />
                </div>
              </div>
              <p className="text-center text-xs text-gray-400 -mt-1 mb-1">Passport size photo (JPG/PNG)</p>

              <div><label className={lbl}>Full Name *</label><input value={form.full_name} onChange={f('full_name')} className={inp} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Gender</label>
                  <select value={form.gender} onChange={f('gender')} className={inp}>
                    <option value="">Select</option>
                    {['Male','Female','Other'].map(g => <option key={g}>{g}</option>)}
                  </select>
                </div>
                <div><label className={lbl}>Blood Group</label>
                  <select value={form.blood_group} onChange={f('blood_group')} className={inp}>
                    <option value="">Select</option>
                    {BLOOD_GROUPS.map(g => <option key={g}>{g}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Date of Birth</label><input type="date" value={form.date_of_birth} onChange={f('date_of_birth')} className={inp} /></div>
                <div><label className={lbl}>National ID</label><input value={form.national_id} onChange={f('national_id')} className={inp} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Mobile</label><input value={form.mobile} onChange={f('mobile')} className={inp} /></div>
                <div><label className={lbl}>Email</label><input type="email" value={form.email} onChange={f('email')} className={inp} /></div>
              </div>
              <div><label className={lbl}>Present Address</label><textarea value={form.present_address} onChange={f('present_address')} rows={2} className={`${inp} resize-none`} /></div>
              <div><label className={lbl}>Permanent Address</label><textarea value={form.permanent_address} onChange={f('permanent_address')} rows={2} className={`${inp} resize-none`} /></div>
              <div className="grid grid-cols-3 gap-3">
                <div><label className={lbl}>Emergency Contact</label><input value={form.emergency_contact_name} onChange={f('emergency_contact_name')} className={inp} placeholder="Name" /></div>
                <div><label className={lbl}>Number</label><input value={form.emergency_contact_number} onChange={f('emergency_contact_number')} className={inp} /></div>
                <div><label className={lbl}>Relation</label><input value={form.emergency_contact_relation} onChange={f('emergency_contact_relation')} className={inp} placeholder="e.g. Spouse" /></div>
              </div>
            </>
          )}

          {section === 'employment' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Employee Type</label>
                  <select value={form.employee_type} onChange={f('employee_type')} className={inp}>
                    {EMP_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div><label className={lbl}>Status</label>
                  <select value={form.employment_status} onChange={f('employment_status')} className={inp}>
                    {EMP_STATUSES.map(s => <option key={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Department</label>
                  <select value={form.department_id} onChange={f('department_id')} className={inp}>
                    <option value="">Select</option>
                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div><label className={lbl}>Designation</label>
                  <select value={form.designation_id} onChange={f('designation_id')} className={inp}>
                    <option value="">Select</option>
                    {designations.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </div>
              </div>
              <div><label className={lbl}>Reporting Manager</label>
                <select value={form.reporting_manager_id} onChange={f('reporting_manager_id')} className={inp}>
                  <option value="">None</option>
                  {employees.filter(e => e.id !== editing?.id).map(e => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
                </select>
              </div>
              <div>
                <label className={lbl}>Linked Login Account</label>
                <select value={form.linked_user_id} onChange={f('linked_user_id')} className={inp} disabled={loginAccounts.length === 0}>
                  <option value="">— Not linked —</option>
                  {loginAccounts.map(u => {
                    const linkedElsewhere = employees.find(e => e.id !== editing?.id && e.linked_user_id === u.id);
                    return (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.username}){linkedElsewhere ? ` — already linked to ${linkedElsewhere.full_name}` : ''}
                      </option>
                    );
                  })}
                </select>
                <p className="text-[11px] text-gray-400 mt-1">
                  {loginAccounts.length === 0
                    ? 'Only Admin can link an employee to a login account.'
                    : 'Usually not needed — accounts with a matching email are linked automatically. Set this only when the login email differs from the employee\'s email.'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Joining Date</label><input type="date" value={form.joining_date} onChange={f('joining_date')} className={inp} /></div>
                <div><label className={lbl}>Confirmation Date</label><input type="date" value={form.confirmation_date} onChange={f('confirmation_date')} className={inp} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Office Location</label><input value={form.office_location} onChange={f('office_location')} className={inp} /></div>
                <div><label className={lbl}>Work Email</label><input type="email" value={form.work_email} onChange={f('work_email')} className={inp} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Employee Category</label><input value={form.employee_category} onChange={f('employee_category')} className={inp} placeholder="e.g. Senior Staff" /></div>
                <div><label className={lbl}>Project</label><input value={form.project} onChange={f('project')} className={inp} placeholder="e.g. Pushpokoli School" /></div>
              </div>
            </>
          )}

          {section === 'financial' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl}>Basic Salary (৳)</label><input type="number" min="0" value={form.basic_salary} onChange={f('basic_salary')} className={inp} /></div>
                <div><label className={lbl}>Salary Grade</label><input value={form.salary_grade} onChange={f('salary_grade')} className={inp} placeholder="e.g. G-3" /></div>
              </div>
              <div><label className={lbl}>Payment Method</label>
                <select value={form.payment_method} onChange={f('payment_method')} className={inp}>
                  {PAY_METHODS.map(m => <option key={m}>{m}</option>)}
                </select>
              </div>
              {(form.payment_method === 'Bank') && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={lbl}>Bank Name</label><input value={form.bank_name} onChange={f('bank_name')} className={inp} /></div>
                    <div><label className={lbl}>Branch</label><input value={form.bank_branch} onChange={f('bank_branch')} className={inp} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={lbl}>Account Number</label><input value={form.account_number} onChange={f('account_number')} className={inp} /></div>
                    <div><label className={lbl}>Routing Number</label><input value={form.routing_number} onChange={f('routing_number')} className={inp} /></div>
                  </div>
                </>
              )}
              {(form.payment_method === 'bKash' || form.payment_method === 'Nagad') && (
                <div><label className={lbl}>Mobile Wallet Number</label><input value={form.mobile_wallet_number} onChange={f('mobile_wallet_number')} className={inp} /></div>
              )}
              <div><label className={lbl}>Tax ID (optional)</label><input value={form.tax_id} onChange={f('tax_id')} className={inp} /></div>
            </>
          )}
        </div>

        <div className="flex gap-3 p-5 border-t border-gray-200">
          <button onClick={onClose} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button onClick={save} disabled={saving} className="flex-1 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
            {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Employee'}
          </button>
        </div>
    </Modal>
  );
}

// ── Employee Detail Modal ─────────────────────────────────────────────────────

function EmployeeDetailModal({ empId, onClose, onEdit }: { empId: number; onClose: () => void; onEdit: () => void }) {
  const [emp, setEmp] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState('NID');
  const printRef = useRef<HTMLDivElement>(null);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const titleId = useId();

  const load = () => {
    setLoading(true);
    hrFetch<Employee>(`/employees/${empId}`).then(setEmp).catch(console.error).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [empId]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const file_data = (reader.result as string).split(',')[1];
        await hrFetch(`/employees/${empId}/documents`, {
          method: 'POST',
          body: JSON.stringify({ document_type: docType, file_name: file.name, file_data, file_size: file.size }),
        });
        load();
      };
      reader.readAsDataURL(file);
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const deleteDoc = async (docId: number) => {
    if (!confirm('Delete this document?')) return;
    await hrFetch(`/employees/${empId}/documents/${docId}`, { method: 'DELETE' });
    load();
  };

  const exportPdf = () => window.print();

  if (loading) return (
    <Modal onClose={onClose} containerClassName="bg-white rounded-2xl p-8">
        <LoadingState />
    </Modal>
  );
  if (!emp) return null;

  const Section = ({ title }: { title: string }) => (
    <div className="flex items-center gap-2 mb-3">
      <p className="text-xs font-bold uppercase tracking-wide text-[#14856E]">{title}</p>
      <div className="flex-1 h-px bg-green-100" />
    </div>
  );
  const Field = ({ label, value }: { label: string; value?: string | null }) => (
    <div>
      <p className="text-[10px] text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-sm font-medium text-gray-800 mt-0.5">{value || '—'}</p>
    </div>
  );

  return (
    <>
      {/* Print styles */}
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #emp-print-root { visibility: visible; display: block !important; position: fixed; top: 0; left: 0; width: 100%; background: white; padding: 32px; }
          #emp-print-root * { visibility: visible; }
        }
        @media screen {
          #emp-print-root { display: none; }
        }
      `}</style>

      {/* Printable version (hidden on screen) */}
      <div id="emp-print-root">
        {emp && (
          <div style={{ fontFamily: 'Arial, sans-serif', fontSize: '12px', color: '#111' }}>
            <div style={{ textAlign: 'center', borderBottom: '2px solid #14856E', paddingBottom: '12px', marginBottom: '16px' }}>
              <h1 style={{ color: '#14856E', fontSize: '18px', fontWeight: 'bold', margin: 0 }}>Sombhabona Foundation</h1>
              <p style={{ fontSize: '11px', color: '#666', margin: '4px 0 0' }}>Employee Profile</p>
            </div>
            <div style={{ display: 'flex', gap: '20px', marginBottom: '16px' }}>
              {emp.photo && (
                <img src={emp.photo} alt={emp.full_name}
                  style={{ width: '90px', height: '110px', objectFit: 'cover', border: '1px solid #ccc' }} />
              )}
              <div style={{ flex: 1 }}>
                <h2 style={{ margin: '0 0 4px', fontSize: '16px' }}>{emp.full_name}</h2>
                <p style={{ margin: '0 0 2px', color: '#555' }}>{emp.employee_code} · {emp.designation_title || '—'}</p>
                <p style={{ margin: '0 0 2px', color: '#555' }}>{emp.department_name || '—'}</p>
                <p style={{ margin: '0', color: emp.employment_status === 'Active' ? '#14856E' : '#888', fontWeight: 'bold' }}>{emp.employment_status} · {emp.employee_type}</p>
              </div>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <tbody>
                {[
                  ['Mobile', emp.mobile], ['Email', emp.email], ['Work Email', emp.work_email],
                  ['Gender', emp.gender], ['Date of Birth', fmtDate(emp.date_of_birth)], ['Blood Group', emp.blood_group],
                  ['National ID', emp.national_id], ['Passport No.', emp.passport_number],
                  ['Joining Date', fmtDate(emp.joining_date)], ['Confirmation Date', fmtDate(emp.confirmation_date)],
                  ['Office Location', emp.office_location], ['Reporting Manager', emp.manager_name],
                  ['Present Address', emp.present_address], ['Permanent Address', emp.permanent_address],
                  ['Emergency Contact', emp.emergency_contact_name], ['Emergency Number', emp.emergency_contact_number],
                  ['Emergency Relation', emp.emergency_contact_relation],
                  ['Basic Salary', fmt(emp.basic_salary)], ['Salary Grade', emp.salary_grade],
                  ['Payment Method', emp.payment_method],
                  ...(emp.payment_method === 'Bank' ? [
                    ['Bank Name', emp.bank_name], ['Bank Branch', emp.bank_branch],
                    ['Account Number', emp.account_number], ['Routing Number', emp.routing_number],
                  ] : [['Mobile Wallet', emp.mobile_wallet_number]]),
                  ['Tax ID', emp.tax_id],
                ].filter(([, v]) => v).map(([k, v], i) => (
                  <tr key={i} style={{ background: i % 2 === 0 ? '#f9f9f9' : 'white' }}>
                    <td style={{ padding: '5px 8px', color: '#555', width: '40%', fontWeight: 'bold' }}>{k}</td>
                    <td style={{ padding: '5px 8px' }}>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: '20px', fontSize: '10px', color: '#aaa', textAlign: 'center' }}>
              Generated by Sombhabona HR System · {new Date().toLocaleDateString('en-GB')}
            </p>
          </div>
        )}
      </div>

      {/* Modal */}
      <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-3xl my-4">
          {/* Header */}
          <div className="flex items-start justify-between p-5 border-b border-gray-200">
            <div className="flex items-center gap-4">
              {emp.photo ? (
                <img src={emp.photo} alt={emp.full_name}
                  className="w-16 h-20 rounded-lg object-cover border border-gray-200 flex-shrink-0" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#14856E] text-white flex items-center justify-center text-2xl font-bold flex-shrink-0">
                  {emp.full_name[0].toUpperCase()}
                </div>
              )}
              <div>
                <h2 id={titleId} className="text-lg font-bold text-gray-900">{emp.full_name}</h2>
                <p className="text-sm text-gray-500">{emp.employee_code} · {emp.designation_title || '—'} · {emp.department_name || '—'}</p>
                <div className="flex gap-2 mt-1.5">
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[emp.employment_status]}`}>{emp.employment_status}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TYPE_COLORS[emp.employee_type]}`}>{emp.employee_type}</span>
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={exportPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-lg text-xs text-gray-600 hover:bg-gray-50">
                <Printer size={13} />Export PDF
              </button>
              <button onClick={onEdit} className="p-2 text-gray-400 hover:text-[#14856E]"><Edit2 size={16} /></button>
              <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>
          </div>

          <div className="p-5 space-y-6 max-h-[72vh] overflow-y-auto">

            {/* Personal Info */}
            <div>
              <Section title="Personal Information" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Field label="Gender" value={emp.gender} />
                <Field label="Date of Birth" value={fmtDate(emp.date_of_birth)} />
                <Field label="Blood Group" value={emp.blood_group} />
                <Field label="National ID" value={emp.national_id} />
                <Field label="Passport No." value={emp.passport_number} />
                <Field label="Tax ID" value={emp.tax_id} />
              </div>
            </div>

            {/* Contact */}
            <div>
              <Section title="Contact" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Field label="Mobile" value={emp.mobile} />
                <Field label="Email" value={emp.email} />
                <Field label="Work Email" value={emp.work_email} />
                <div className="sm:col-span-3"><Field label="Present Address" value={emp.present_address} /></div>
                <div className="sm:col-span-3"><Field label="Permanent Address" value={emp.permanent_address} /></div>
              </div>
            </div>

            {/* Emergency */}
            {(emp.emergency_contact_name || emp.emergency_contact_number) && (
              <div>
                <Section title="Emergency Contact" />
                <div className="grid grid-cols-3 gap-4">
                  <Field label="Name" value={emp.emergency_contact_name} />
                  <Field label="Number" value={emp.emergency_contact_number} />
                  <Field label="Relation" value={emp.emergency_contact_relation} />
                </div>
              </div>
            )}

            {/* Employment */}
            <div>
              <Section title="Employment" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Field label="Joining Date" value={fmtDate(emp.joining_date)} />
                <Field label="Confirmation Date" value={fmtDate(emp.confirmation_date)} />
                <Field label="Reporting Manager" value={emp.manager_name} />
                <Field label="Office Location" value={emp.office_location} />
                <Field label="Employee Category" value={emp.employee_category} />
                <Field label="Project" value={emp.project} />
              </div>
            </div>

            {/* Salary */}
            <div>
              <Section title="Salary & Payment" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Field label="Basic Salary" value={fmt(emp.basic_salary)} />
                <Field label="Salary Grade" value={emp.salary_grade} />
                <Field label="Payment Method" value={emp.payment_method} />
                {emp.payment_method === 'Bank' && <>
                  <Field label="Bank Name" value={emp.bank_name} />
                  <Field label="Branch" value={emp.bank_branch} />
                  <Field label="Account Number" value={emp.account_number} />
                  <Field label="Routing Number" value={emp.routing_number} />
                </>}
                {(emp.payment_method === 'bKash' || emp.payment_method === 'Nagad') && (
                  <Field label="Mobile Wallet" value={emp.mobile_wallet_number} />
                )}
              </div>
            </div>

            {/* Documents */}
            <div>
              <Section title="Documents" />
              <div className="flex items-center gap-2 mb-3">
                <select value={docType} onChange={e => setDocType(e.target.value)}
                  className="px-2 py-1.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-[#14856E]">
                  {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
                <button onClick={() => fileRef.current?.click()} disabled={uploading}
                  className="flex items-center gap-1 px-3 py-1.5 bg-[#14856E] text-white rounded-lg text-xs font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
                  <Plus size={12} />{uploading ? 'Uploading…' : 'Upload Document'}
                </button>
                <input ref={fileRef} type="file" className="hidden" onChange={handleUpload} />
              </div>
              {(emp.documents?.length ?? 0) === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4 border border-dashed border-gray-200 rounded-lg">No documents uploaded</p>
              ) : (
                <div className="space-y-2">
                  {emp.documents!.map(doc => (
                    <div key={doc.id} className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-lg">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-700 truncate">{doc.file_name}</p>
                        <p className="text-[10px] text-gray-400">{doc.document_type} · {doc.uploaded_by_name} · {fmtDate(doc.created_at)}</p>
                      </div>
                      <button onClick={() => deleteDoc(doc.id)} className="p-1.5 text-gray-400 hover:text-red-500 flex-shrink-0">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3 p-5 border-t border-gray-200">
            <button onClick={onClose} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50">Close</button>
            <button onClick={onEdit} className="flex items-center gap-1.5 px-4 py-2 border border-[#14856E] text-[#14856E] rounded-lg text-sm font-medium hover:bg-green-50">
              <Edit2 size={14} />Edit Employee
            </button>
            <div className="ml-auto flex gap-2">
              <button onClick={() => setShowEmailModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50">
                <Mail size={14} />Email
              </button>
              <button onClick={exportPdf}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
                <Printer size={14} />Export PDF
              </button>
            </div>
          </div>
      </Modal>

      {showEmailModal && emp && (
        <ShareEmailModal
          defaultSubject={`Employee Profile – ${emp.full_name}`}
          defaultTo={emp.work_email || emp.email || ''}
          getHtml={(logo) => {
            const row = (label: string, value?: string | null) =>
              value ? `<tr><td style="padding:10px 14px;border-bottom:1px solid #f3f4f6;font-size:13px;color:#6b7280;width:42%;font-weight:500">${label}</td><td style="padding:10px 14px;border-bottom:1px solid #f3f4f6;font-size:13px;color:#111827;font-weight:600">${value}</td></tr>` : '';
            const body = `
              <!-- NOTE_PLACEHOLDER -->
              <div style="text-align:center;margin-bottom:24px">
                <h2 style="margin:0 0 4px;font-size:24px;font-weight:800;color:#111827">${emp.full_name}</h2>
                <p style="margin:0;font-size:14px;color:#6b7280">${[emp.employee_code, emp.designation_title, emp.department_name].filter(Boolean).join(' · ')}</p>
              </div>
              <p style="margin:0 0 8px;font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:0.8px">Employment Details</p>
              <table style="width:100%;border-collapse:collapse;background:#f9fafb;border-radius:10px;overflow:hidden;margin-bottom:20px;border:1px solid #e5e7eb">
                <tbody>
                  ${row('Type', emp.employee_type)}
                  ${row('Status', emp.employment_status)}
                  ${row('Join Date', emp.join_date ? new Date(emp.join_date).toLocaleDateString() : undefined)}
                  ${row('Mobile', emp.mobile)}
                  ${row('Email', emp.email)}
                  ${row('Work Email', emp.work_email)}
                  ${row('Office', emp.office_location)}
                </tbody>
              </table>`;
            return buildEmailHtml(`Employee Profile – ${emp.full_name}`, 'Employee Profile', body, logo);
          }}
          onClose={() => setShowEmailModal(false)}
        />
      )}
    </>
  );
}

// ── Employees Tab ─────────────────────────────────────────────────────────────

function EmployeesTab() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [total, setTotal] = useState(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [viewId, setViewId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const deleteTitleId = useId();

  const load = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '100' });
    if (statusFilter) qs.set('status', statusFilter);
    if (deptFilter) qs.set('department_id', deptFilter);
    if (typeFilter) qs.set('employee_type', typeFilter);
    if (search) qs.set('search', search);
    Promise.all([
      hrFetch<{ data: Employee[]; total: number }>(`/employees/?${qs}`),
      hrFetch<{ data: Department[] }>('/departments/'),
      hrFetch<{ data: Designation[] }>('/departments/designations'),
    ]).then(([er, dr, desr]) => {
      setEmployees(er.data); setTotal(er.total);
      setDepartments(dr.data); setDesignations(desr.data);
    }).catch(console.error).finally(() => setLoading(false));
  }, [statusFilter, deptFilter, typeFilter, search]);

  useEffect(() => { load(); }, [load]);

  const fetchAndEdit = async (id: number) => {
    try {
      const full = await hrFetch<Employee>(`/employees/${id}`);
      setEditing(full); setShowForm(true);
    } catch (e: any) { alert(e.message); }
  };

  const deleteEmployee = async () => {
    if (!deleting) return;
    try {
      await hrFetch(`/employees/${deleting.id}`, { method: 'DELETE' });
      setDeleting(null); load();
    } catch (e: any) { alert(e.message); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, code, mobile…"
            className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
          <option value="">All Status</option>
          {EMP_STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
        <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
          <option value="">All Departments</option>
          {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
          <option value="">All Types</option>
          {EMP_TYPES.map(t => <option key={t}>{t}</option>)}
        </select>
        <button onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
          <Plus size={16} />Add Employee
        </button>
      </div>

      {loading ? <LoadingState label="Loading employees…" /> : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Employee</th>
                  <th className="px-4 py-3 text-left">Department</th>
                  <th className="px-4 py-3 text-left">Designation</th>
                  <th className="px-4 py-3 text-center">Type</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Basic Salary</th>
                  <th className="px-4 py-3 text-left">Joining Date</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {employees.map(e => (
                  <tr key={e.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {e.photo ? (
                          <img src={e.photo} alt={e.full_name} className="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-gray-200" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#14856E] text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                            {e.full_name[0].toUpperCase()}
                          </div>
                        )}
                        <div>
                          <p className="font-medium text-gray-900">{e.full_name}</p>
                          <p className="text-xs text-gray-400 font-mono">{e.employee_code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{e.department_name || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{e.designation_title || '—'}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TYPE_COLORS[e.employee_type]}`}>{e.employee_type}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[e.employment_status]}`}>{e.employment_status}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-800">{fmt(e.basic_salary)}</td>
                    <td className="px-4 py-3 text-gray-600 text-sm">{fmtDate(e.joining_date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1">
                        <button onClick={() => setViewId(e.id)} className="p-1.5 text-gray-400 hover:text-[#14856E]"><Eye size={14} /></button>
                        <button onClick={() => fetchAndEdit(e.id)} className="p-1.5 text-gray-400 hover:text-gray-700"><Edit2 size={14} /></button>
                        <button onClick={() => setDeleting(e)} className="p-1.5 text-gray-400 hover:text-red-500"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
                {employees.length === 0 && (
                  <tr><td colSpan={8}>
                    <EmptyState
                      icon={Users}
                      title="No employees found"
                      description="Add your first employee to start building the HR roster."
                      action={{ label: 'Add Employee', icon: Plus, onClick: () => { setEditing(null); setShowForm(true); } }}
                    />
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          {employees.length > 0 && (
            <div className="px-4 py-3 border-t border-gray-100 text-xs text-gray-400">
              Showing {employees.length} of {total} employees
            </div>
          )}
        </div>
      )}

      {showForm && (
        <EmployeeFormModal
          editing={editing}
          departments={departments}
          designations={designations}
          employees={employees}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={load}
        />
      )}
      {viewId !== null && (
        <EmployeeDetailModal
          empId={viewId}
          onClose={() => setViewId(null)}
          onEdit={() => {
            if (viewId) fetchAndEdit(viewId);
            setViewId(null);
          }}
        />
      )}
      {deleting && (
        <Modal onClose={() => setDeleting(null)} titleId={deleteTitleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={20} className="text-red-600" />
              </div>
              <div>
                <h3 id={deleteTitleId} className="font-bold text-gray-900">Remove Employee</h3>
                <p className="text-sm text-gray-500">This will deactivate <strong>{deleting.full_name}</strong>.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setDeleting(null)} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm">Cancel</button>
              <button onClick={deleteEmployee} className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700">Remove</button>
            </div>
        </Modal>
      )}
    </div>
  );
}

// ── Salary Slip Modal ─────────────────────────────────────────────────────────

function SalarySlipModal({ payrollId, onClose }: { payrollId: number; onClose: () => void }) {
  const [slip, setSlip] = useState<Payroll | null>(null);
  const [loading, setLoading] = useState(true);
  const slipRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    hrFetch<Payroll>(`/payroll/${payrollId}/slip`).then(setSlip).catch(console.error).finally(() => setLoading(false));
  }, [payrollId]);

  const print = () => window.print();

  if (loading) return (
    <Modal onClose={onClose} containerClassName="bg-white rounded-2xl p-8">
        <LoadingState label="Loading slip…" />
    </Modal>
  );
  if (!slip) return null;

  return (
    <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-2xl my-4">
        <div className="flex items-center justify-between p-4 border-b border-gray-200">
          <h3 id={titleId} className="font-bold text-gray-900">Salary Slip</h3>
          <div className="flex gap-2">
            <button onClick={print} className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14856E] text-white rounded-lg text-sm hover:bg-[#0f6b5a]">
              <Printer size={14} />Print
            </button>
            <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600"><X size={20} /></button>
          </div>
        </div>

        <div ref={slipRef} className="p-6 print:p-8" id="salary-slip">
          {/* Header */}
          <div className="text-center mb-6 pb-4 border-b-2 border-gray-200">
            <h1 className="text-xl font-bold text-[#14856E]">Sombhabona Foundation</h1>
            <p className="text-xs text-gray-500 mt-1">Mirpur, Dhaka · 01737243447</p>
            <h2 className="text-base font-bold text-gray-800 mt-3">SALARY SLIP</h2>
            <p className="text-sm text-gray-600">{fmtMonth(slip.payroll_month)}</p>
          </div>

          {/* Employee Info */}
          <div className="grid grid-cols-2 gap-4 mb-6 text-sm">
            <div className="space-y-1.5">
              <div className="flex"><span className="w-32 text-gray-500">Employee Name</span><span className="font-medium">: {(slip as any).employee_name}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Employee Code</span><span className="font-medium">: {(slip as any).employee_code}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Department</span><span className="font-medium">: {(slip as any).department_name || '—'}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Designation</span><span className="font-medium">: {(slip as any).designation_title || '—'}</span></div>
            </div>
            <div className="space-y-1.5">
              <div className="flex"><span className="w-32 text-gray-500">Joining Date</span><span className="font-medium">: {fmtDate((slip as any).joining_date)}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Pay Month</span><span className="font-medium">: {fmtMonth(slip.payroll_month)}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Payment Date</span><span className="font-medium">: {fmtDate(slip.payment_date)}</span></div>
              <div className="flex"><span className="w-32 text-gray-500">Payment Mode</span><span className="font-medium">: {slip.payment_method || (slip as any).emp_payment_method || '—'}</span></div>
            </div>
          </div>

          {/* Earnings & Deductions table */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <div className="bg-green-50 px-3 py-2 rounded-t-lg font-semibold text-sm text-green-800">Earnings</div>
              <table className="w-full text-sm border border-green-100 rounded-b-lg overflow-hidden">
                <tbody>
                  {(slip.earnings ?? []).map((item, i) => (
                    <tr key={i} className="border-t border-green-50">
                      <td className="px-3 py-2 text-gray-700">{item.component_name}</td>
                      <td className="px-3 py-2 text-right font-medium">{fmt(item.amount)}</td>
                    </tr>
                  ))}
                  {(slip.earnings ?? []).length === 0 && (
                    <tr><td colSpan={2} className="px-3 py-2 text-gray-400 text-center">—</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div>
              <div className="bg-red-50 px-3 py-2 rounded-t-lg font-semibold text-sm text-red-800">Deductions</div>
              <table className="w-full text-sm border border-red-100 rounded-b-lg overflow-hidden">
                <tbody>
                  {(slip.deductions ?? []).map((item, i) => (
                    <tr key={i} className="border-t border-red-50">
                      <td className="px-3 py-2 text-gray-700">{item.component_name}</td>
                      <td className="px-3 py-2 text-right font-medium">{fmt(item.amount)}</td>
                    </tr>
                  ))}
                  {(slip.deductions ?? []).length === 0 && (
                    <tr><td colSpan={2} className="px-3 py-2 text-gray-400 text-center">—</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Net Salary */}
          <div className="bg-[#14856E] text-white rounded-xl px-5 py-3 flex justify-between items-center">
            <span className="font-bold">Net Salary</span>
            <span className="text-xl font-bold">{fmt(slip.net_salary)}</span>
          </div>

          {slip.notes && (
            <p className="mt-3 text-xs text-gray-500 italic">Note: {slip.notes}</p>
          )}

          {/* Signature */}
          <div className="mt-8 grid grid-cols-2 gap-8 text-center text-xs text-gray-500">
            <div className="border-t border-gray-300 pt-2">Employee Signature</div>
            <div className="border-t border-gray-300 pt-2">Authorized Signature</div>
          </div>
        </div>
    </Modal>
  );
}

// Compact payslip block used only by the bulk 2-up PDF (BulkPayslipModal).
// The existing single-slip "View Slip" modal (SalarySlipModal above) stays
// as-is and does not use this component.
//
// Uses plain inline hex-color styles throughout (not Tailwind classes) —
// this block is an html2canvas capture target, and Tailwind v4's default
// palette emits oklch() colors that html2canvas 1.4.1 cannot parse (same
// convention as Letterhead above and Accounting.tsx's money-receipt print root).
function PayslipItemRow({ item }: { item: PayrollItem }) {
  return (
    <tr style={{ borderTop: '1px solid #f3f4f6' }}>
      <td style={{ padding: '4px 8px', color: '#374151' }}>{item.component_name}</td>
      <td style={{ padding: '4px 8px', textAlign: 'right', fontWeight: 500 }}>{fmt(item.amount)}</td>
    </tr>
  );
}

function PayslipBlock({ slip }: { slip: any }) {
  const infoRow = (label: string, value: string) => (
    <div style={{ display: 'flex', fontSize: '11px' }}>
      <span style={{ width: '96px', color: '#6b7280' }}>{label}</span>
      <span style={{ fontWeight: 500 }}>: {value}</span>
    </div>
  );

  return (
    <div style={{ padding: '12px', fontSize: '11px', fontFamily: 'Arial, sans-serif', color: '#111' }}>
      <Letterhead compact />
      <div style={{ textAlign: 'center', marginBottom: '8px' }}>
        <h2 style={{ fontSize: '13px', fontWeight: 'bold', color: '#1f2937', margin: 0 }}>SALARY SLIP</h2>
        <p style={{ color: '#4b5563', margin: 0 }}>{fmtMonth(slip.payroll_month)}</p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
        <div style={{ display: 'grid', gap: '2px' }}>
          {infoRow('Name', slip.employee_name)}
          {infoRow('Code', slip.employee_code)}
          {infoRow('Department', slip.department_name || '—')}
        </div>
        <div style={{ display: 'grid', gap: '2px' }}>
          {infoRow('Designation', slip.designation_title || '—')}
          {infoRow('Pay Month', fmtMonth(slip.payroll_month))}
          {infoRow('Payment Mode', slip.payment_method || slip.emp_payment_method || '—')}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
        <div>
          <div style={{ background: '#f0fdf4', padding: '4px 8px', fontWeight: 600, color: '#166534', borderRadius: '4px 4px 0 0' }}>Earnings</div>
          <table style={{ width: '100%', border: '1px solid #dcfce7', borderTop: 'none', borderRadius: '0 0 4px 4px' }}>
            <tbody>
              {(slip.earnings ?? []).map((item: PayrollItem, i: number) => <PayslipItemRow key={i} item={item} />)}
              {(slip.earnings ?? []).length === 0 && (
                <tr><td colSpan={2} style={{ padding: '4px 8px', color: '#9ca3af', textAlign: 'center' }}>—</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div>
          <div style={{ background: '#fef2f2', padding: '4px 8px', fontWeight: 600, color: '#991b1b', borderRadius: '4px 4px 0 0' }}>Deductions</div>
          <table style={{ width: '100%', border: '1px solid #fee2e2', borderTop: 'none', borderRadius: '0 0 4px 4px' }}>
            <tbody>
              {(slip.deductions ?? []).map((item: PayrollItem, i: number) => <PayslipItemRow key={i} item={item} />)}
              {(slip.deductions ?? []).length === 0 && (
                <tr><td colSpan={2} style={{ padding: '4px 8px', color: '#9ca3af', textAlign: 'center' }}>—</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ background: '#14856E', color: '#fff', borderRadius: '4px', padding: '6px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 'bold' }}>Net Salary</span>
        <span style={{ fontWeight: 'bold' }}>{fmt(slip.net_salary)}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', textAlign: 'center', color: '#6b7280', marginTop: '12px' }}>
        <div style={{ borderTop: '1px solid #d1d5db', paddingTop: '4px' }}>Employee Signature</div>
        <div style={{ borderTop: '1px solid #d1d5db', paddingTop: '4px' }}>Authorized Signature</div>
      </div>
    </div>
  );
}

// Bulk "Print All Payslips" — fetches every payslip for a month in one call,
// renders them two-per-page with the letterhead, and generates one PDF.
function BulkPayslipModal({ payrollMonth, paymentStatus, onClose }: { payrollMonth: string; paymentStatus: string; onClose: () => void }) {
  const [slips, setSlips] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const titleId = useId();

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ payroll_month: payrollMonth });
    if (paymentStatus) qs.set('payment_status', paymentStatus);
    hrFetch<{ data: any[] }>(`/payroll/reports/payslips?${qs}`)
      .then(r => setSlips(r.data))
      .catch((e: any) => alert(e.message))
      .finally(() => setLoading(false));
  }, [payrollMonth, paymentStatus]);

  const pages = chunk(slips, 2);

  const downloadAll = async () => {
    const els = pageRefs.current.filter((el): el is HTMLDivElement => !!el);
    if (!els.length) return;
    setGenerating(true);
    try {
      const base64 = await generatePagedPdfBase64(els);
      if (!base64) { alert('Failed to generate PDF.'); return; }

      await hrFetch('/payroll/reports/payslip-batch-pdf', {
        method: 'POST',
        body: JSON.stringify({
          payroll_month: payrollMonth,
          payment_status_filter: paymentStatus || null,
          employee_count: slips.length,
          pdf_base64: base64,
        }),
      });

      downloadBase64Pdf(base64, `payslips-${payrollMonth}.pdf`);
      onClose();
    } catch (e: any) { alert(e.message); }
    finally { setGenerating(false); }
  };

  return (
    <>
      <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-3xl my-4">
        <div className="flex items-center justify-between p-4 border-b border-gray-200">
          <h3 id={titleId} className="font-bold text-gray-900">
            Payslips — {fmtMonth(payrollMonth)} ({slips.length} employee{slips.length === 1 ? '' : 's'})
          </h3>
          <div className="flex gap-2">
            <button onClick={downloadAll} disabled={loading || generating || slips.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14856E] text-white rounded-lg text-sm hover:bg-[#0f6b5a] disabled:opacity-50">
              <Download size={14} />{generating ? 'Generating…' : 'Download PDF'}
            </button>
            <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600"><X size={20} /></button>
          </div>
        </div>

        <div className="max-h-[70vh] overflow-y-auto bg-gray-100 p-4 space-y-4">
          {loading ? <LoadingState label="Loading payslips…" /> : slips.length === 0 ? (
            <EmptyState icon={FileText} title="No payroll records" description="No payroll found for this month/status to print." />
          ) : (
            pages.map((pagePair, pageIdx) => (
              <div key={pageIdx} className="mx-auto shadow-sm" style={{ width: '210mm', minHeight: '148mm', background: '#ffffff' }}>
                <PayslipBlock slip={pagePair[0]} />
                {pagePair[1] && (
                  <>
                    <div style={{ borderTop: '1px dashed #d1d5db', margin: '0 12px' }} />
                    <PayslipBlock slip={pagePair[1]} />
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Hidden off-screen clone used only as the html2canvas capture target.
          Rendered as a sibling OUTSIDE <Modal> on purpose — Modal's backdrop
          uses `bg-black/50`, and Tailwind v4 implements color opacity
          modifiers via color-mix(), which html2canvas 1.4.1 also can't parse
          (same class of bug as the oklch palette colors; see Letterhead's
          comment above). Capturing from inside the modal's ancestor chain
          hits that backdrop and crashes, so the real capture pages live
          completely outside it instead. The visible preview above is
          unaffected — it's Tailwind-styled for on-screen polish only. */}
      {pages.length > 0 && (
        <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
          {pages.map((pagePair, pageIdx) => (
            <div key={pageIdx} ref={el => { pageRefs.current[pageIdx] = el; }}
              style={{ width: '210mm', minHeight: '148mm', background: '#ffffff' }}>
              <PayslipBlock slip={pagePair[0]} />
              {pagePair[1] && (
                <>
                  <div style={{ borderTop: '1px dashed #d1d5db', margin: '0 12px' }} />
                  <PayslipBlock slip={pagePair[1]} />
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ── Payroll Tab ───────────────────────────────────────────────────────────────

function PayrollTab() {
  const [payrolls, setPayrolls] = useState<Payroll[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [components, setComponents] = useState<SalaryComponent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [monthFilter, setMonthFilter] = useState(currentMonth());
  const [statusFilter, setStatusFilter] = useState('');
  const [slipId, setSlipId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showBulkPrint, setShowBulkPrint] = useState(false);
  const [showBatchHistory, setShowBatchHistory] = useState(false);
  const [batchHistory, setBatchHistory] = useState<any[]>([]);
  const [batchHistoryLoading, setBatchHistoryLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '500' });
    if (monthFilter) qs.set('payroll_month', monthFilter);
    if (statusFilter) qs.set('payment_status', statusFilter);
    Promise.all([
      hrFetch<{ data: Payroll[]; total: number }>(`/payroll/?${qs}`),
      hrFetch<{ data: Employee[] }>('/employees/?limit=200'),
      hrFetch<{ data: SalaryComponent[] }>('/employees/meta/salary-components'),
    ]).then(([pr, er, cr]) => {
      setPayrolls(pr.data); setTotal(pr.total);
      setEmployees(er.data); setComponents(cr.data);
    }).catch(console.error).finally(() => setLoading(false));
  }, [monthFilter, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const approve = async (id: number) => {
    try { await hrFetch(`/payroll/${id}/approve`, { method: 'POST' }); load(); }
    catch (e: any) { alert(e.message); }
  };

  const markPaid = async (p: Payroll) => {
    const totalPayable = (p.net_salary || 0) + (p.brought_forward_due || 0);
    const input = prompt(
      `Paid Amount (Total Payable: ${fmt(totalPayable)}${p.brought_forward_due ? `, includes ${fmt(p.brought_forward_due)} brought forward` : ''}):`,
      String(totalPayable)
    );
    if (input === null) return;
    const paidAmount = Number(input);
    if (Number.isNaN(paidAmount) || paidAmount < 0) return alert('Enter a valid paid amount');
    try {
      await hrFetch(`/payroll/${p.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ payment_date: new Date().toISOString().slice(0, 10), paid_amount: paidAmount }),
      });
      load();
    } catch (e: any) { alert(e.message); }
  };

  const deletePayroll = async (id: number) => {
    if (!confirm('Delete this payroll?')) return;
    try { await hrFetch(`/payroll/${id}`, { method: 'DELETE' }); load(); }
    catch (e: any) { alert(e.message); }
  };

  const totalNet = payrolls.reduce((s, p) => s + p.net_salary, 0);

  const loadBatchHistory = async () => {
    setBatchHistoryLoading(true);
    try {
      const qs = monthFilter ? `?payroll_month=${monthFilter}` : '';
      const r = await hrFetch<{ data: any[] }>(`/payroll/reports/payslip-batch-pdf${qs}`);
      setBatchHistory(r.data);
    } catch (e: any) { alert(e.message); }
    finally { setBatchHistoryLoading(false); }
  };

  const toggleBatchHistory = () => {
    const next = !showBatchHistory;
    setShowBatchHistory(next);
    if (next) loadBatchHistory();
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
        <input type="month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
          <option value="">All Status</option>
          {(['Draft','Approved','Paid'] as PayStatus[]).map(s => <option key={s}>{s}</option>)}
        </select>
        <div className="flex gap-2 ml-auto flex-wrap">
          <button onClick={toggleBatchHistory}
            className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50">
            <History size={14} />{showBatchHistory ? 'Hide' : 'Payslip History'}
          </button>
          <button onClick={() => setShowBulkPrint(true)} disabled={payrolls.length === 0}
            className="flex items-center gap-2 px-4 py-2 border border-[#14856E] text-[#14856E] rounded-lg text-sm font-medium hover:bg-green-50 disabled:opacity-50">
            <Printer size={14} />Print All Payslips (PDF)
          </button>
          <button onClick={() => setShowBulkModal(true)}
            className="flex items-center gap-2 px-4 py-2 border border-[#14856E] text-[#14856E] rounded-lg text-sm font-medium hover:bg-green-50">
            <RefreshCw size={14} />Bulk Generate
          </button>
          <button onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
            <Plus size={16} />Add Payroll
          </button>
        </div>
      </div>

      {/* Recent Payslip PDF Batches */}
      {showBatchHistory && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 text-sm font-semibold text-gray-700">Recent Payslip PDF Batches</div>
          {batchHistoryLoading ? <LoadingState label="Loading…" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Month</th>
                    <th className="px-4 py-2.5 text-left">Status Filter</th>
                    <th className="px-4 py-2.5 text-right">Employees</th>
                    <th className="px-4 py-2.5 text-left">Generated By</th>
                    <th className="px-4 py-2.5 text-left">Date</th>
                    <th className="px-4 py-2.5 text-center">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {batchHistory.map((h: any) => (
                    <tr key={h.id}>
                      <td className="px-4 py-2.5 text-gray-700">{fmtMonth(h.payroll_month)}</td>
                      <td className="px-4 py-2.5 text-gray-600">{h.payment_status_filter || 'All'}</td>
                      <td className="px-4 py-2.5 text-right">{h.employee_count}</td>
                      <td className="px-4 py-2.5 text-gray-600">{h.generated_by_name || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">{fmtDate(h.created_at)}</td>
                      <td className="px-4 py-2.5 text-center">
                        <button
                          onClick={() => downloadHrPdf(`/payroll/reports/payslip-batch-pdf/${h.id}/pdf`, `payslips-${h.payroll_month}.pdf`).catch((e: any) => alert(e.message))}
                          className="inline-flex items-center gap-1 text-[#14856E] hover:underline text-xs font-medium">
                          <Download size={12} />PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                  {batchHistory.length === 0 && (
                    <tr><td colSpan={6} className="text-center py-8 text-gray-400">No saved payslip batches yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Summary cards */}
      {payrolls.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Total Records', value: total },
            { label: 'Draft', value: payrolls.filter(p => p.payment_status === 'Draft').length },
            { label: 'Approved', value: payrolls.filter(p => p.payment_status === 'Approved').length },
            { label: 'Total Net Salary', value: fmt(totalNet) },
          ].map(c => (
            <div key={c.label} className="bg-white rounded-xl border border-gray-200 p-3 text-center">
              <p className="text-lg font-bold text-gray-900">{c.value}</p>
              <p className="text-xs text-gray-500">{c.label}</p>
            </div>
          ))}
        </div>
      )}

      {loading ? <LoadingState label="Loading payrolls…" /> : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Employee</th>
                  <th className="px-4 py-3 text-left">Department</th>
                  <th className="px-4 py-3 text-left">Month</th>
                  <th className="px-4 py-3 text-right">Basic</th>
                  <th className="px-4 py-3 text-right">Allowance</th>
                  <th className="px-4 py-3 text-right">Deduction</th>
                  <th className="px-4 py-3 text-right">Net</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {payrolls.map(p => {
                  const totalPayable = (p.net_salary || 0) + (p.brought_forward_due || 0);
                  const dueAmount = p.due_amount ?? Math.max(totalPayable - (p.paid_amount || 0), 0);
                  return (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{p.employee_name}</p>
                      <p className="text-xs text-gray-400 font-mono">{p.employee_code}</p>
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">{p.department_name || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{fmtMonth(p.payroll_month)}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{fmt(p.basic_salary)}</td>
                    <td className="px-4 py-3 text-right text-green-700">{fmt(p.total_allowance)}</td>
                    <td className="px-4 py-3 text-right text-red-600">{fmt(p.total_deduction)}</td>
                    <td className="px-4 py-3 text-right font-bold text-gray-900">
                      {fmt(p.net_salary)}
                      {!!p.brought_forward_due && <div className="text-[10px] font-normal text-amber-600">+{fmt(p.brought_forward_due)} b/f</div>}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700">{p.payment_status === 'Paid' || p.paid_amount ? fmt(p.paid_amount || 0) : '—'}</td>
                    <td className={`px-4 py-3 text-right font-medium ${dueAmount > 0 ? 'text-red-600' : 'text-gray-400'}`}>{fmt(dueAmount)}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${PAY_STATUS_COLORS[p.payment_status]}`}>{p.payment_status}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1">
                        <button onClick={() => setSlipId(p.id)} title="View Slip" className="p-1.5 text-gray-400 hover:text-[#14856E]"><FileText size={14} /></button>
                        {p.payment_status === 'Draft' && (
                          <button onClick={() => approve(p.id)} title="Approve" className="p-1.5 text-gray-400 hover:text-amber-600"><CheckCircle2 size={14} /></button>
                        )}
                        {p.payment_status === 'Approved' && (
                          <button onClick={() => markPaid(p)} title="Mark Paid" className="p-1.5 text-gray-400 hover:text-green-600"><Banknote size={14} /></button>
                        )}
                        {p.payment_status === 'Draft' && (
                          <button onClick={() => deletePayroll(p.id)} title="Delete" className="p-1.5 text-gray-400 hover:text-red-500"><Trash2 size={14} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {payrolls.length === 0 && (
                  <tr><td colSpan={11} className="text-center py-10 text-gray-400">No payroll records for this period</td></tr>
                )}
              </tbody>
              {payrolls.length > 0 && (
                <tfoot className="bg-gray-50 text-sm font-semibold">
                  <tr>
                    <td colSpan={3} className="px-4 py-3 text-gray-700">Totals ({payrolls.length})</td>
                    <td className="px-4 py-3 text-right">{fmt(payrolls.reduce((s, p) => s + p.basic_salary, 0))}</td>
                    <td className="px-4 py-3 text-right text-green-700">{fmt(payrolls.reduce((s, p) => s + p.total_allowance, 0))}</td>
                    <td className="px-4 py-3 text-right text-red-600">{fmt(payrolls.reduce((s, p) => s + p.total_deduction, 0))}</td>
                    <td className="px-4 py-3 text-right text-gray-900">{fmt(totalNet)}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{fmt(payrolls.reduce((s, p) => s + (p.paid_amount || 0), 0))}</td>
                    <td className="px-4 py-3 text-right text-red-600">{fmt(payrolls.reduce((s, p) => s + (p.due_amount ?? Math.max((p.net_salary || 0) + (p.brought_forward_due || 0) - (p.paid_amount || 0), 0)), 0))}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {slipId !== null && <SalarySlipModal payrollId={slipId} onClose={() => setSlipId(null)} />}

      {showBulkPrint && (
        <BulkPayslipModal
          payrollMonth={monthFilter}
          paymentStatus={statusFilter}
          onClose={() => { setShowBulkPrint(false); if (showBatchHistory) loadBatchHistory(); }}
        />
      )}

      {showCreateModal && (
        <PayrollCreateModal
          employees={employees}
          components={components}
          defaultMonth={monthFilter}
          onClose={() => setShowCreateModal(false)}
          onSaved={load}
        />
      )}

      {showBulkModal && (
        <BulkGenerateModal
          defaultMonth={monthFilter}
          onClose={() => setShowBulkModal(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}

// ── Payroll Create Modal ──────────────────────────────────────────────────────

function PayrollCreateModal({ employees, components, defaultMonth, onClose, onSaved }: {
  employees: Employee[];
  components: SalaryComponent[];
  defaultMonth: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [empId, setEmpId] = useState('');
  const [month, setMonth] = useState(defaultMonth);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<PayrollItem[]>([]);
  const [breakdown, setBreakdown] = useState(() => ({
    working_days: String(daysInMonth(defaultMonth)), overtime_days: '', overtime_pay: '', extra_allowance: '',
    advance_deduction: '', late_days: '', late_fee: '', absent_days: '', absent_pay: '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();

  const selectedEmp = employees.find(e => String(e.id) === empId);

  useEffect(() => {
    if (selectedEmp) {
      setItems([{ component_name: 'Basic Salary', component_type: 'Earning', amount: selectedEmp.basic_salary }]);
    }
  }, [empId]);

  // Working Day = every calendar day of the month (weekends and holidays
  // included), not a working-days-only count — re-preset whenever the
  // payroll month changes.
  useEffect(() => {
    setBreakdown(p => ({ ...p, working_days: String(daysInMonth(month)) }));
  }, [month]);

  const addItem = () => setItems(prev => [...prev, { component_name: '', component_type: 'Earning', amount: 0 }]);
  const removeItem = (i: number) => setItems(prev => prev.filter((_, idx) => idx !== i));
  const updateItem = (i: number, field: keyof PayrollItem, value: string | number) =>
    setItems(prev => prev.map((item, idx) => idx === i ? { ...item, [field]: value } : item));
  const bd = (field: keyof typeof breakdown) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setBreakdown(p => ({ ...p, [field]: e.target.value }));

  const basicSalaryAmount = items.find(i => i.component_name === 'Basic Salary')?.amount ?? selectedEmp?.basic_salary ?? 0;
  const workingDaysNum = Number(breakdown.working_days) || 0;
  // Per-day rate drives Over Time Pay, Late Fee, and Absent Pay below —
  // Over Time is entered as whole days now, same as Late Day/Absent Day.
  const perDayRate = workingDaysNum > 0 ? Number(basicSalaryAmount) / workingDaysNum : 0;
  const round2 = (n: number) => Math.round(n * 100) / 100;

  // Auto-fill but editable: these recompute from the per-day rate whenever
  // their driving input (days or the rate itself) changes, but the
  // resulting field is a normal input — staff can still type over it for a
  // one-off correction right before saving.
  useEffect(() => {
    setBreakdown(p => ({ ...p, overtime_pay: p.overtime_days ? String(round2(Number(p.overtime_days) * perDayRate)) : p.overtime_pay }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakdown.overtime_days, perDayRate]);

  useEffect(() => {
    // Every 3 late days deducts 1 day's salary.
    setBreakdown(p => ({ ...p, late_fee: p.late_days ? String(round2(Math.floor(Number(p.late_days) / 3) * perDayRate)) : p.late_fee }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakdown.late_days, perDayRate]);

  useEffect(() => {
    setBreakdown(p => ({ ...p, absent_pay: p.absent_days ? String(round2(Number(p.absent_days) * perDayRate)) : p.absent_pay }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakdown.absent_days, perDayRate]);

  const totalEarnings = items.filter(i => i.component_type === 'Earning').reduce((s, i) => s + Number(i.amount), 0);
  const totalDeductions = items.filter(i => i.component_type === 'Deduction').reduce((s, i) => s + Number(i.amount), 0);
  // Matches the Salary Sheet formula: earnings + overtime pay + coaching
  // salary − item deductions − advance/late/absent deductions.
  const netSalary = totalEarnings
    + (Number(breakdown.overtime_pay) || 0)
    + (Number(breakdown.extra_allowance) || 0)
    - totalDeductions
    - (Number(breakdown.advance_deduction) || 0)
    - (Number(breakdown.late_fee) || 0)
    - (Number(breakdown.absent_pay) || 0);

  const save = async () => {
    setError('');
    if (!empId) { setError('Select an employee'); return; }
    if (!month) { setError('Select payroll month'); return; }
    setSaving(true);
    try {
      await hrFetch('/payroll/', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: Number(empId), payroll_month: month, items, notes,
          working_days: Number(breakdown.working_days) || 0,
          overtime_days: Number(breakdown.overtime_days) || 0,
          overtime_pay: Number(breakdown.overtime_pay) || 0,
          extra_allowance: Number(breakdown.extra_allowance) || 0,
          advance_deduction: Number(breakdown.advance_deduction) || 0,
          late_days: Number(breakdown.late_days) || 0,
          late_fee: Number(breakdown.late_fee) || 0,
          absent_days: Number(breakdown.absent_days) || 0,
          absent_pay: Number(breakdown.absent_pay) || 0,
        }),
      });
      onSaved(); onClose();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  return (
    <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-lg my-4">
        <div className="flex items-center justify-between p-5 border-b border-gray-200">
          <h3 id={titleId} className="text-lg font-bold text-gray-900">Create Payroll</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          <ErrorBanner message={error} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-600">Employee *</label>
              <select value={empId} onChange={e => setEmpId(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
                <option value="">Select employee</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600">Payroll Month *</label>
              <input type="month" value={month} onChange={e => setMonth(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
            </div>
          </div>

          {/* Items */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-600">Salary Components</label>
              <button onClick={addItem} className="text-xs text-[#14856E] hover:underline flex items-center gap-1">
                <Plus size={12} />Add Item
              </button>
            </div>
            <div className="space-y-2">
              {items.map((item, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <input list="component-names" value={item.component_name}
                      onChange={e => updateItem(i, 'component_name', e.target.value)}
                      placeholder="Component name"
                      className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-[#14856E]" />
                    <datalist id="component-names">
                      {components.map(c => <option key={c.id} value={c.name} />)}
                    </datalist>
                  </div>
                  <div className="col-span-3">
                    <select value={item.component_type} onChange={e => updateItem(i, 'component_type', e.target.value)}
                      className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none">
                      <option value="Earning">Earning</option>
                      <option value="Deduction">Deduction</option>
                    </select>
                  </div>
                  <div className="col-span-3">
                    <input type="number" min="0" value={item.amount} onChange={e => updateItem(i, 'amount', Number(e.target.value))}
                      className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none" />
                  </div>
                  <button onClick={() => removeItem(i)} className="col-span-1 text-gray-400 hover:text-red-500 flex justify-center">
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Salary Sheet breakdown. Working Day auto-presets to the full
              calendar month (weekends/holidays included) and re-presets
              whenever the month changes. Over Time, Late, and Absent are all
              whole-day counts; Over Time Pay, Late Fee, and Absent Pay
              auto-calculate from the per-day rate (Basic ÷ Working Day) as
              their driving day-count is typed, but every field here stays a
              normal input — type over any of them for a one-off
              correction. */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-600 block">Salary Sheet Breakdown</label>
              {workingDaysNum > 0 && (
                <span className="text-[11px] text-gray-400">Per day rate: {fmt(perDayRate)}</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div><label className="text-[11px] text-gray-500">Working Day (month)</label><input type="number" min="0" value={breakdown.working_days} onChange={bd('working_days')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Over Time (days)</label><input type="number" min="0" value={breakdown.overtime_days} onChange={bd('overtime_days')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Over Time Pay (auto)</label><input type="number" min="0" value={breakdown.overtime_pay} onChange={bd('overtime_pay')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Extra Allowance</label><input type="number" min="0" value={breakdown.extra_allowance} onChange={bd('extra_allowance')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Advance Deduction</label><input type="number" min="0" value={breakdown.advance_deduction} onChange={bd('advance_deduction')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Late Day</label><input type="number" min="0" value={breakdown.late_days} onChange={bd('late_days')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Late Fee (every 3 days = 1 day)</label><input type="number" min="0" value={breakdown.late_fee} onChange={bd('late_fee')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Absent Day</label><input type="number" min="0" value={breakdown.absent_days} onChange={bd('absent_days')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
              <div><label className="text-[11px] text-gray-500">Absent Pay (auto)</label><input type="number" min="0" value={breakdown.absent_pay} onChange={bd('absent_pay')} className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" /></div>
            </div>
          </div>

          {/* Net summary */}
          <div className="bg-gray-50 rounded-lg p-3 text-sm space-y-1">
            <div className="flex justify-between"><span className="text-gray-500">Total Earnings</span><span className="font-medium text-green-700">{fmt(totalEarnings)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Total Deductions</span><span className="font-medium text-red-600">{fmt(totalDeductions)}</span></div>
            <div className="flex justify-between border-t border-gray-200 pt-1 mt-1"><span className="font-semibold text-gray-800">Net Salary</span><span className="font-bold text-[#14856E]">{fmt(netSalary)}</span></div>
          </div>

          <div>
            <label className="text-xs font-medium text-gray-600">Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none resize-none" />
          </div>
        </div>
        <div className="flex gap-3 p-5 border-t border-gray-200">
          <button onClick={onClose} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700">Cancel</button>
          <button onClick={save} disabled={saving}
            className="flex-1 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
            {saving ? 'Creating…' : 'Create Payroll'}
          </button>
        </div>
    </Modal>
  );
}

// ── Bulk Generate Modal ───────────────────────────────────────────────────────

function BulkGenerateModal({ defaultMonth, onClose, onSaved }: { defaultMonth: string; onClose: () => void; onSaved: () => void }) {
  const [month, setMonth] = useState(defaultMonth);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const titleId = useId();

  const generate = async () => {
    setError(''); setResult(null);
    if (!month) { setError('Select a month'); return; }
    setLoading(true);
    try {
      const r = await hrFetch<{ created: number; skipped: number }>('/payroll/bulk-generate', {
        method: 'POST',
        body: JSON.stringify({ payroll_month: month }),
      });
      setResult(r);
      onSaved();
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <Modal onClose={onClose} titleId={titleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 id={titleId} className="text-lg font-bold text-gray-900">Bulk Generate Payroll</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>
        <p className="text-sm text-gray-600 mb-4">Generates Draft payroll for all Active/Probation employees for the selected month. Existing records are skipped.</p>
        <ErrorBanner message={error} className="mb-3" />
        {result && (
          <div className="bg-green-50 border border-green-200 rounded-lg p-3 mb-3 text-sm">
            <p className="font-medium text-green-800">Done!</p>
            <p className="text-green-700">Created: {result.created} · Skipped: {result.skipped}</p>
          </div>
        )}
        <div className="mb-4">
          <label className="text-xs font-medium text-gray-600">Payroll Month</label>
          <input type="month" value={month} onChange={e => setMonth(e.target.value)}
            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700">
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button onClick={generate} disabled={loading}
              className="flex-1 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
              {loading ? 'Generating…' : 'Generate'}
            </button>
          )}
        </div>
    </Modal>
  );
}

// ── Departments Tab ───────────────────────────────────────────────────────────

function DepartmentsTab() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [loading, setLoading] = useState(true);
  const [deptForm, setDeptForm] = useState<Partial<Department> | null>(null);
  const [desForm, setDesForm] = useState<Partial<Designation> | null>(null);
  const [saving, setSaving] = useState(false);
  const deptTitleId = useId();
  const desTitleId = useId();

  const load = () => {
    setLoading(true);
    Promise.all([
      hrFetch<{ data: Department[] }>('/departments/'),
      hrFetch<{ data: Designation[] }>('/departments/designations'),
    ]).then(([dr, desr]) => { setDepartments(dr.data); setDesignations(desr.data); })
      .catch(console.error).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const saveDept = async () => {
    const name = deptForm?.name?.trim();
    if (!name) return;
    const dup = departments.some(d => d.id !== deptForm.id && d.name.trim().toLowerCase() === name.toLowerCase());
    if (dup) { alert('A department with this name already exists'); return; }
    setSaving(true);
    try {
      if (deptForm.id) {
        await hrFetch(`/departments/${deptForm.id}`, { method: 'PUT', body: JSON.stringify(deptForm) });
      } else {
        await hrFetch('/departments/', { method: 'POST', body: JSON.stringify(deptForm) });
      }
      setDeptForm(null); load();
    } catch (e: any) { alert(e.message); }
    finally { setSaving(false); }
  };

  const deleteDept = async (id: number) => {
    if (!confirm('Delete this department?')) return;
    try { await hrFetch(`/departments/${id}`, { method: 'DELETE' }); load(); }
    catch (e: any) { alert(e.message); }
  };

  const saveDes = async () => {
    const title = desForm?.title?.trim();
    if (!title) return;
    const dup = designations.some(d => d.id !== desForm.id && d.title.trim().toLowerCase() === title.toLowerCase());
    if (dup) { alert('A designation with this title already exists'); return; }
    setSaving(true);
    try {
      if (desForm.id) {
        await hrFetch(`/departments/designations/${desForm.id}`, { method: 'PUT', body: JSON.stringify(desForm) });
      } else {
        await hrFetch('/departments/designations', { method: 'POST', body: JSON.stringify(desForm) });
      }
      setDesForm(null); load();
    } catch (e: any) { alert(e.message); }
    finally { setSaving(false); }
  };

  const deleteDes = async (id: number) => {
    if (!confirm('Delete this designation?')) return;
    try { await hrFetch(`/departments/designations/${id}`, { method: 'DELETE' }); load(); }
    catch (e: any) { alert(e.message); }
  };

  const inp = 'mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]';

  if (loading) return <LoadingState label="Loading departments…" />;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Departments */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="flex items-center justify-between p-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800">Departments</h3>
          <button onClick={() => setDeptForm({})}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
            <Plus size={14} />Add
          </button>
        </div>
        <div className="divide-y divide-gray-100">
          {departments.map(d => (
            <div key={d.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-gray-800">{d.name}
                  {d.code && <span className="ml-2 text-xs text-gray-400 font-mono">{d.code}</span>}
                </p>
                <p className="text-xs text-gray-500">{d.employee_count ?? 0} employees · {d.designation_count ?? 0} designations</p>
              </div>
              <div className="flex gap-1">
                <button onClick={() => setDeptForm(d)} className="p-1.5 text-gray-400 hover:text-gray-700"><Edit2 size={13} /></button>
                <button onClick={() => deleteDept(d.id)} className="p-1.5 text-gray-400 hover:text-red-500"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Designations */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="flex items-center justify-between p-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800">Designations</h3>
          <button onClick={() => setDesForm({})}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
            <Plus size={14} />Add
          </button>
        </div>
        <div className="divide-y divide-gray-100">
          {designations.map(d => (
            <div key={d.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-medium text-gray-800">{d.title}
                  {d.grade && <span className="ml-2 text-xs text-gray-400">[{d.grade}]</span>}
                </p>
                <p className="text-xs text-gray-500">{d.department_name || '—'} · {d.employee_count ?? 0} employees</p>
              </div>
              <div className="flex gap-1">
                <button onClick={() => setDesForm(d)} className="p-1.5 text-gray-400 hover:text-gray-700"><Edit2 size={13} /></button>
                <button onClick={() => deleteDes(d.id)} className="p-1.5 text-gray-400 hover:text-red-500"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Department Modal */}
      {deptForm !== null && (
        <Modal onClose={() => setDeptForm(null)} titleId={deptTitleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h3 id={deptTitleId} className="text-lg font-bold text-gray-900 mb-4">{deptForm.id ? 'Edit' : 'New'} Department</h3>
            <div className="space-y-3">
              <div><label className="text-xs font-medium text-gray-600">Name *</label>
                <input value={deptForm.name ?? ''} onChange={e => setDeptForm(p => ({ ...p, name: e.target.value }))} className={inp} /></div>
              <div><label className="text-xs font-medium text-gray-600">Code</label>
                <input value={deptForm.code ?? ''} onChange={e => setDeptForm(p => ({ ...p, code: e.target.value }))} className={inp} placeholder="e.g. ADMIN" /></div>
              <div><label className="text-xs font-medium text-gray-600">Head</label>
                <input value={deptForm.head_name ?? ''} onChange={e => setDeptForm(p => ({ ...p, head_name: e.target.value }))} className={inp} /></div>
            </div>
            <div className="flex gap-3 mt-4">
              <button onClick={() => setDeptForm(null)} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm">Cancel</button>
              <button onClick={saveDept} disabled={saving} className="flex-1 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium disabled:opacity-50">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
        </Modal>
      )}

      {/* Designation Modal */}
      {desForm !== null && (
        <Modal onClose={() => setDesForm(null)} titleId={desTitleId} containerClassName="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h3 id={desTitleId} className="text-lg font-bold text-gray-900 mb-4">{desForm.id ? 'Edit' : 'New'} Designation</h3>
            <div className="space-y-3">
              <div><label className="text-xs font-medium text-gray-600">Title *</label>
                <input value={desForm.title ?? ''} onChange={e => setDesForm(p => ({ ...p, title: e.target.value }))} className={inp} /></div>
              <div><label className="text-xs font-medium text-gray-600">Department</label>
                <select value={desForm.department_id ?? ''} onChange={e => setDesForm(p => ({ ...p, department_id: Number(e.target.value) || undefined }))} className={inp}>
                  <option value="">Select</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div><label className="text-xs font-medium text-gray-600">Grade</label>
                <input value={desForm.grade ?? ''} onChange={e => setDesForm(p => ({ ...p, grade: e.target.value }))} className={inp} placeholder="e.g. G-3" /></div>
            </div>
            <div className="flex gap-3 mt-4">
              <button onClick={() => setDesForm(null)} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-sm">Cancel</button>
              <button onClick={saveDes} disabled={saving} className="flex-1 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium disabled:opacity-50">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
        </Modal>
      )}
    </div>
  );
}

// ── Reports Tab ───────────────────────────────────────────────────────────────

function ReportsTab() {
  const [activeReport, setActiveReport] = useState<'employee-list' | 'salary-register'>('employee-list');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState(currentMonth());
  const [payStatusFilter, setPayStatusFilter] = useState('');
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [signatureUrl, setSignatureUrl] = useState<string>(defaultSignature as string);
  const signatureInputRef = useRef<HTMLInputElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => setSignatureUrl(event.target?.result as string);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  useEffect(() => {
    hrFetch<{ data: Department[] }>('/departments/').then(r => setDepartments(r.data)).catch(console.error);
  }, []);

  const run = async () => {
    setLoading(true);
    try {
      if (activeReport === 'employee-list') {
        const qs = new URLSearchParams({ limit: '500' });
        if (deptFilter) qs.set('department_id', deptFilter);
        if (statusFilter) qs.set('status', statusFilter);
        const r = await hrFetch<{ data: any[] }>(`/employees/?${qs}`);
        setData(r.data);
      } else {
        const qs = new URLSearchParams();
        if (monthFilter) qs.set('payroll_month', monthFilter);
        if (deptFilter) qs.set('department_id', deptFilter);
        if (projectFilter) qs.set('project', projectFilter);
        const r = await hrFetch<{ data: any[] }>(`/payroll/reports/salary-register?${qs}`);
        setData(r.data);
      }
    } catch (e: any) { alert(e.message); }
    finally { setLoading(false); }
  };

  const print = () => window.print();

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const qs = monthFilter ? `?payroll_month=${monthFilter}` : '';
      const r = await hrFetch<{ data: any[] }>(`/payroll/reports/salary-report-pdf${qs}`);
      setHistory(r.data);
    } catch (e: any) { alert(e.message); }
    finally { setHistoryLoading(false); }
  };

  const toggleHistory = () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next) loadHistory();
  };

  const downloadSalaryReportPdf = async () => {
    const pages = pageRefs.current.filter((el): el is HTMLDivElement => !!el);
    if (!pages.length) return;
    setGeneratingPdf(true);
    try {
      const base64 = await generatePagedPdfBase64(pages, 'landscape');
      if (!base64) { alert('Failed to generate PDF.'); return; }

      const totalNet = data.reduce((s: number, p: any) => s + Number(p.net_salary), 0);
      await hrFetch('/payroll/reports/salary-report-pdf', {
        method: 'POST',
        body: JSON.stringify({
          payroll_month: monthFilter,
          department_id: deptFilter || null,
          employee_count: data.length,
          total_net_salary: totalNet,
          pdf_base64: base64,
        }),
      });

      downloadBase64Pdf(base64, `salary-report-${monthFilter}.pdf`);
      if (showHistory) loadHistory();
    } catch (e: any) { alert(e.message); }
    finally { setGeneratingPdf(false); }
  };

  return (
    <div className="space-y-4">
      {/* Report Selector */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex gap-3 mb-4">
          {(['employee-list', 'salary-register'] as const).map(r => (
            <button key={r} onClick={() => { setActiveReport(r); setData([]); setShowHistory(false); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeReport === r ? 'bg-[#14856E] text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {r === 'employee-list' ? 'Employee List' : 'Salary Register'}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="text-xs font-medium text-gray-600">Department</label>
            <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}
              className="mt-1 block px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
              <option value="">All Departments</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {activeReport === 'employee-list' && (
            <div>
              <label className="text-xs font-medium text-gray-600">Status</label>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
                className="mt-1 block px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
                <option value="">All Status</option>
                {EMP_STATUSES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          )}
          {activeReport === 'salary-register' && (
            <div>
              <label className="text-xs font-medium text-gray-600">Month</label>
              <input type="month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
                className="mt-1 block px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
            </div>
          )}
          {activeReport === 'salary-register' && (
            <div>
              <label className="text-xs font-medium text-gray-600">Project</label>
              <input value={projectFilter} onChange={e => setProjectFilter(e.target.value)} placeholder="e.g. Pushpokoli School"
                className="mt-1 block px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
            </div>
          )}
          <button onClick={run} disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
            <BarChart2 size={14} />{loading ? 'Running…' : 'Run Report'}
          </button>
          {data.length > 0 && (
            <button onClick={print}
              className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50">
              <Printer size={14} />Print
            </button>
          )}
          {activeReport === 'salary-register' && data.length > 0 && (
            <button onClick={downloadSalaryReportPdf} disabled={generatingPdf}
              className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a] disabled:opacity-50">
              <Download size={14} />{generatingPdf ? 'Generating…' : 'Save & Download PDF'}
            </button>
          )}
          {activeReport === 'salary-register' && (
            <button onClick={toggleHistory}
              className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50">
              <History size={14} />{showHistory ? 'Hide' : 'Saved Reports'}
            </button>
          )}
        </div>
        {activeReport === 'salary-register' && (
          <div className="mt-4 pt-4 border-t border-gray-100 flex items-center gap-3">
            <span className="text-xs font-medium text-gray-600">Accountant Signature (shown at the end of the PDF)</span>
            <img src={signatureUrl} alt="Signature preview" className="h-10 w-auto object-contain border border-gray-200 rounded-lg bg-white p-1" />
            <button onClick={() => signatureInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-medium text-gray-700 hover:bg-gray-50">
              <Upload size={13} />Upload Signature
            </button>
            {signatureUrl !== (defaultSignature as string) && (
              <button onClick={() => setSignatureUrl(defaultSignature as string)}
                className="text-xs text-gray-500 hover:text-gray-700 underline">
                Reset to default
              </button>
            )}
            <input ref={signatureInputRef} type="file" accept="image/*" className="hidden" onChange={handleSignatureUpload} />
          </div>
        )}
      </div>

      {/* Saved Reports history */}
      {activeReport === 'salary-register' && showHistory && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 text-sm font-semibold text-gray-700">Saved Salary Reports</div>
          {historyLoading ? <LoadingState label="Loading…" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Month</th>
                    <th className="px-4 py-2.5 text-left">Department</th>
                    <th className="px-4 py-2.5 text-right">Employees</th>
                    <th className="px-4 py-2.5 text-right">Total Net</th>
                    <th className="px-4 py-2.5 text-left">Generated By</th>
                    <th className="px-4 py-2.5 text-left">Date</th>
                    <th className="px-4 py-2.5 text-center">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {history.map((h: any) => (
                    <tr key={h.id}>
                      <td className="px-4 py-2.5 text-gray-700">{fmtMonth(h.payroll_month)}</td>
                      <td className="px-4 py-2.5 text-gray-600">{h.department_name || 'All'}</td>
                      <td className="px-4 py-2.5 text-right">{h.employee_count}</td>
                      <td className="px-4 py-2.5 text-right font-medium">{fmt(h.total_net_salary)}</td>
                      <td className="px-4 py-2.5 text-gray-600">{h.generated_by_name || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">{fmtDate(h.created_at)}</td>
                      <td className="px-4 py-2.5 text-center">
                        <button
                          onClick={() => downloadHrPdf(`/payroll/reports/salary-report-pdf/${h.id}/pdf`, `salary-report-${h.payroll_month}.pdf`).catch((e: any) => alert(e.message))}
                          className="inline-flex items-center gap-1 text-[#14856E] hover:underline text-xs font-medium">
                          <Download size={12} />PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                  {history.length === 0 && (
                    <tr><td colSpan={7} className="text-center py-8 text-gray-400">No saved reports yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Report Output */}
      {data.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {activeReport === 'salary-register' && (
            <div className="p-4 pb-0">
              <div className="text-center mb-2">
                <h2 className="text-lg font-bold text-gray-800">Salary Sheet of Sombhabona</h2>
                <p className="text-sm text-gray-700">Project Name: {projectFilter || 'All Projects'}</p>
                <p className="text-sm text-gray-700">Month: {fmtMonth(monthFilter)}</p>
              </div>
              <p className="text-center text-xs text-gray-500 border-t border-gray-200 pt-2 mb-4">
                House-40, Road-33, Block-E, Pallabi, Mirpur-12, Dhaka-1216, Email: sombhabonaihub@gmail.com, Mob: 01737243447, 01883742038
              </p>
            </div>
          )}
          <div className="px-4 py-3 border-b border-gray-200 text-sm font-semibold text-gray-700">
            {activeReport === 'employee-list' ? 'Employee Directory' : 'Salary Register'} — {data.length} records
          </div>
          <div className="overflow-x-auto">
            {activeReport === 'employee-list' ? (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Code</th>
                    <th className="px-4 py-3 text-left">Name</th>
                    <th className="px-4 py-3 text-left">Department</th>
                    <th className="px-4 py-3 text-left">Designation</th>
                    <th className="px-4 py-3 text-center">Type</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-left">Mobile</th>
                    <th className="px-4 py-3 text-left">Joining Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.map((e: any) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5 font-mono text-xs text-gray-500">{e.employee_code}</td>
                      <td className="px-4 py-2.5 font-medium text-gray-900">{e.full_name}</td>
                      <td className="px-4 py-2.5 text-gray-600">{e.department_name || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-600">{e.designation_title || '—'}</td>
                      <td className="px-4 py-2.5 text-center"><span className={`text-xs px-2 py-0.5 rounded-full ${TYPE_COLORS[e.employee_type as EmpType]}`}>{e.employee_type}</span></td>
                      <td className="px-4 py-2.5 text-center"><span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_COLORS[e.employment_status as EmpStatus]}`}>{e.employment_status}</span></td>
                      <td className="px-4 py-2.5 text-gray-600">{e.mobile || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-600">{fmtDate(e.joining_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-3 py-3 text-left">ID</th>
                    <th className="px-3 py-3 text-left">Name</th>
                    <th className="px-3 py-3 text-left">Position</th>
                    <th className="px-3 py-3 text-left">Project</th>
                    <th className="px-3 py-3 text-left">Salary Month</th>
                    <th className="px-3 py-3 text-right">Basic Salary</th>
                    <th className="px-3 py-3 text-right">Working Day</th>
                    <th className="px-3 py-3 text-right">Over Time</th>
                    <th className="px-3 py-3 text-right">Over Time Pay</th>
                    <th className="px-3 py-3 text-right">Extra Allowance</th>
                    <th className="px-3 py-3 text-right">Allowance</th>
                    <th className="px-3 py-3 text-right">Advance deduction</th>
                    <th className="px-3 py-3 text-right">Late Day</th>
                    <th className="px-3 py-3 text-right">Late Fee</th>
                    <th className="px-3 py-3 text-right">Absent Day</th>
                    <th className="px-3 py-3 text-right">Absent Pay</th>
                    <th className="px-3 py-3 text-right">Net Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.map((p: any, i: number) => (
                    <tr key={i}>
                      <td className="px-3 py-2.5 font-mono text-xs text-gray-500">{p.employee_code}</td>
                      <td className="px-3 py-2.5 font-medium text-gray-900">{p.employee_name}</td>
                      <td className="px-3 py-2.5 text-gray-600">{p.designation_title || '—'}</td>
                      <td className="px-3 py-2.5 text-gray-600">{p.project || '—'}</td>
                      <td className="px-3 py-2.5 text-gray-600">{fmtMonth(p.payroll_month)}</td>
                      <td className="px-3 py-2.5 text-right">{fmt(p.basic_salary)}</td>
                      <td className="px-3 py-2.5 text-right">{p.working_days ?? 0}</td>
                      <td className="px-3 py-2.5 text-right">{p.overtime_days ?? 0}</td>
                      <td className="px-3 py-2.5 text-right">{fmt(p.overtime_pay)}</td>
                      <td className="px-3 py-2.5 text-right">{fmt(p.extra_allowance)}</td>
                      <td className="px-3 py-2.5 text-right text-green-700">{fmt(p.total_allowance)}</td>
                      <td className="px-3 py-2.5 text-right text-red-600">{fmt(p.advance_deduction)}</td>
                      <td className="px-3 py-2.5 text-right">{p.late_days ?? 0}</td>
                      <td className="px-3 py-2.5 text-right text-red-600">{fmt(p.late_fee)}</td>
                      <td className="px-3 py-2.5 text-right">{p.absent_days ?? 0}</td>
                      <td className="px-3 py-2.5 text-right text-red-600">{fmt(p.absent_pay)}</td>
                      <td className="px-3 py-2.5 text-right font-bold">{fmt(p.net_salary)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-gray-50 font-semibold text-sm">
                  <tr>
                    <td colSpan={5} className="px-3 py-3">Total ({data.length})</td>
                    <td className="px-3 py-3 text-right">{fmt(data.reduce((s: number, p: any) => s + Number(p.basic_salary), 0))}</td>
                    <td colSpan={2} />
                    <td className="px-3 py-3 text-right">{fmt(data.reduce((s: number, p: any) => s + Number(p.overtime_pay), 0))}</td>
                    <td className="px-3 py-3 text-right">{fmt(data.reduce((s: number, p: any) => s + Number(p.extra_allowance), 0))}</td>
                    <td className="px-3 py-3 text-right text-green-700">{fmt(data.reduce((s: number, p: any) => s + Number(p.total_allowance), 0))}</td>
                    <td className="px-3 py-3 text-right text-red-600">{fmt(data.reduce((s: number, p: any) => s + Number(p.advance_deduction), 0))}</td>
                    <td />
                    <td className="px-3 py-3 text-right text-red-600">{fmt(data.reduce((s: number, p: any) => s + Number(p.late_fee), 0))}</td>
                    <td />
                    <td className="px-3 py-3 text-right text-red-600">{fmt(data.reduce((s: number, p: any) => s + Number(p.absent_pay), 0))}</td>
                    <td className="px-3 py-3 text-right">{fmt(data.reduce((s: number, p: any) => s + Number(p.net_salary), 0))}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        </div>
      )}

      {data.length === 0 && !loading && (
        <div className="bg-white rounded-xl border border-gray-200 py-16 text-center text-gray-400">
          <BarChart2 size={40} className="mx-auto mb-3 opacity-30" />
          <p>Select filters and click "Run Report" to generate</p>
        </div>
      )}

      {/* Hidden off-screen clone used only as the html2canvas capture target for
          "Save & Download PDF" — plain inline hex styles throughout, since
          Tailwind v4's oklch() colors crash html2canvas 1.4.1 (same convention
          as Accounting.tsx's money-receipt print root). Not shown on screen;
          the visible table above (Tailwind-styled) is what the user actually sees.
          Rows are chunked into proper A4 pages (with margins, a repeated table
          header, and no mid-row page breaks) instead of one continuous image
          auto-sliced at arbitrary pixel boundaries — each chunk is captured as
          its own canvas/PDF page via generatePagedPdfBase64, same approach as
          the bulk payslip PDF. Totals and the Accountant signature only appear
          on the last page. */}
      {activeReport === 'salary-register' && data.length > 0 && (() => {
        const ROWS_PER_PAGE = 20;
        const reportPages: any[][] = [];
        for (let i = 0; i < data.length; i += ROWS_PER_PAGE) reportPages.push(data.slice(i, i + ROWS_PER_PAGE));

        const thCell = (align: 'left' | 'right' | 'center', text: string) => (
          <th style={{ padding: '5px 4px', textAlign: align, fontSize: '8px', color: '#6b7280', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{text}</th>
        );
        const tdNum = (v: any, color?: string) => (
          <td style={{ padding: '4px', textAlign: 'right' as const, fontSize: '9px', color: color || '#111' }}>{fmt(v)}</td>
        );

        return (
          <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
            {reportPages.map((pageRows, pageIdx) => {
              const isFirst = pageIdx === 0;
              const isLast = pageIdx === reportPages.length - 1;
              return (
                <div key={pageIdx} ref={el => { pageRefs.current[pageIdx] = el; }}
                  style={{
                    position: 'relative', boxSizing: 'border-box', width: '297mm', minHeight: '210mm',
                    padding: '10mm 10mm', fontFamily: 'Arial, sans-serif', color: '#111', background: '#ffffff',
                  }}>
                  {isFirst && (
                    <div style={{ textAlign: 'center', marginBottom: '10px' }}>
                      <h2 style={{ fontSize: '16px', fontWeight: 'bold', color: '#1f2937', margin: 0 }}>Salary Sheet of Sombhabona</h2>
                      <p style={{ fontSize: '12px', color: '#374151', margin: '2px 0 0' }}>Project Name: {projectFilter || 'All Projects'}</p>
                      <p style={{ fontSize: '12px', color: '#374151', margin: '1px 0 0' }}>Month: {fmtMonth(monthFilter)}</p>
                      <p style={{ fontSize: '10px', color: '#6b7280', marginTop: '6px', borderTop: '1px solid #e5e7eb', paddingTop: '6px' }}>
                        House-40, Road-33, Block-E, Pallabi, Mirpur-12, Dhaka-1216, Email: sombhabonaihub@gmail.com, Mob: 01737243447, 01883742038
                      </p>
                    </div>
                  )}
                  <table style={{ width: '100%', fontSize: '9px', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ background: '#fde4bf' }}>
                        {thCell('left', 'ID')}
                        {thCell('left', 'Name')}
                        {thCell('left', 'Position')}
                        {thCell('left', 'Project')}
                        {thCell('left', 'Salary Month')}
                        {thCell('right', 'Basic Salary')}
                        {thCell('right', 'Working Day')}
                        {thCell('right', 'Over Time')}
                        {thCell('right', 'Over Time Pay')}
                        {thCell('right', 'Extra Allowance')}
                        {thCell('right', 'Allowance')}
                        {thCell('right', 'Advance deduction')}
                        {thCell('right', 'Late Day')}
                        {thCell('right', 'Late Fee')}
                        {thCell('right', 'Absent Day')}
                        {thCell('right', 'Absent Pay')}
                        {thCell('right', 'Net Payment')}
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((p: any, i: number) => (
                        <tr key={i} style={{ borderTop: '1px solid #f3f4f6' }}>
                          <td style={{ padding: '4px', fontFamily: 'monospace', fontSize: '8px', color: '#6b7280' }}>{p.employee_code}</td>
                          <td style={{ padding: '4px', fontWeight: 500, color: '#111827', fontSize: '9px' }}>{p.employee_name}</td>
                          <td style={{ padding: '4px', color: '#4b5563', fontSize: '9px' }}>{p.designation_title || '—'}</td>
                          <td style={{ padding: '4px', color: '#4b5563', fontSize: '9px' }}>{p.project || '—'}</td>
                          <td style={{ padding: '4px', color: '#4b5563', fontSize: '9px' }}>{fmtMonth(p.payroll_month)}</td>
                          {tdNum(p.basic_salary)}
                          <td style={{ padding: '4px', textAlign: 'right', fontSize: '9px' }}>{p.working_days ?? 0}</td>
                          <td style={{ padding: '4px', textAlign: 'right', fontSize: '9px' }}>{p.overtime_days ?? 0}</td>
                          {tdNum(p.overtime_pay)}
                          {tdNum(p.extra_allowance)}
                          {tdNum(p.total_allowance, '#15803d')}
                          {tdNum(p.advance_deduction, '#dc2626')}
                          <td style={{ padding: '4px', textAlign: 'right', fontSize: '9px' }}>{p.late_days ?? 0}</td>
                          {tdNum(p.late_fee, '#dc2626')}
                          <td style={{ padding: '4px', textAlign: 'right', fontSize: '9px' }}>{p.absent_days ?? 0}</td>
                          {tdNum(p.absent_pay, '#dc2626')}
                          <td style={{ padding: '4px', textAlign: 'right', fontWeight: 'bold', fontSize: '9px' }}>{fmt(p.net_salary)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {isLast && (
                      <tfoot>
                        <tr style={{ borderTop: '2px solid #e5e7eb', fontWeight: 'bold', background: '#f9fafb' }}>
                          <td colSpan={5} style={{ padding: '5px 4px', fontSize: '9px' }}>Total ({data.length})</td>
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.basic_salary), 0))}
                          <td colSpan={2} />
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.overtime_pay), 0))}
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.extra_allowance), 0))}
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.total_allowance), 0), '#15803d')}
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.advance_deduction), 0), '#dc2626')}
                          <td />
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.late_fee), 0), '#dc2626')}
                          <td />
                          {tdNum(data.reduce((s: number, p: any) => s + Number(p.absent_pay), 0), '#dc2626')}
                          <td style={{ padding: '4px', textAlign: 'right', fontSize: '9px' }}>{fmt(data.reduce((s: number, p: any) => s + Number(p.net_salary), 0))}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                  {isLast && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '32px' }}>
                      <div style={{ width: '180px', textAlign: 'center' }}>
                        <img src={signatureUrl} alt="Accountant signature" style={{ display: 'block', height: '50px', margin: '0 auto 8px' }} />
                        <div style={{ borderTop: '1px solid #999', paddingTop: '4px' }}>
                          <p style={{ margin: 0, fontSize: '13px', fontWeight: 'bold' }}>Accountant</p>
                        </div>
                      </div>
                    </div>
                  )}
                  {reportPages.length > 1 && (
                    <div style={{ position: 'absolute', bottom: '10mm', right: '12mm', fontSize: '9px', color: '#9ca3af' }}>
                      Page {pageIdx + 1} of {reportPages.length}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}

// ── Attendance Tab ────────────────────────────────────────────────────────────

interface AttRow {
  id: number; employee_id: number; full_name: string; employee_code: string; department_name: string;
  date: string; login_time: string; logout_time: string | null;
  login_ip: string; logout_ip: string | null;
  working_minutes: number; session_count: number; is_active: boolean; status: string;
}

const ATT_STATUS_COLORS: Record<string, string> = {
  Present:    'text-green-700 bg-green-100',
  Late:       'text-yellow-700 bg-yellow-100',
  'Half-Day': 'text-blue-700 bg-blue-100',
  Incomplete: 'text-orange-700 bg-orange-100',
  Absent:     'text-red-700 bg-red-100',
};

function fmtTime(ts: string | null) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('en-BD', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function fmtMins(m: number | null) {
  if (!m) return '—';
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function AttendanceTab() {
  const today = new Date().toISOString().slice(0, 10);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<AttRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'detail' | 'monthly'>('detail');
  const [monthYear, setMonthYear] = useState(() => new Date().toISOString().slice(0, 7));
  const [monthly, setMonthly] = useState<any[]>([]);
  const [monthLoading, setMonthLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from_date: fromDate, to_date: toDate, limit: '200', offset: '0' });
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      const d = await hrFetch<{ data: AttRow[]; total: number }>(`/attendance?${params}`);
      setRows(d.data);
      setTotal(d.total);
    } catch { setRows([]); setTotal(0); }
    finally { setLoading(false); }
  }, [fromDate, toDate, search, status]);

  useEffect(() => { if (view === 'detail') load(); }, [load, view]);

  const loadMonthly = useCallback(async () => {
    setMonthLoading(true);
    try {
      const [y, m] = monthYear.split('-');
      const d = await hrFetch<{ data: any[] }>(`/attendance/report/monthly?year=${y}&month=${m}`);
      setMonthly(d.data);
    } catch { setMonthly([]); }
    finally { setMonthLoading(false); }
  }, [monthYear]);

  useEffect(() => { if (view === 'monthly') loadMonthly(); }, [loadMonthly, view]);

  const exportCSV = (data: any[], filename: string) => {
    if (!data.length) return;
    const headers = Object.keys(data[0]);
    const csv = [headers.join(','), ...data.map(r => headers.map(h => `"${r[h] ?? ''}"`).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = filename;
    a.click();
  };

  return (
    <div>
      {/* View toggle */}
      <div className="flex gap-2 mb-4">
        <button onClick={() => setView('detail')}
          className={`px-4 py-2 rounded-lg text-sm font-medium ${view === 'detail' ? 'bg-[#14856E] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
          Daily Records
        </button>
        <button onClick={() => setView('monthly')}
          className={`px-4 py-2 rounded-lg text-sm font-medium ${view === 'monthly' ? 'bg-[#14856E] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
          Monthly Report
        </button>
      </div>

      {view === 'detail' && (
        <>
          {/* Filters */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-4">
            <div className="flex flex-wrap gap-3 items-end">
              <div>
                <label className="block text-xs text-gray-500 mb-1">From</label>
                <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">To</label>
                <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Status</label>
                <select value={status} onChange={e => setStatus(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]">
                  <option value="">All Status</option>
                  {['Present','Late','Half-Day','Incomplete','Absent'].map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block text-xs text-gray-500 mb-1">Search</label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or code…"
                    className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
                </div>
              </div>
              <button onClick={load}
                className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
                <Filter size={14} /> Search
              </button>
              <button onClick={() => exportCSV(rows, `attendance_${fromDate}_${toDate}.csv`)}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50">
                <Download size={14} /> CSV
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 flex justify-between items-center">
              <span className="text-sm font-semibold text-gray-700">Records ({total})</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    {['Employee','Code','Dept','Date','First In','Last Out','Login IP','Logout IP','Sessions','Total Time','Status'].map(h => (
                      <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {loading && (
                    <tr><td colSpan={11}><LoadingState label="Loading attendance…" /></td></tr>
                  )}
                  {!loading && rows.length === 0 && (
                    <tr><td colSpan={11}><EmptyState icon={CalendarDays} title="No records found" description="No attendance records match the selected filters." /></td></tr>
                  )}
                  {rows.map(r => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 font-medium text-gray-900 whitespace-nowrap">{r.full_name}</td>
                      <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.employee_code}</td>
                      <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.department_name || '—'}</td>
                      <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">{r.date}</td>
                      <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">{fmtTime(r.login_time)}</td>
                      <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">{r.is_active ? <span className="text-green-600 font-medium">Active</span> : fmtTime(r.logout_time)}</td>
                      <td className="px-3 py-2.5 text-gray-400 text-xs whitespace-nowrap font-mono">{r.login_ip}</td>
                      <td className="px-3 py-2.5 text-gray-400 text-xs whitespace-nowrap font-mono">{r.logout_ip || '—'}</td>
                      <td className="px-3 py-2.5 text-center text-gray-600">{r.session_count}</td>
                      <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">{fmtMins(r.working_minutes)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ATT_STATUS_COLORS[r.status] || 'text-gray-600 bg-gray-100'}`}>
                          {r.is_active ? 'Active' : r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {view === 'monthly' && (
        <>
          {/* Month picker */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-4 flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Month</label>
              <input type="month" value={monthYear} onChange={e => setMonthYear(e.target.value)}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#14856E]" />
            </div>
            <button onClick={loadMonthly}
              className="flex items-center gap-2 px-4 py-2 bg-[#14856E] text-white rounded-lg text-sm font-medium hover:bg-[#0f6b5a]">
              <RefreshCw size={14} /> Load
            </button>
            <button onClick={() => exportCSV(monthly, `monthly_report_${monthYear}.csv`)}
              className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-50">
              <Download size={14} /> CSV
            </button>
          </div>

          {/* Monthly summary table */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    {['Employee','Code','Department','Present','Late','Half-Day','Incomplete','Total Hours'].map(h => (
                      <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {monthLoading && (
                    <tr><td colSpan={8}><LoadingState label="Loading attendance…" /></td></tr>
                  )}
                  {!monthLoading && monthly.length === 0 && (
                    <tr><td colSpan={8} className="text-center py-8 text-gray-400 text-sm">No data</td></tr>
                  )}
                  {monthly.map(r => (
                    <tr key={r.employee_id} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 font-medium text-gray-900 whitespace-nowrap">{r.full_name}</td>
                      <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.employee_code}</td>
                      <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.department_name || '—'}</td>
                      <td className="px-3 py-2.5"><span className="text-green-700 font-semibold">{r.present_days}</span></td>
                      <td className="px-3 py-2.5"><span className="text-yellow-700 font-semibold">{r.late_days}</span></td>
                      <td className="px-3 py-2.5"><span className="text-blue-700 font-semibold">{r.half_days}</span></td>
                      <td className="px-3 py-2.5"><span className="text-orange-700 font-semibold">{r.incomplete_days}</span></td>
                      <td className="px-3 py-2.5 text-gray-700">{fmtMins(r.total_minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: BarChart2 },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'payroll', label: 'Payroll', icon: Banknote },
  { id: 'departments', label: 'Departments', icon: Building2 },
  { id: 'attendance', label: 'Attendance', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: FileText },
];

export function HR() {
  const [tab, setTab] = useState<Tab>('dashboard');

  return (
    <div className="p-4 md:p-8 min-h-full">
      <div className="mb-6">
        <div className="md:hidden mb-4">
          <img src="/logo.png" alt="Sombhabona" className="h-10 w-auto" />
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900">HR Management</h1>
        <p className="text-sm text-gray-600 mt-1">Employee profiles, payroll and organizational structure</p>
      </div>

      <TabBar tabs={TABS} active={tab} onChange={setTab} />

      {tab === 'dashboard'   && <DashboardTab />}
      {tab === 'employees'   && <EmployeesTab />}
      {tab === 'payroll'     && <PayrollTab />}
      {tab === 'departments' && <DepartmentsTab />}
      {tab === 'attendance'  && <AttendanceTab />}
      {tab === 'reports'     && <ReportsTab />}
    </div>
  );
}
