import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Select } from '../components/ui';

interface Branch {
  branch_id: string;
  branch_name: string;
  branch_code: string;
  contact?: string;
  is_primary: boolean;
  status: string;
}

interface Register {
  register_id: string;
  branch_id: string;
  register_name: string;
  register_code: string;
  status: string;
}

export const BranchesPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const { t, lang } = useI18n();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [regBranchId, setRegBranchId] = useState('');
  const [regName, setRegName] = useState('');
  const [regCode, setRegCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<Branch[]>('/branches');
      setBranches(res.data);
      setRegBranchId((prev) => prev || res.data[0]?.branch_id || '');
      const regLists = await Promise.all(
        res.data.map((b) => apiRequest<Register[]>(`/branches/${b.branch_id}/registers`).then((r) => r.data).catch(() => [] as Register[])),
      );
      setRegisters(regLists.flat());
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load branches');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSaving(true);
    try {
      await apiRequest('/branches', { method: 'POST', body: { branchName, branchCode } });
      setBranchName('');
      setBranchCode('');
      setInfo('Branch created.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create branch');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!regBranchId) return;
    setError(null);
    setInfo(null);
    try {
      await apiRequest(`/branches/${regBranchId}/registers`, {
        method: 'POST',
        body: { registerName: regName, registerCode: regCode },
      });
      setRegName('');
      setRegCode('');
      setInfo('POS register added.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create register');
    }
  }

  const branchLabel = (branchId: string) => branches.find((b) => b.branch_id === branchId)?.branch_name ?? branchId;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.branches.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {hasPermission('branches.manage') && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">{t.branches.addTitle}</h2>
            <form onSubmit={(e) => void handleCreate(e)} className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Input label={t.branches.branchName} value={branchName} onChange={(e) => setBranchName(e.target.value)} required />
              <Input label={t.branches.branchCode} value={branchCode} onChange={(e) => setBranchCode(e.target.value.toUpperCase())} placeholder="BR02" required />
              <div className="self-end">
                <Button type="submit" disabled={saving}>{saving ? t.branches.saving : t.branches.createBtn}</Button>
              </div>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">{lang === 'ta' ? 'POS கவுண்டர் சேர்' : 'Add POS Register / Counter'}</h2>
            <form onSubmit={(e) => void handleCreateRegister(e)} className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Select label={t.branches.colBranch} value={regBranchId} onChange={(e) => setRegBranchId(e.target.value)}>
                {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
              </Select>
              <Input label={lang === 'ta' ? 'கவுண்டர் பெயர்' : 'Register Name'} value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Counter 2" required />
              <Input label={lang === 'ta' ? 'குறியீடு' : 'Register Code'} value={regCode} onChange={(e) => setRegCode(e.target.value.toUpperCase())} placeholder="POS-2" required />
              <div className="md:col-span-3">
                <Button type="submit" variant="secondary" disabled={!regBranchId}>{lang === 'ta' ? 'கவுண்டர் உருவாக்கு' : 'Create Register'}</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{lang === 'ta' ? 'கிளைகள்' : 'Branches'}</div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">{t.branches.colBranch}</th>
                <th className="px-4 py-3">{t.branches.colCode}</th>
                <th className="px-4 py-3">{t.branches.colType}</th>
                <th className="px-4 py-3">{t.branches.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {branches.map((b) => (
                <tr key={b.branch_id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{b.branch_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{b.branch_code}</td>
                  <td className="px-4 py-3">{b.is_primary ? <Badge tone="indigo">{t.branches.primary}</Badge> : <Badge>{t.branches.secondary}</Badge>}</td>
                  <td className="px-4 py-3"><Badge tone={b.status === 'active' ? 'green' : 'slate'}>{b.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{lang === 'ta' ? 'POS கவுண்டர்கள்' : 'POS Registers'}</div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">{lang === 'ta' ? 'கவுண்டர்' : 'Register'}</th>
                <th className="px-4 py-3">{t.branches.colCode}</th>
                <th className="px-4 py-3">{t.branches.colBranch}</th>
                <th className="px-4 py-3">{t.branches.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {registers.map((r) => (
                <tr key={r.register_id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{r.register_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.register_code}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{branchLabel(r.branch_id)}</td>
                  <td className="px-4 py-3"><Badge tone={r.status === 'active' ? 'green' : 'slate'}>{r.status}</Badge></td>
                </tr>
              ))}
              {registers.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-5 text-center text-slate-500">{t.common.noData}</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
};
