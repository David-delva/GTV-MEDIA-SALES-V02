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
const CommercialMessagesPage = lazy(() => import('./pages/CommercialMessagesPage').then((m) => ({ default: m.CommercialMessagesPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then((m) => ({ default: m.BillingPage })));
const ClientPortalPage = lazy(() => import('./pages/ClientPortalPage').then((m) => ({ default: m.ClientPortalPage })));
const BusinessRecordsPage = lazy(() => import('./pages/BusinessRecordsPage').then((m) => ({ default: m.BusinessRecordsPage })));
const SalesDashboardPage = lazy(() => import('./pages/sales/SalesDashboardPage').then((m) => ({ default: m.SalesDashboardPage })));
const SalesDocumentsPage = lazy(() => import('./pages/sales/SalesDocumentsPage').then((m) => ({ default: m.SalesDocumentsPage })));
const SalesDocumentEditorPage = lazy(() => import('./pages/sales/SalesDocumentEditorPage').then((m) => ({ default: m.SalesDocumentEditorPage })));
const SalesClientsPage = lazy(() => import('./pages/sales/SalesClientsPage').then((m) => ({ default: m.SalesClientsPage })));
const SalesCataloguePage = lazy(() => import('./pages/sales/SalesCataloguePage').then((m) => ({ default: m.SalesCataloguePage })));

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
          <Route path="/ventes" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDashboardPage /></RequireRoles>} />
          <Route path="/ventes/devis" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDocumentsPage type="DEVIS" /></RequireRoles>} />
          <Route path="/ventes/commandes" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDocumentsPage type="BON_COMMANDE" /></RequireRoles>} />
          <Route path="/ventes/factures" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDocumentsPage type="FACTURE" /></RequireRoles>} />
          <Route path="/ventes/avoirs" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDocumentsPage type="AVOIR" /></RequireRoles>} />
          <Route path="/ventes/clients" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesClientsPage /></RequireRoles>} />
          <Route path="/ventes/catalogue" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesCataloguePage /></RequireRoles>} />
          <Route path="/ventes/documents/nouveau/:type" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL']}><SalesDocumentEditorPage /></RequireRoles>} />
          <Route path="/ventes/documents/:id" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><SalesDocumentEditorPage /></RequireRoles>} />
          <Route path="/devis" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="quotes" /></RequireRoles>} />
          <Route path="/commandes" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="orders" /></RequireRoles>} />
          <Route path="/avoirs" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="creditNotes" /></RequireRoles>} />
          <Route path="/clients" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="clients" /></RequireRoles>} />
          <Route path="/catalogues" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><BusinessRecordsPage kind="catalogues" /></RequireRoles>} />
          <Route path="/direction" element={<RequireRoles allowed={['ADMIN', 'VIEWER']}><ExecutiveDashboardPage /></RequireRoles>} />
          <Route path="/dashboard-commercial" element={<RequireRoles allowed={['COMMERCIAL']}><CommercialDashboardPage /></RequireRoles>} />
          <Route path="/messagerie" element={<RequireRoles allowed={['COMMERCIAL']}><CommercialMessagesPage /></RequireRoles>} />
          <Route path="/facturation" element={<RequireRoles allowed={['ADMIN', 'COMMERCIAL', 'VIEWER']}><InvoicesRoute /></RequireRoles>} />
          <Route path="*" element={<RoleLandingRedirect />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
