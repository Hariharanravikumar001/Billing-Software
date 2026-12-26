import React, { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Select } from '../components/ui';

interface Employee {
  employee_id: string;
  employee_code: string;
  full_name: string;
  mobile: string;
  designation: string;
  preferred_language: string;
  status: string;
}

interface Branch {
  branch_id: string;
  branch_name: string;
}

interface Role {
  role_id: string;
  role_name: string;
}

export const EmployeesPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const { t, lang } = useI18n();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [form, setForm] = useState({
    employeeCode: '',
    fullName: '',
    mobile: '',
    branchId: '',
    roleId: '',
    temporaryPin: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, brRes, rolRes] = await Promise.all([
        apiRequest<Employee[]>('/employees'),
        apiRequest<Branch[]>('/branches'),
        apiRequest<Role[]>('/roles'),
      ]);
      setEmployees(empRes.data);
      setBranches(brRes.data);
      setRoles(rolRes.data);
      setForm((prev) => ({
        ...prev,
        branchId: prev.branchId || brRes.data[0]?.branch_id || '',
        roleId: prev.roleId || rolRes.data[0]?.role_id || '',
      }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load employees');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      await apiRequest('/employees', {
        method: 'POST',
        body: {
          ...form,
          temporaryPin: form.temporaryPin || undefined,
        },
      });
      setForm((prev) => ({ ...prev, employeeCode: '', fullName: '', mobile: '', temporaryPin: '' }));
      setInfo('Employee onboarded.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to onboard employee');
    }
  }

  async function markAttendance(emp: Employee, action: 'clock_in' | 'clock_out') {
    setError(null);
    setInfo(null);
    try {
      await apiRequest('/finance/attendance', {
        method: 'POST',
        body: { employeeId: emp.employee_id, action },
      });
      setInfo(`${emp.full_name}: ${action === 'clock_in' ? 'Clocked in' : 'Clocked out'} successfully.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Attendance update failed');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.employees.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {hasPermission('employees.manage') && (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">{t.employees.onboardTitle}</h2>
          <form onSubmit={(e) => void handleCreate(e)} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input label={t.employees.code} value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value.toUpperCase() })} placeholder="EMP002" required />
            <Input label={t.employees.fullName} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
            <Input label={t.employees.mobile} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required />
            <Select label={t.employees.branch} value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
              {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
            </Select>
            <Select label={t.employees.role} value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              {roles.map((r) => <option key={r.role_id} value={r.role_id}>{r.role_name}</option>)}
            </Select>
            <Input label={t.employees.tempPin} value={form.temporaryPin} onChange={(e) => setForm({ ...form, temporaryPin: e.target.value.replace(/\D/g, '').slice(0, 6) })} maxLength={6} />
            <div className="md:col-span-3">
              <Button type="submit">{t.employees.addBtn}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-x-auto">
        {loading ? (
          <div className="p-6 text-center text-sm text-slate-500">{t.common.loading}</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">{t.employees.colCode}</th>
                <th className="px-4 py-3">{t.employees.colName}</th>
                <th className="px-4 py-3">{t.employees.colMobile}</th>
                <th className="px-4 py-3">{t.employees.colDesignation}</th>
                <th className="px-4 py-3">{t.employees.colStatus}</th>
                <th className="px-4 py-3">{lang === 'ta' ? 'வருகைப்பதிவு' : 'Attendance'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <tr key={emp.employee_id}>
                  <td className="px-4 py-3 font-mono text-xs">{emp.employee_code}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{emp.full_name}</td>
                  <td className="px-4 py-3 text-slate-600">{emp.mobile}</td>
                  <td className="px-4 py-3 text-slate-600">{emp.designation}</td>
                  <td className="px-4 py-3"><Badge tone={emp.status === 'active' ? 'green' : 'slate'}>{emp.status}</Badge></td>
                  <td className="flex gap-1.5 px-4 py-3">
                    <Button variant="secondary" onClick={() => void markAttendance(emp, 'clock_in')} className="px-2.5 py-1 text-xs">
                      <Clock className="h-3.5 w-3.5" /> {lang === 'ta' ? 'வருகை' : 'Clock In'}
                    </Button>
                    <Button variant="secondary" onClick={() => void markAttendance(emp, 'clock_out')} className="px-2.5 py-1 text-xs">
                      {lang === 'ta' ? 'வெளியேறு' : 'Clock Out'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
};
