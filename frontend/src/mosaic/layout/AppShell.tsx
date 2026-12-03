import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  ClipboardList,
  FileStack,
  Files,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Moon,
  Scale,
  Settings2,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { SwitchToVersion1Button } from '../auth/AuthContent';
import { getUnreadNotificationCount, NOTIFICATIONS_CHANGED_EVENT } from '../../api/notifications';
import { getUserDisplayName, getUserInitials } from '../../utils/userDisplay';
import { formatSidebarRoleLabel } from '../../utils/access';
import {
  canDecide,
  canSeeAllRequests,
  canManageMosaicAdmin,
  canSeeAuditTrail,
  canSeeAdmittedQueue,
  canSeePortfolio,
  canSeeQueue,
  canSubmitCases,
} from '../roleHome';
import { cn } from '../utils/cn';
import { Button } from '../ui/Button';
import { CanvasTexture, Grain } from '../ui/Texture';

function LogoMark() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
      <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-brand-fg shadow-e2">
        <LayoutDashboard className="h-4 w-4" strokeWidth={2.5} />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold tracking-header text-fg">Mosaic</div>
        <div className="font-mono text-[10px] leading-data text-fg-subtle">Prioritization</div>
        <div className="font-mono text-[10px] font-semibold leading-snug text-brand-ink">Non-AI initiatives (version 2)</div>
      </div>
    </Link>
  );
}

export function MosaicAppShell() {
  const {
    user,
    logout,
    activeOrganization,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  const isSuperAdmin = user?.isSuperAdmin === true;
  const displayName = getUserDisplayName(user, 'User');
  const initials = getUserInitials(user, 'U');
  const roleBadge = formatSidebarRoleLabel(activeOrganization);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const count = await getUnreadNotificationCount();
        if (!cancelled) setUnread(count);
      } catch {
        /* ignore poll errors */
      }
    };
    poll();
    const id = window.setInterval(poll, 30_000);
    const onChanged = () => {
      void poll();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    };
  }, [activeOrganization?._id]);

  const navItems = useMemo(() => {
    const items: { to: string; label: string; icon: typeof Inbox; end?: boolean }[] = [];
    if (canSubmitCases(activeOrganization) || !canSeeQueue(activeOrganization)) {
      items.push({ to: '/requests', label: 'My requests', icon: Inbox });
    }
    if (canSubmitCases(activeOrganization)) {
      items.push({ to: '/intake', label: 'New intake', icon: FileStack });
    }
    if (canSeeQueue(activeOrganization)) {
      items.push({ to: '/queue', label: 'Work queue', icon: ClipboardList });
    }
    if (canDecide(activeOrganization)) {
      items.push({ to: '/cio', label: 'CIO desk', icon: Briefcase });
    }
    if (canSeeAllRequests(activeOrganization)) {
      items.push({ to: '/all-requests', label: 'All requests', icon: Files });
    }
    if (canSeePortfolio(activeOrganization)) {
      items.push({ to: '/portfolio', label: 'Portfolio', icon: LayoutDashboard });
    }
    if (canSeeAdmittedQueue(activeOrganization)) {
      items.push({ to: '/admitted', label: 'Admitted requests', icon: ListChecks });
    }
    items.push({ to: '/notifications', label: 'Notifications', icon: Bell });
    items.push({ to: '/help', label: 'Help', icon: HelpCircle });
    if (canManageMosaicAdmin(activeOrganization)) {
      items.push({ to: '/invites', label: 'Invites', icon: Mail });
      items.push({ to: '/admin/settings', label: 'Settings', icon: Settings2 });
    }
    if (canSeeAuditTrail(activeOrganization)) {
      items.push({ to: '/admin/audit-trail', label: 'Audit trail', icon: Scale });
    }
    return items;
  }, [activeOrganization]);

  return (
    // No background colour here: `body` already paints `--canvas`, and the
    // CanvasTexture layer sits between the two at a negative z-index. A
    // background on this element would hide it.
    <div className="flex min-h-screen text-fg">
      <CanvasTexture />

      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-overlay bg-fg/30 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-header flex w-sidebar shrink-0 flex-col overflow-hidden border-r border-line bg-surface/60 px-3 py-4 backdrop-blur-glass transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <Grain className="opacity-[0.03] dark:opacity-[0.06]" />
        <div className="relative mb-5 flex items-center justify-between">
          <LogoMark />
          <button
            type="button"
            className="rounded-xl p-2 text-fg-muted lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <nav className="relative flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium tracking-header transition-[background-color,color,box-shadow] duration-150 ease-premium',
                  // Accent rail on the active item: reads as position in the nav
                  // without needing the fill to be any heavier than brand-soft.
                  'before:absolute before:left-0 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-brand before:transition-opacity before:duration-150',
                  isActive
                    ? 'bg-brand-soft text-brand-ink shadow-e1 before:opacity-100'
                    : 'text-fg-muted before:opacity-0 hover:bg-raised hover:text-fg',
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" strokeWidth={2} />
              {item.label}
              {item.to === '/notifications' && unread > 0 && (
                <span className="ml-auto rounded-full bg-danger px-1.5 py-0.5 font-mono text-[10px] leading-[15px] tnum text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="relative mt-auto space-y-2 border-t border-line px-2 pt-3">
          <SwitchToVersion1Button
            className="w-full justify-start"
            onClick={() => setMobileOpen(false)}
          />
          <Link
            to="/profile"
            className="flex items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-raised"
            onClick={() => setMobileOpen(false)}
          >
            <div className="grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand-ink ring-1 ring-brand/25">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-medium text-fg">{displayName}</div>
              <div className="flex min-w-0 items-center gap-1">
                <div className="truncate text-[10.5px] text-fg-subtle" title={roleBadge.title}>
                  {roleBadge.label}
                </div>
                {isSuperAdmin ? (
                  <span className="shrink-0 rounded-md bg-brand-soft px-1 py-px text-[9px] font-semibold leading-none text-brand-ink ring-1 ring-brand/20">
                    Superadmin
                  </span>
                ) : null}
              </div>
            </div>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            icon={<LogOut className="h-4 w-4" />}
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass relative sticky top-0 z-header flex h-topbar items-center gap-2.5 overflow-hidden border-b border-line px-4 lg:px-6">
          <Grain className="opacity-[0.02] dark:opacity-[0.045]" />
          <button
            type="button"
            className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-fg-muted transition-colors duration-150 ease-premium hover:text-fg lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium tracking-header text-fg">
              {activeOrganization?.name || 'Mosaic'}
            </div>
            <div className="truncate font-mono text-[10px] uppercase leading-data tracking-caps text-fg-subtle">
              Case prioritization workspace
            </div>
          </div>
          <Link
            to="/notifications"
            className="relative inline-flex h-control w-control shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-fg-muted transition-colors duration-150 ease-premium hover:border-line-strong hover:text-fg"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          >
            <Bell className="h-4 w-4" strokeWidth={2} />
            {unread > 0 && (
              <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-danger ring-2 ring-surface" />
            )}
          </Link>
          <button
            type="button"
            className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-fg-muted transition-colors duration-150 ease-premium hover:border-line-strong hover:text-fg"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? (
              <Moon className="h-4 w-4" strokeWidth={2} />
            ) : (
              <Sun className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </header>

        <main className="min-w-0 flex-1 px-4 pb-28 pt-6 lg:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
