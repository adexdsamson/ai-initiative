import type { AnalyticsFilters } from '../../api/mosaicTypes';

function toIsoDateStart(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())).toISOString();
}

function toIsoDateEnd(date: Date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999),
  ).toISOString();
}

/** Rolling window the analytics API applies when dates are left empty. */
export function derivePeriodWindow(period: AnalyticsFilters['period']) {
  const today = new Date();
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const start = new Date(end);

  if (period === 'year') {
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    start.setUTCDate(start.getUTCDate() + 1);
  } else if (period === 'quarter') {
    start.setUTCMonth(start.getUTCMonth() - 3);
    start.setUTCDate(start.getUTCDate() + 1);
  } else {
    start.setUTCMonth(start.getUTCMonth() - 1);
    start.setUTCDate(start.getUTCDate() + 1);
  }

  return {
    from: toIsoDateStart(start),
    to: toIsoDateEnd(end),
  };
}

export function defaultAnalyticsFilters(mine?: boolean, options?: { dated?: boolean }): AnalyticsFilters {
  const dated = options?.dated !== false;
  const range = dated ? derivePeriodWindow('month') : null;
  return {
    period: 'month',
    ...(range ? { from: range.from, to: range.to } : {}),
    ...(mine ? { mine: true } : {}),
  };
}
