import type { ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  Login,
  AdLogin,
  Register,
  VerifyOtp,
  ForgotPassword,
  ResetPassword,
  Profile,
  OnboardingPage,
  InvitesPage,
  Help,
  AuditTrail,
} from './pages';
import { AuthProvider, useAuth } from './context/AuthContext';
import { InitiativeDraftProvider } from './context/InitiativeDraftContext';
import { RuleDraftProvider } from './context/RuleDraftContext';
import { ThemeProvider } from './context/ThemeContext';
import { isEmailPasswordLoginEnabled } from './config/env';
import { MosaicAppShell } from './mosaic/layout/AppShell';
import MyRequestsPage, { RoleHomeRedirect } from './mosaic/pages/MyRequestsPage';
import IntakePage from './mosaic/pages/IntakePage';
import CaseDetailPage from './mosaic/pages/CaseDetailPage';
import WorkQueuePage from './mosaic/pages/WorkQueuePage';
import CioDeskPage from './mosaic/pages/CioDeskPage';
import PortfolioPage from './mosaic/pages/PortfolioPage';
import AllRequestsPage from './mosaic/pages/AllRequestsPage';
import AdmittedRequestsPage from './mosaic/pages/AdmittedRequestsPage';
import NotificationsPage from './mosaic/pages/NotificationsPage';
import MosaicAdminPage from './mosaic/pages/MosaicAdminPage';
import { SettingsLayout } from './mosaic/pages/settings/SettingsLayout';
import {
  UsersSettingsSection,
  RolesSettingsSection,
} from './mosaic/pages/settings/PeopleOrgSections';
import RoutingListsSection from './mosaic/pages/settings/RoutingListsSection';
import IntakeFieldsSection from './mosaic/pages/settings/IntakeFieldsSection';
import TasksSlaSection from './mosaic/pages/settings/TasksSlaSection';
import ScoringSection from './mosaic/pages/settings/ScoringSection';
import Gate1Section from './mosaic/pages/settings/Gate1Section';
import CalendarSection from './mosaic/pages/settings/CalendarSection';
import NotificationsSection from './mosaic/pages/settings/NotificationsSection';
import RetentionSection from './mosaic/pages/settings/RetentionSection';
import PlatformHealthSection from './mosaic/pages/settings/PlatformHealthSection';
import {
  canDecide,
  canManageMosaicAdmin,
  canSeeAdmittedQueue,
  canSeeAllRequests,
  canSeePortfolio,
  canSeeQueue,
  canSubmitCases,
} from './mosaic/roleHome';
import { persistPostAuthRedirect, resolvePostAuthPath } from './utils/authRedirect';

const ProtectedRoute = () => {
  const { isAuthenticated, isLoading, needsOnboarding } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas text-fg-muted">Loading…</div>
    );
  }

  if (!isAuthenticated) {
    persistPostAuthRedirect(location);
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (needsOnboarding && location.pathname !== '/setup') {
    return <Navigate to="/setup" replace />;
  }

  return <Outlet />;
};

const PublicAuthRoute = () => {
  const { isAuthenticated, isLoading, needsOnboarding } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas text-fg-muted">Loading…</div>
    );
  }

  if (isAuthenticated) {
    return (
      <Navigate
        to={needsOnboarding ? '/setup' : resolvePostAuthPath(location.state, '/')}
        replace
      />
    );
  }

  return <Outlet />;
};

const EmailPasswordAuthRoute = () => {
  if (!isEmailPasswordLoginEnabled) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
};

function CapabilityRoute({
  allow,
  children,
}: {
  allow: boolean;
  children: ReactNode;
}) {
  if (!allow) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <InitiativeDraftProvider>
        <RuleDraftProvider>
          <Router>
          <Routes>
                {/* Demo prototype quarantined — use product routes. Restore DemoApp import if needed for stakeholder walkthroughs. */}
                <Route path="/v2-preview" element={<Navigate to="/" replace />} />

            <Route element={<PublicAuthRoute />}>
              <Route path="/login" element={<AdLogin />} />
              <Route path="/login/ad" element={<Navigate to="/login" replace />} />
              <Route element={<EmailPasswordAuthRoute />}>
                <Route path="/login/email" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/verify" element={<VerifyOtp />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
              </Route>
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route path="/setup" element={<OnboardingPage />} />

                  <Route element={<MosaicAppShell />}>
                    <Route path="/" element={<RoleHomeRedirect />} />
                    <Route path="/requests" element={<MyRequestsPage />} />
                    <Route
                      path="/intake"
                      element={
                        <CapabilityGate cap="submit">
                          <IntakePage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/intake/:draftId"
                      element={
                        <CapabilityGate cap="submit">
                          <IntakePage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/admin/intake-preview"
                      element={
                        <CapabilityGate cap="admin">
                          <IntakePage preview />
                        </CapabilityGate>
                      }
                    />
                    <Route path="/cases/:id" element={<CaseDetailPage />} />
                    <Route
                      path="/queue"
                      element={
                        <CapabilityGate cap="queue">
                          <WorkQueuePage />
                        </CapabilityGate>
                      }
                    />
                    <Route path="/work-queue" element={<Navigate to="/queue" replace />} />
                    <Route
                      path="/cio"
                      element={
                        <CapabilityGate cap="cio">
                          <CioDeskPage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/all-requests"
                      element={
                        <CapabilityGate cap="allRequests">
                          <AllRequestsPage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/portfolio"
                      element={
                        <CapabilityGate cap="portfolio">
                          <PortfolioPage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/admitted"
                      element={
                        <CapabilityGate cap="admitted">
                          <AdmittedRequestsPage />
                        </CapabilityGate>
                      }
                    />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route
                      path="/admin/mosaic"
                      element={
                        <CapabilityGate cap="admin">
                          <MosaicAdminPage />
                        </CapabilityGate>
                      }
                    />
                    <Route
                      path="/admin/settings"
                      element={
                        <CapabilityGate cap="admin">
                          <SettingsLayout />
                        </CapabilityGate>
                      }
                    >
                      <Route index element={<Navigate to="users" replace />} />
                      <Route path="users" element={<UsersSettingsSection />} />
                      <Route path="roles" element={<RolesSettingsSection />} />
                      <Route path="lists" element={<RoutingListsSection />} />
                      <Route path="intake" element={<IntakeFieldsSection />} />
                      <Route path="tasks" element={<TasksSlaSection />} />
                      <Route path="scoring" element={<ScoringSection />} />
                      <Route path="gate1" element={<Gate1Section />} />
                      <Route path="calendar" element={<CalendarSection />} />
                      <Route path="notifications" element={<NotificationsSection />} />
                      <Route path="retention" element={<RetentionSection />} />
                      <Route path="health" element={<PlatformHealthSection />} />
                      <Route path="organization" element={<Navigate to="/admin/settings/users" replace />} />
                      <Route path="workflow" element={<Navigate to="/admin/settings/users" replace />} />
                    </Route>
                    <Route path="/admin/organization" element={<Navigate to="/admin/settings/users" replace />} />

                <Route path="/rules" element={<Navigate to="/admin/settings" replace />} />
                <Route path="/rules/new" element={<Navigate to="/admin/settings" replace />} />
                <Route path="/scoring-policy" element={<Navigate to="/admin/settings/scoring" replace />} />
                    <Route
                      path="/invites"
                      element={
                        <CapabilityGate cap="admin">
                          <InvitesPage />
                        </CapabilityGate>
                      }
                    />
                <Route path="/help" element={<Help />} />
                <Route path="/profile" element={<Profile />} />
                <Route
                  path="/admin/audit-trail"
                  element={
                    <CapabilityGate cap="admin">
                      <AuditTrail />
                    </CapabilityGate>
                  }
                />

                    {/* v1 product routes removed from nav — soft redirects */}
                    <Route path="/analyze" element={<Navigate to="/requests" replace />} />
                    <Route path="/projects/:id" element={<Navigate to="/requests" replace />} />
                    <Route path="/dashboard" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </Router>
        </RuleDraftProvider>
        </InitiativeDraftProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function CapabilityGate({
  cap,
  children,
}: {
  cap: 'submit' | 'queue' | 'cio' | 'portfolio' | 'admitted' | 'allRequests' | 'admin';
  children: ReactNode;
}) {
  const { activeOrganization } = useAuth();
  const allow =
    cap === 'submit'
      ? canSubmitCases(activeOrganization)
      : cap === 'queue'
        ? canSeeQueue(activeOrganization)
        : cap === 'cio'
          ? canDecide(activeOrganization)
          : cap === 'portfolio'
            ? canSeePortfolio(activeOrganization)
            : cap === 'admitted'
              ? canSeeAdmittedQueue(activeOrganization)
              : cap === 'allRequests'
                ? canSeeAllRequests(activeOrganization)
                : canManageMosaicAdmin(activeOrganization);
  return <CapabilityRoute allow={allow}>{children}</CapabilityRoute>;
}

export default App;
