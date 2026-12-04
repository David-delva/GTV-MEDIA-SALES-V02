// =============================================================================
// GTV Media Sales — Routeur frontend (React Router v6)
// =============================================================================

import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';

const LoginPage        = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const VisitorLandingPage = lazy(() => import('./pages/VisitorLandingPage').then((m) => ({ default: m.VisitorLandingPage })));
const VisitorCampaignPage = lazy(() => import('./pages/VisitorCampaignPage').then((m) => ({ default: m.VisitorCampaignPage })));
const VisitorRequestTrackingPage = lazy(() => import('./pages/VisitorRequestTrackingPage').then((m) => ({ default: m.VisitorRequestTrackingPage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const ExecutiveDashboardPage = lazy(() => import('./pages/ExecutiveDashboardPage').then((m) => ({ default: m.ExecutiveDashboardPage })));
const CommercialDashboardPage = lazy(() => import('./pages/CommercialDashboardPage').then((m) => ({ default: m.CommercialDashboardPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then((m) => ({ default: m.BillingPage })));
const ClientPortalPage = lazy(() => import('./pages/ClientPortalPage').then((m) => ({ default: m.ClientPortalPage })));
const BusinessRecordsPage = lazy(() => import('./pages/BusinessRecordsPage').then((m) => ({ default: m.BusinessRecordsPage })));

function InvoicesRoute() {
  const role = useAuthStore((state) => state.user?.role);
  return role === 'VIEWER' ? <BusinessRecordsPage kind="invoices" /> : <BillingPage />;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return user?.role === 'ADMIN' ? <>{children}</> : <Navigate to={homeForRole(user?.role)} replace />;
}

function homeForRole(role?: string | null) {
  return role === 'ADMIN' ? '/admin' : role === 'VIEWER' ? '/direction' : role === 'COMMERCIAL' ? '/dashboard-commercial' : '/login';
}

function RequireRoles({ children, allowed }: { children: React.ReactNode; allowed: string[] }) {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return user && allowed.includes(user.role) ? <>{children}</> : <Navigate to={homeForRole(user?.role)} replace />;
}

function RoleLandingRedirect() {
  const { isAuthenticated, user } = useAuthStore();
  return <Navigate to={isAuthenticated ? homeForRole(user?.role) : '/login'} replace />;
}

const PageFallback = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="w-6 h-6 border-2 border-gtv-blue-light border-t-transparent rounded-full animate-spin" />
  </div>
);

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<VisitorLandingPage />} />
          <Route path="/campagne" element={<VisitorCampaignPage />} />
          <Route path="/demande/:token" element={<VisitorRequestTrackingPage />} />
          <Route path="/espace-client" element={<ClientPortalPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/admin" element={<RequireAdmin><AdminPage /></RequireAdmin>} />
          <Route path="/devis" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="quotes" /></RequireRoles>} />
          <Route path="/commandes" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="orders" /></RequireRoles>} />
          <Route path="/avoirs" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="creditNotes" /></RequireRoles>} />
          <Route path="/clients" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="clients" /></RequireRoles>} />
          <Route path="/catalogues" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="catalogues" /></RequireRoles>} />
          <Route path="/direction" element={<RequireRoles allowed={['ADMIN', 'VIEWER']}><ExecutiveDashboardPage /></RequireRoles>} />
          <Route path="/dashboard-commercial" element={<RequireRoles allowed={['COMMERCIAL']}><CommercialDashboardPage /></RequireRoles>} />
          <Route path="/facturation" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><InvoicesRoute /></RequireRoles>} />
          <Route path="*" element={<RoleLandingRedirect />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
