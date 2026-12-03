import { useEffect, useState } from 'react';
import { apiErrorMessage, getCaseTimeline } from '../../api/mosaic';
import type { CaseTimelineEvent, CaseTimelineEventKind } from '../../api/mosaicTypes';
import { Alert } from '../ui/Alert';
import { EmptyState, Skeleton } from '../ui';

const DOT_TONE: Record<CaseTimelineEventKind, string> = {
  created: 'bg-fg-subtle',
  submitted: 'bg-info',
  resubmitted: 'bg-info',
  assigned: 'bg-fg-subtle',
  reassigned: 'bg-fg-subtle',
  completed: 'bg-success',
  approved: 'bg-success',
  sent_back: 'bg-warn',
  reopened: 'bg-warn',
  suspended: 'bg-warn',
  resumed: 'bg-info',
  rejected: 'bg-danger',
  redirected: 'bg-info',
  admitted: 'bg-success',
  deprioritized: 'bg-warn',
  notification: 'bg-info',
  notification_failed: 'bg-danger',
};

const whenFormat = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function formatWhen(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : whenFormat.format(date);
}

/** On-screen cap for one changed value. Hover still shows the full detail. */
const DETAIL_PREVIEW_LIMIT = 140;

function previewLine(line: string): string {
  const flat = line.replace(/\s+/g, ' ').trim();
  if (flat.length <= DETAIL_PREVIEW_LIMIT) return flat;
  return `${flat.slice(0, DETAIL_PREVIEW_LIMIT).trimEnd()} (...)`;
}

function TimelineDetail({ detail }: { detail: string }) {
  const shown = detail.split('\n').map(previewLine).join('\n');
  const clipped = shown !== detail.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).join('\n');
  if (!clipped) {
    return <p className="mt-1 whitespace-pre-line break-words text-[12.5px] leading-data text-fg-muted">{shown}</p>;
  }
  return (
    <p className="group/detail relative mt-1 whitespace-pre-line break-words text-[12.5px] leading-data text-fg-muted">
      <span tabIndex={0} className="cursor-help rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-brand">
        {shown}
      </span>
      <span
        role="tooltip"
        className="invisible absolute left-0 top-full z-30 mt-1 max-h-60 w-[min(28rem,calc(100vw-4rem))] overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-surface p-3 text-[12px] leading-data text-fg shadow-e3 group-hover/detail:visible group-focus-within/detail:visible"
      >
        {detail}
      </span>
    </p>
  );
}

interface Loaded {
  /** What this result was fetched for, so a stale result is never shown for a newer request. */
  key: string;
  events: CaseTimelineEvent[];
  error: string;
}

/**
 * Plain-language history of a case, newest first: submissions, assignments, send-backs,
 * decisions. `refreshKey` should change whenever the case does, so the list is re-read
 * after the viewer acts on it.
 */
export function CaseTimeline({ caseId, refreshKey }: { caseId: string; refreshKey: string }) {
  const requestKey = `${caseId}:${refreshKey}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCaseTimeline(caseId)
      .then((events) => {
        if (!cancelled) setLoaded({ key: requestKey, events, error: '' });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({ key: requestKey, events: [], error: apiErrorMessage(err, 'Could not load the timeline') });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, requestKey]);

  // Keep showing the previous list while a refresh is in flight; only the first load shows a skeleton.
  if (!loaded) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    );
  }
  if (loaded.error) return <Alert tone="danger">{loaded.error}</Alert>;
  if (loaded.events.length === 0) {
    return <EmptyState title="No activity yet" hint="Activity appears here as the request moves." />;
  }

  return (
    <ol aria-label="Case timeline" className="relative space-y-0">
      {loaded.events.map((event, index) => {
        const when = formatWhen(event.at);
        const last = index === loaded.events.length - 1;
        return (
          <li key={event.key} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span aria-hidden className="absolute left-[5px] top-4 h-[calc(100%-1rem)] w-px bg-line" />}
            <span
              aria-hidden
              className={`relative mt-[5px] h-[11px] w-[11px] shrink-0 rounded-full ring-4 ring-surface ${DOT_TONE[event.kind] ?? 'bg-fg-subtle'}`}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium tracking-header text-fg">{event.title}</div>
              <div className="mt-0.5 text-[11.5px] text-fg-subtle">
                {[event.actor, when].filter(Boolean).join(' · ')}
              </div>
              {event.scope && <div className="mt-1 text-[12px] text-fg-muted">{event.scope}</div>}
              {event.detail && <TimelineDetail detail={event.detail} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
