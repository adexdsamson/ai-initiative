import type { AnalyticsKpis } from '../../api/mosaicTypes';
import { formatNumber } from '../../design-system/tokens';
import { CardTexture } from '../ui/Texture';

function Card({
  label,
  value,
  hint,
  labelClass,
}: {
  label: string;
  value: string;
  hint?: string;
  labelClass?: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-surface px-3.5 py-3 shadow-e1">
      <CardTexture />
      <div className="relative">
        <div
          className={`text-[10.5px] font-medium uppercase tracking-caps ${labelClass || 'text-fg-subtle'}`}
        >
          {label}
        </div>
        <div className="mt-1 font-mono text-[18px] font-semibold leading-metric tnum text-fg">
          {value}
        </div>
        {hint ? <div className="mt-0.5 text-[11px] text-fg-muted">{hint}</div> : null}
      </div>
    </div>
  );
}

export function KpiCards({
  kpis,
  variant = 'full',
}: {
  kpis: AnalyticsKpis;
  variant?: 'full' | 'queue' | 'requests' | 'portfolio';
}) {
  const isRequests = variant === 'requests';
  const isQueue = variant === 'queue';
  const lblClass = isRequests || isQueue ? 'text-brand-ink dark:text-brand' : 'text-fg-subtle';

  if (isRequests || isQueue) {
    return (
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Total Submissions" value={formatNumber(kpis.totalReceived)} labelClass={lblClass} />
        <Card label="Approved" value={formatNumber(kpis.totalApproved)} labelClass={lblClass} />
        <Card label="Rejected" value={formatNumber(kpis.totalRejected || 0)} labelClass={lblClass} />
        <Card label="Open tasks" value={formatNumber(kpis.openTasks)} labelClass={lblClass} />
      </div>
    );
  }

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
      <Card label="Total Submissions" value={formatNumber(kpis.totalReceived)} labelClass={lblClass} />
      <Card label="Admitted" value={formatNumber(kpis.totalAdmitted || 0)} labelClass={lblClass} />
      <Card label="Approved" value={formatNumber(kpis.totalApproved)} labelClass={lblClass} />
      <Card label="Rejected" value={formatNumber(kpis.totalRejected || 0)} labelClass={lblClass} />
      <Card label="Open tasks" value={formatNumber(kpis.openTasks)} labelClass={lblClass} />
      <Card label="Overdue tasks" value={formatNumber(kpis.overdueTasks)} labelClass={lblClass} />
      <Card
        label="Avg priority"
        value={kpis.avgPriorityScore != null ? formatNumber(kpis.avgPriorityScore, 2) : '—'}
        labelClass={lblClass}
      />
    </div>
  );
}
