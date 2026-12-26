import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  getSavedAccount,
  getStoredToken,
  setSavedAccount,
  setStoredToken,
  type SavedDeviceAccount,
} from '../lib/api';

export interface AuthUser {
  userId: string;
  email?: string;
  roleId: string;
  roleCode: string;
  dataScope: 'tenant' | 'branch' | 'own';
  branchId?: string;
  isSuperAdmin: boolean;
  permissions: string[];
  employee?: Record<string, unknown> | null;
  tenant?: Record<string, unknown> | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  savedAccount: SavedDeviceAccount | null;
  hasPermission: (key: string) => boolean;
  refreshMe: () => Promise<void>;
  setSessionAndLoad: (token: string) => Promise<void>;
  saveDevicePin: (pin: string, deviceName?: string) => Promise<SavedDeviceAccount>;
  lockCounter: () => Promise<void>;
  logout: (forgetDevice?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedAccount, setSavedAccountState] = useState<SavedDeviceAccount | null>(() => getSavedAccount());

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<AuthUser>('/auth/me');
      setUser(res.data);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const setSessionAndLoad = useCallback(async (token: string) => {
    setStoredToken(token);
    setLoading(true);
    await refreshMe();
  }, [refreshMe]);

  const saveDevicePin = useCallback(async (pin: string, deviceName = 'Trusted Shop Counter') => {
    const existing = getSavedAccount();
    const res = await apiRequest<{
      employeeCode: string;
      employeeName: string;
      deviceId: string;
      deviceToken?: string;
    }>('/auth/pin/setup-self', {
      method: 'POST',
      deviceToken: existing?.deviceToken,
      body: { pin, deviceName, deviceType: 'web_browser' },
    });

    const next: SavedDeviceAccount = {
      email: user?.email ?? existing?.email ?? '',
      shopName: String(user?.tenant?.shop_name ?? existing?.shopName ?? 'Smart Retail OS'),
      employeeCode: res.data.employeeCode,
      employeeName: res.data.employeeName,
      roleCode: user?.roleCode ?? existing?.roleCode ?? 'owner',
      deviceId: res.data.deviceId,
      deviceToken: res.data.deviceToken ?? existing?.deviceToken ?? '',
      hasPinSet: true,
    };
    setSavedAccount(next);
    setSavedAccountState(next);
    return next;
  }, [user]);

  // Lock Counter: ends active session token while keeping the saved trusted device + 6-digit PIN ready for instant re-entry
  const lockCounter = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // still clear active session token
    }
    setStoredToken(null);
    setUser(null);
  }, []);

  // Full Logout: if forgetDevice=true, wipes saved account & revokes device token if owned by the signed-in user
  const logout = useCallback(async (forgetDevice = false) => {
    if (forgetDevice && savedAccount?.deviceId && (!user?.email || savedAccount.email === user.email)) {
      try {
        await apiRequest(`/auth/devices/${savedAccount.deviceId}/revoke`, { method: 'POST' });
      } catch {
        // best-effort revocation
      }
    }
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // still clear local session
    }
    setStoredToken(null);
    setUser(null);
    if (forgetDevice) {
      setSavedAccount(null);
      setSavedAccountState(null);
    }
  }, [savedAccount, user]);

  const hasPermission = useCallback(
    (key: string) => Boolean(user?.permissions.includes(key)),
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, loading, savedAccount, hasPermission, refreshMe, setSessionAndLoad, saveDevicePin, lockCounter, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
