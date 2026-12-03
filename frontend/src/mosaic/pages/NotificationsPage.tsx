import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications';
import { BellRing, Check, Inbox } from 'lucide-react';
import { apiErrorMessage } from '../../api/mosaic';
import type { AppNotification } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/Button';
import { Alert, EmptyState, Page, PageBanner, Skeleton } from '../ui';
import { Panel } from '../ui/Panel';

function humanizeTaskType(taskType?: string) {
  if (!taskType) return '';
  return taskType
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

function primaryLabel(n: AppNotification) {
  return (n.caseTitle || n.title || n.caseId || 'Notification').trim();
}

function secondaryLabel(n: AppNotification) {
  const task = humanizeTaskType(n.taskType);
  if (task) return task;
  if (n.type?.startsWith('TASK_')) {
    const fromTitle = n.title?.match(/^Task:\s*(.+?)\s*—/i)?.[1];
    if (fromTitle) return fromTitle;
  }
  return '';
}

export default function NotificationsPage() {
  const { activeOrganization } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);

  const organizationId = activeOrganization?._id;

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError('');
      try {
        const [list, count] = await Promise.all([
          listNotifications({ unread: 1, limit: 50 }),
          getUnreadNotificationCount(),
        ]);
        if (cancelled) return;
        setItems(list);
        setUnread(count);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load notifications'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const openNotification = async (n: AppNotification) => {
    try {
      if (!n.readAt) {
        await markNotificationRead(n._id);
      }
      setItems((prev) => prev.filter((item) => item._id !== n._id));
      setUnread((count) => Math.max(0, count - (n.readAt ? 0 : 1)));
      if (n.caseId) {
        navigate(`/cases/${n.caseId}${n.task ? `?task=${n.task}` : ''}`, {
          state: { returnTo: '/notifications' },
        });
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to mark notification as read'));
    }
  };

  return (
    <Page>
      <PageBanner
        eyebrow="Inbox"
        title="Notifications"
        description="Task assignments, gate outcomes and decisions on the cases you touch. Opening one marks it read and takes you straight to the case."
        icon={<Inbox className="h-4 w-4" strokeWidth={2} />}
        art="inbox"
        stats={
          loading
            ? undefined
            : [{ label: 'Unread', value: unread, tone: unread > 0 ? 'warn' : 'default' }]
        }
        action={
          unread > 0 ? (
            <Button
              size="sm"
              icon={<Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
              onClick={async () => {
                await markAllNotificationsRead();
                setItems([]);
                setUnread(0);
              }}
            >
              Mark all read
            </Button>
          ) : undefined
        }
      />

      {error && <Alert onDismiss={() => setError('')}>{error}</Alert>}

      <Panel className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="You're all caught up"
            hint="New case and task updates land here as soon as they happen."
            icon={<BellRing className="h-5 w-5" strokeWidth={2} />}
          />
        ) : (
          <div className="divide-y divide-line">
            {items.map((n) => {
              const secondary = secondaryLabel(n);
              return (
                <button
                  key={n._id}
                  type="button"
                  // Unread is carried by the leading accent rail, not a row
                  // fill: a tint would have to be given up on hover, which is
                  // exactly when it is most useful to still see it.
                  className="group relative flex w-full flex-col gap-1 py-3.5 pl-5 pr-4 text-left transition-colors duration-150 ease-premium before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-brand hover:bg-raised/70"
                  onClick={() => openNotification(n)}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="text-[13px] font-semibold tracking-header text-fg">
                      {primaryLabel(n)}
                    </span>
                    <span className="font-mono text-[10.5px] leading-data text-fg-subtle">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {secondary && (
                    <span className="text-[11.5px] font-medium uppercase tracking-caps text-fg-muted">
                      {secondary}
                    </span>
                  )}
                  {n.body && (
                    <p className="text-[12.5px] leading-relaxed text-fg-muted">{n.body}</p>
                  )}
                  {n.caseId && (
                    <span className="mt-0.5 font-mono text-[11px] text-brand-ink dark:text-brand">
                      Open {n.caseId} →
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Panel>
    </Page>
  );
}
