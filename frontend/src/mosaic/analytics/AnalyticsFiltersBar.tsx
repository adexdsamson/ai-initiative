import type { AnalyticsFilters } from '../../api/mosaicTypes';
import type { FilterOption } from '../utils/filterOptions';
import { derivePeriodWindow } from './analyticsPeriod';

const BANDS = ['R1', 'R2', 'P1', 'P2', 'P3', 'P4'];
const STATUSES = [
  '',
  'Resubmission',
  'Solution Clearance',
  'Gate 1 Validation',
  'Gate 2 Assessment',
  'Gate 2 Validation',
  'CIO Review',
  'Approved',
  'Admitted',
  'Deprioritized',
  'Rejected',
  'Redirected',
];
type Props = {
  variant?: 'portfolio' | 'requests' | 'queue';
  value: AnalyticsFilters;
  onChange: (next: AnalyticsFilters) => void;
  /** Options for the Group/Division, project type and platform selects. */
  divisions?: FilterOption[];
  projectTypes?: FilterOption[];
  platforms?: FilterOption[];
  compact?: boolean;
};

function OptionField({
  label,
  value,
  options,
  onChange,
  wrapperClass,
  fieldClass,
}: {
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  wrapperClass: string;
  fieldClass: string;
}) {
  // A value chosen earlier that is not in the list (e.g. while the lists load) must still show.
  const known = !value || options.some((option) => option.value === value);
  return (
    <label className={wrapperClass}>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</span>
      <select className={fieldClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {!known && <option value={value}>{value}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AnalyticsFiltersBar({
  variant,
  value,
  onChange,
  divisions = [],
  projectTypes = [],
  platforms = [],
  compact = false,
}: Props) {
  const set = <K extends keyof AnalyticsFilters>(key: K, v: AnalyticsFilters[K]) => {
    onChange({ ...value, [key]: v || undefined });
  };

  const applyPeriod = (period: AnalyticsFilters['period']) => {
    const nextPeriod = period || 'month';
    const range = derivePeriodWindow(nextPeriod);
    onChange({
      ...value,
      period: nextPeriod,
      from: range.from,
      to: range.to,
    });
  };

  const isRequests = variant === 'requests';
  const fieldClass = 'rounded-lg border border-line bg-raised px-2.5 py-1.5 text-[12px] text-fg outline-none focus:border-brand w-full';

  if (isRequests) {
    return (
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">From</span>
          <input
            type="date"
            className={fieldClass}
            value={value.from?.slice(0, 10) || ''}
            onChange={(e) => set('from', e.target.value ? `${e.target.value}T00:00:00.000Z` : undefined)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">To</span>
          <input
            type="date"
            className={fieldClass}
            value={value.to?.slice(0, 10) || ''}
            onChange={(e) => set('to', e.target.value ? `${e.target.value}T23:59:59.999Z` : undefined)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Period</span>
          <select
            className={fieldClass}
            value={value.period || 'month'}
            onChange={(e) => applyPeriod(e.target.value as AnalyticsFilters['period'])}
          >
            <option value="month">Monthly</option>
            <option value="quarter">Quarterly</option>
            <option value="year">Yearly</option>
          </select>
        </label>
        <OptionField
          label="Group / Division"
          value={value.groupDivision || ''}
          options={divisions}
          onChange={(v) => set('groupDivision', v)}
          wrapperClass="flex flex-col gap-1.5"
          fieldClass={fieldClass}
        />
        <OptionField
          label="Project type"
          value={value.projectType || ''}
          options={projectTypes}
          onChange={(v) => set('projectType', v)}
          wrapperClass="flex flex-col gap-1.5"
          fieldClass={fieldClass}
        />
        <OptionField
          label="Platform"
          value={value.platform || ''}
          options={platforms}
          onChange={(v) => set('platform', v)}
          wrapperClass="flex flex-col gap-1.5"
          fieldClass={fieldClass}
        />
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Band</span>
          <select
            className={fieldClass}
            value={value.band || ''}
            onChange={(e) => set('band', e.target.value || undefined)}
          >
            <option value="">All</option>
            {BANDS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Status</span>
          <select
            className={fieldClass}
            value={value.status || ''}
            onChange={(e) => set('status', e.target.value || undefined)}
          >
            {STATUSES.map((s) => (
              <option key={s || 'all'} value={s}>{s || 'All'}</option>
            ))}
          </select>
        </label>
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-end gap-2 ${compact ? '' : 'mb-4'}`}>
      <label className="grid gap-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">From</span>
        <input
          type="date"
          className={fieldClass}
          value={value.from?.slice(0, 10) || ''}
          onChange={(e) => set('from', e.target.value ? `${e.target.value}T00:00:00.000Z` : undefined)}
        />
      </label>
      <label className="grid gap-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">To</span>
        <input
          type="date"
          className={fieldClass}
          value={value.to?.slice(0, 10) || ''}
          onChange={(e) => set('to', e.target.value ? `${e.target.value}T23:59:59.999Z` : undefined)}
        />
      </label>
      <label className="grid gap-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Period</span>
        <select
          className={fieldClass}
          value={value.period || 'month'}
          onChange={(e) => applyPeriod(e.target.value as AnalyticsFilters['period'])}
        >
          <option value="month">Monthly</option>
          <option value="quarter">Quarterly</option>
          <option value="year">Yearly</option>
        </select>
      </label>
      {!compact && (
        <>
          <OptionField
            label="Group / Division"
            value={value.groupDivision || ''}
            options={divisions}
            onChange={(v) => set('groupDivision', v)}
            wrapperClass="grid gap-0.5"
            fieldClass={fieldClass}
          />
          <OptionField
            label="Project type"
            value={value.projectType || ''}
            options={projectTypes}
            onChange={(v) => set('projectType', v)}
            wrapperClass="grid gap-0.5"
            fieldClass={fieldClass}
          />
          <OptionField
            label="Platform"
            value={value.platform || ''}
            options={platforms}
            onChange={(v) => set('platform', v)}
            wrapperClass="grid gap-0.5"
            fieldClass={fieldClass}
          />
          <label className="grid gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Band</span>
            <select
              className={fieldClass}
              value={value.band || ''}
              onChange={(e) => set('band', e.target.value || undefined)}
            >
              <option value="">All</option>
              {BANDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">Status</span>
            <select
              className={fieldClass}
              value={value.status || ''}
              onChange={(e) => set('status', e.target.value || undefined)}
            >
              {STATUSES.map((s) => (
                <option key={s || 'all'} value={s}>
                  {s || 'All'}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}