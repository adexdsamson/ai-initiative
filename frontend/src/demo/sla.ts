/**
 * Business-calendar SLA maths.
 *
 * The PRD requires reminder and overdue logic to run on a business-calendar
 * basis. A 6-hour SLA measured in wall-clock time would put a task assigned at
 * 4pm Friday overdue by 10pm Friday, before anyone is back at work.
 */

export const BUSINESS_CALENDAR = {
    timezone: 'Africa/Lagos',
    workingDays: [1, 2, 3, 4, 5], // Monday to Friday
    startHour: 8,
    endHour: 17,
    holidays: ['2026-10-01', '2026-12-25', '2026-12-26']
};

const isHoliday = (date: Date) => BUSINESS_CALENDAR.holidays.includes(date.toISOString().slice(0, 10));

const isWorkingDay = (date: Date) =>
    BUSINESS_CALENDAR.workingDays.includes(date.getDay()) && !isHoliday(date);

const startOfWorkday = (date: Date) => {
    const next = new Date(date);
    next.setHours(BUSINESS_CALENDAR.startHour, 0, 0, 0);
    return next;
};

/** Advances to the next instant that falls inside working hours. */
const normaliseToWorkingTime = (date: Date): Date => {
    const cursor = new Date(date);
    for (let guard = 0; guard < 400; guard += 1) {
        if (!isWorkingDay(cursor)) {
            cursor.setDate(cursor.getDate() + 1);
            cursor.setHours(BUSINESS_CALENDAR.startHour, 0, 0, 0);
            continue;
        }
        if (cursor.getHours() < BUSINESS_CALENDAR.startHour) return startOfWorkday(cursor);
        if (cursor.getHours() >= BUSINESS_CALENDAR.endHour) {
            cursor.setDate(cursor.getDate() + 1);
            cursor.setHours(BUSINESS_CALENDAR.startHour, 0, 0, 0);
            continue;
        }
        return cursor;
    }
    return cursor;
};

/** Adds business hours, skipping evenings, weekends and configured holidays. */
export const addBusinessHours = (from: Date, hours: number): Date => {
    let cursor = normaliseToWorkingTime(from);
    let remaining = hours;

    for (let guard = 0; guard < 500 && remaining > 0; guard += 1) {
        const endOfDay = new Date(cursor);
        endOfDay.setHours(BUSINESS_CALENDAR.endHour, 0, 0, 0);
        const availableToday = (endOfDay.getTime() - cursor.getTime()) / 3_600_000;

        if (remaining <= availableToday) {
            cursor = new Date(cursor.getTime() + remaining * 3_600_000);
            remaining = 0;
            break;
        }

        remaining -= availableToday;
        cursor = normaliseToWorkingTime(new Date(endOfDay.getTime() + 60_000));
    }

    return cursor;
};

export interface SlaState {
    label: string;
    tone: 'ok' | 'due' | 'overdue';
}

export const slaState = (dueAt: string, now: Date = new Date()): SlaState => {
    const due = new Date(dueAt);
    const diffHours = (due.getTime() - now.getTime()) / 3_600_000;

    if (diffHours < 0) {
        const overdueBy = Math.abs(Math.round(diffHours));
        return { label: `Overdue by ${overdueBy}h`, tone: 'overdue' };
    }
    if (diffHours < 6) return { label: `Due in ${Math.max(1, Math.round(diffHours))}h`, tone: 'due' };
    return { label: `Due ${due.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, tone: 'ok' };
};

export const formatDateTime = (iso: string): string =>
    new Date(iso).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
    });
