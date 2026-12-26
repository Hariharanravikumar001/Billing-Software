import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { getSavedAccount } from './lib/api';
import { I18nProvider } from './contexts/I18nContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { RegisterShopPage } from './pages/RegisterShopPage';
import { DashboardPage } from './pages/DashboardPage';
import { BranchesPage } from './pages/BranchesPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { RolesPage } from './pages/RolesPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ProductsPage } from './pages/ProductsPage';
import { PosPage } from './pages/PosPage';
import { InventoryPage } from './pages/InventoryPage';
import { FinancePage } from './pages/FinancePage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { CustomersPage } from './pages/CustomersPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { StorefrontPage } from './pages/StorefrontPage';
import { SalesPage } from './pages/SalesPage';
import { OnlineOrdersPage } from './pages/OnlineOrdersPage';
import { LandingPage } from './pages/LandingPage';
import { DownloadPage } from './pages/DownloadPage';

const ProtectedRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading...</div>;
  if (user) return children;
  return <Navigate to={getSavedAccount()?.hasPinSet ? '/login' : '/welcome'} replace />;
};

export const App: React.FC = () => (
  <I18nProvider>
    <AuthProvider>
      <Routes>
        <Route path="/welcome" element={<LandingPage />} />
        <Route path="/download" element={<DownloadPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterShopPage />} />
        <Route path="/store/:tenantId" element={<StorefrontPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="pos" element={<PosPage />} />
          <Route path="sales" element={<SalesPage />} />
          <Route path="orders" element={<OnlineOrdersPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="purchases" element={<PurchasesPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="ai" element={<AiAssistantPage />} />
          <Route path="integrations" element={<IntegrationsPage />} />
          <Route path="super-admin" element={<SuperAdminPage />} />
          <Route path="branches" element={<BranchesPage />} />
          <Route path="employees" element={<EmployeesPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="audit-logs" element={<AuditLogsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  </I18nProvider>
);
