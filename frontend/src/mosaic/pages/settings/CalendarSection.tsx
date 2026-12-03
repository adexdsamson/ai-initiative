import { useEffect, useMemo, useState } from 'react';
import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import {
  apiErrorMessage,
  getBusinessCalendar,
  isIntakeFrozen,
  putBusinessCalendar,
} from '../../../api/mosaic';
import type { BusinessCalendar } from '../../../api/mosaicTypes';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextInput, TextSelect } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Panel, PanelHeader } from '../../ui/Panel';
import { SaveBar } from '../../ui/SaveBar';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsEntityList, SettingsIntro, SettingsSummary } from './components/SettingsList';
import { cn } from '../../utils/cn';

const DAYS = [
  { n: 1, label: 'Mon' },
  { n: 2, label: 'Tue' },
  { n: 3, label: 'Wed' },
  { n: 4, label: 'Thu' },
  { n: 5, label: 'Fri' },
  { n: 6, label: 'Sat' },
  { n: 0, label: 'Sun' },
];

/** Mirrors SUPPORTED_TIMEZONES in backend/services/businessCalendar.js. */
const TIMEZONE_OPTIONS = [{ value: 'Africa/Lagos', label: 'Africa/Lagos (WAT, UTC+01:00)' }];
const DEFAULT_TIMEZONE = TIMEZONE_OPTIONS[0].value;

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

function formatDay(iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function CalendarSection() {
  const [cal, setCal] = useState<BusinessCalendar | null>(null);
  const [baseline, setBaseline] = useState('');
  const [hoursOpen, setHoursOpen] = useState(false);
  const [holiday, setHoliday] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getBusinessCalendar()
      .then((data) => {
        setCal(data);
        setBaseline(JSON.stringify(data));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load calendar')));
  }, []);

  const dirty = Boolean(cal) && JSON.stringify(cal) !== baseline;

  const save = async () => {
    if (!cal) return;
    setBusy(true);
    setError('');
    try {
      const saved = await putBusinessCalendar(cal, changeNote.trim());
      setCal(saved);
      setBaseline(JSON.stringify(saved));
      setChangeNote('');
      setMessage('Calendar saved');
    } catch (err) {
      setError(apiErrorMessage(err, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const workingDays = useMemo(() => cal?.workingDays || [], [cal?.workingDays]);
  const startHour = cal?.startHour ?? 8;
  const endHour = cal?.endHour ?? 17;
  const freezeFrom = cal?.freezeFrom || '';
  const freezeTo = cal?.freezeTo || '';
  const freezeActive = isIntakeFrozen(cal);
  const freezeIncomplete = Boolean(freezeFrom) !== Boolean(freezeTo);
  const freezeInverted = Boolean(freezeFrom && freezeTo && freezeFrom > freezeTo);

  const summary = useMemo(() => {
    const dayNames = DAYS.filter((d) => workingDays.includes(d.n)).map((d) => d.label);
    return [
      {
        label: 'Working days',
        value: dayNames.length ? dayNames.join(', ') : 'None selected',
      },
      { label: 'Working hours', value: `${hourLabel(startHour)} – ${hourLabel(endHour)}` },
      { label: 'Timezone', value: cal?.timezone || DEFAULT_TIMEZONE },
      {
        label: 'Reminder lead',
        value: `${cal?.reminderLeadHours ?? 2} hours before an SLA is due`,
      },
    ];
  }, [workingDays, startHour, endHour, cal?.timezone, cal?.reminderLeadHours]);

  if (!cal) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  const hoursInvalid = endHour <= startHour;

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Task SLAs are counted in working time. Hours outside the working window, non-working days and
        holidays do not count towards a due date. An intake freeze blocks new case submissions without
        stopping drafts or in-flight work.
      </SettingsIntro>

      <Panel>
        <PanelHeader
          title="Working time"
          action={
            <Button size="sm" onClick={() => setHoursOpen(true)}>
              Edit
            </Button>
          }
        />
        <div className="p-5">
          <SettingsSummary items={summary} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          title="Intake freeze"
          meta={
            freezeActive ? (
              <Chip tone="warn">Frozen now</Chip>
            ) : freezeFrom && freezeTo ? (
              <Chip tone="neutral">Scheduled</Chip>
            ) : undefined
          }
        />
        <div className="space-y-4 p-5">
          <p className="text-[13px] leading-relaxed text-fg-muted">
            Requesters cannot submit cases on these dates, inclusive, in the calendar timezone.
            They can still save drafts.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextInput
              label="From"
              type="date"
              value={freezeFrom}
              onChange={(e) => setCal({ ...cal, freezeFrom: e.target.value })}
            />
            <TextInput
              label="To"
              type="date"
              value={freezeTo}
              error={
                freezeInverted
                  ? 'End date must be on or after the start date.'
                  : freezeIncomplete
                    ? 'Set both dates, or clear both.'
                    : undefined
              }
              onChange={(e) => setCal({ ...cal, freezeTo: e.target.value })}
            />
          </div>
          {(freezeFrom || freezeTo) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-fg-muted">
                {freezeFrom && freezeTo && !freezeInverted
                  ? `${formatDay(freezeFrom)} – ${formatDay(freezeTo)}`
                  : 'Both dates are required to freeze intake.'}
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCal({ ...cal, freezeFrom: '', freezeTo: '' })}
              >
                Clear freeze
              </Button>
            </div>
          )}
        </div>
      </Panel>

      <SettingsEntityList
        title="Holidays"
        description="Dates excluded from SLA calculations."
        count={(cal.holidays || []).length}
        empty="No holidays — every working day counts towards SLAs."
      >
        {(cal.holidays || []).map((day) => (
          <div key={day} className="flex items-center justify-between px-5 py-3">
            <span className="flex items-center gap-2 font-mono text-[13px] text-fg">
              <CalendarOff className="h-3.5 w-3.5 text-fg-subtle" />
              {day}
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${day}`}
              onClick={() =>
                setCal({ ...cal, holidays: (cal.holidays || []).filter((h) => h !== day) })
              }
              className="text-danger hover:bg-danger/10 hover:text-danger"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </SettingsEntityList>

      <div className="flex items-start gap-2">
        <div className="w-[200px] shrink-0">
          <TextInput
            aria-label="Holiday date"
            type="date"
            value={holiday}
            onChange={(e) => setHoliday(e.target.value)}
          />
        </div>
        <Button
          icon={<Plus className="h-3.5 w-3.5" />}
          disabled={!holiday || (cal.holidays || []).includes(holiday)}
          onClick={() => {
            if (!holiday) return;
            setCal({
              ...cal,
              holidays: [...new Set([...(cal.holidays || []), holiday])].sort(),
            });
            setHoliday('');
          }}
        >
          Add holiday
        </Button>
      </div>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onReset={() => {
          setCal(JSON.parse(baseline) as BusinessCalendar);
          setChangeNote('');
        }}
        saveLabel="Save calendar"
        blocked={withChangeNoteBlock(
          dirty,
          changeNote,
          hoursInvalid
            ? 'The end hour must be later than the start hour.'
            : !workingDays.length
              ? 'Select at least one working day.'
              : freezeIncomplete
                ? 'Set both freeze dates, or clear both.'
                : freezeInverted
                  ? 'Freeze start must be on or before freeze end.'
                  : undefined,
        )}
      />

      <Modal
        open={hoursOpen}
        onClose={() => setHoursOpen(false)}
        title="Working time"
        eyebrow="Business calendar"
        description="Used to convert SLA hours into real due dates."
        footer={
          <Button variant="primary" onClick={() => setHoursOpen(false)}>
            Done
          </Button>
        }
      >
        <div className="space-y-5">
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-fg-muted">Working days</div>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((day) => {
                const on = workingDays.includes(day.n);
                return (
                  <button
                    key={day.n}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setCal({
                        ...cal,
                        workingDays: on
                          ? workingDays.filter((n) => n !== day.n)
                          : [...workingDays, day.n].sort((a, b) => a - b),
                      })
                    }
                    className={cn(
                      'h-9 w-12 rounded-lg border text-[12.5px] font-medium transition-colors',
                      on
                        ? 'border-brand/30 bg-brand-soft text-brand-ink'
                        : 'border-line-strong text-fg-muted hover:bg-raised hover:text-fg',
                    )}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <TextInput
              label="Start hour"
              type="number"
              min={0}
              max={23}
              mono
              value={startHour}
              onChange={(e) => setCal({ ...cal, startHour: Number(e.target.value) })}
            />
            <TextInput
              label="End hour"
              type="number"
              min={1}
              max={24}
              mono
              value={endHour}
              error={hoursInvalid ? 'Must be later than the start hour.' : undefined}
              onChange={(e) => setCal({ ...cal, endHour: Number(e.target.value) })}
            />
          </div>

          <TextSelect
            label="Timezone"
            value={cal.timezone || DEFAULT_TIMEZONE}
            hint="Working hours, holidays and SLA due times are all interpreted in this timezone."
            onChange={(e) => setCal({ ...cal, timezone: e.target.value })}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
            {cal.timezone && !TIMEZONE_OPTIONS.some((tz) => tz.value === cal.timezone) && (
              <option value={cal.timezone} disabled>
                {cal.timezone} (not supported, pick a listed timezone)
              </option>
            )}
          </TextSelect>

          <TextInput
            label="Reminder lead (hours)"
            type="number"
            step="0.5"
            min={0.5}
            max={48}
            mono
            value={cal.reminderLeadHours ?? 2}
            hint="How far ahead of a due time the reminder notification is sent."
            onChange={(e) => setCal({ ...cal, reminderLeadHours: Number(e.target.value) })}
          />
        </div>
      </Modal>
    </div>
  );
}
