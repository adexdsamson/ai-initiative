import { useEffect, useRef, useState } from 'react';
import { Mail, MailX } from 'lucide-react';
import { apiErrorMessage, getNotificationTemplates, putNotificationTemplates } from '../../../api/mosaic';
import type {
  NotificationTemplateRow,
  NotificationTemplateVariable,
} from '../../../api/mosaicTypes';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextArea, TextInput } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { SaveBar } from '../../ui/SaveBar';
import { Switch } from '../../ui/Switch';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsEntityList, SettingsEntityRow, SettingsIntro } from './components/SettingsList';
import { VariablePicker } from './components/VariablePicker';
import { renderTemplatePreview } from './constants';

const TYPE_COPY: Record<string, { label: string; when: string }> = {
  TASK_ASSIGNED: { label: 'Task assigned', when: 'A task is routed to a role holder.' },
  TASK_REMINDER: { label: 'Task reminder', when: 'A task is approaching its SLA due time.' },
  TASK_OVERDUE: { label: 'Task overdue', when: 'A task passes its SLA due time.' },
  TASK_REASSIGNED: { label: 'Task reassigned', when: 'An open task is moved to another holder.' },
  CASE_SUBMITTED: { label: 'Case submitted', when: 'A requester submits a case for review.' },
  CASE_DECIDED: { label: 'Case decided', when: 'The CIO approves, defers or rejects a case.' },
  CASE_REWORK: { label: 'Rework requested', when: 'A validator sends a case back for changes.' },
  CASE_RESUBMISSION: {
    label: 'Resubmission requested',
    when: 'Solution Clearance or a Gate 1 reviewer asks the requester to edit and resubmit.',
  },
};

type EditableField = 'title' | 'subject' | 'body';

function typeLabel(type: string): string {
  return TYPE_COPY[type]?.label || type.replace(/_/g, ' ').toLowerCase();
}

export default function NotificationsSection() {
  const [templates, setTemplates] = useState<NotificationTemplateRow[]>([]);
  const [variables, setVariables] = useState<NotificationTemplateVariable[]>([]);
  const [variablesByType, setVariablesByType] = useState<Record<string, string[]>>({});
  const [baseline, setBaseline] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const titleRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState<EditableField>('body');

  useEffect(() => {
    getNotificationTemplates()
      .then((data) => {
        const rows = data.templates || [];
        setTemplates(rows);
        setVariables(data.variables || []);
        setVariablesByType(data.variablesByType || {});
        setBaseline(JSON.stringify(rows));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load templates')));
  }, []);

  const dirty = JSON.stringify(templates) !== baseline;

  const update = (type: string, patch: Partial<NotificationTemplateRow>) => {
    setTemplates((prev) => prev.map((row) => (row.type === type ? { ...row, ...patch } : row)));
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const saved = await putNotificationTemplates({ templates, changeNote: changeNote.trim() });
      const rows = saved.templates || templates;
      setTemplates(rows);
      setBaseline(JSON.stringify(rows));
      setChangeNote('');
      setMessage('Notification templates saved');
    } catch (err) {
      setError(apiErrorMessage(err, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const active = templates.find((row) => row.type === editing);

  /** Inserts a token at the caret of whichever template field was last focused. */
  const insertVariable = (token: string) => {
    if (!active) return;
    const refs: Record<EditableField, HTMLInputElement | HTMLTextAreaElement | null> = {
      title: titleRef.current,
      subject: subjectRef.current,
      body: bodyRef.current,
    };
    const element = refs[focused];
    const current = active[focused] || '';
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;

    update(active.type, { [focused]: next } as Partial<NotificationTemplateRow>);
    window.requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Copy used for in-app and email notifications. Variables in double braces are replaced with
        case data when a notification is sent — the editor lists every variable each notification
        can use. Portal link is included in the default email copy and opens the case in the
        request prioritisation portal.
      </SettingsIntro>

      <SettingsEntityList title="Notifications" count={templates.length}>
        {templates.map((row) => (
          <SettingsEntityRow
            key={row.type}
            title={typeLabel(row.type)}
            subtitle={TYPE_COPY[row.type]?.when}
            badges={
              <>
                <Chip
                  tone={row.emailEnabled === false ? 'neutral' : 'info'}
                  icon={
                    row.emailEnabled === false ? (
                      <MailX className="h-3 w-3" />
                    ) : (
                      <Mail className="h-3 w-3" />
                    )
                  }
                >
                  {row.emailEnabled === false ? 'In-app only' : 'In-app + email'}
                </Chip>
                <Chip tone="neutral" mono>
                  {(variablesByType[row.type] || []).length} variables
                </Chip>
              </>
            }
            onEdit={() => {
              setFocused('body');
              setEditing(row.type);
            }}
          />
        ))}
      </SettingsEntityList>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onReset={() => {
          setTemplates(JSON.parse(baseline) as NotificationTemplateRow[]);
          setChangeNote('');
        }}
        saveLabel="Save notifications"
        blocked={withChangeNoteBlock(dirty, changeNote)}
      />

      <Modal
        open={Boolean(active)}
        onClose={() => setEditing(null)}
        title={active ? typeLabel(active.type) : ''}
        eyebrow="Notification template"
        description={active ? TYPE_COPY[active.type]?.when : undefined}
        size="lg"
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            Done
          </Button>
        }
      >
        {active && (
          <div className="space-y-5">
            <VariablePicker
              variables={variables}
              availableKeys={variablesByType[active.type]}
              onInsert={insertVariable}
            />

            <TextInput
              ref={titleRef}
              label="In-app title"
              value={active.title}
              onFocus={() => setFocused('title')}
              onChange={(e) => update(active.type, { title: e.target.value })}
            />
            <TextInput
              ref={subjectRef}
              label="Email subject"
              value={active.subject}
              onFocus={() => setFocused('subject')}
              onChange={(e) => update(active.type, { subject: e.target.value })}
            />
            <TextArea
              ref={bodyRef}
              label="Message body"
              value={active.body}
              onFocus={() => setFocused('body')}
              onChange={(e) => update(active.type, { body: e.target.value })}
            />

            <div className="rounded-xl border border-line bg-sunken p-4">
              <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Preview with sample data
              </div>
              <div className="space-y-1.5">
                <p className="text-[13.5px] font-semibold text-fg">
                  {renderTemplatePreview(active.title, variables) || '—'}
                </p>
                <p className="text-[12.5px] leading-relaxed text-fg-muted">
                  {renderTemplatePreview(active.body, variables) || '—'}
                </p>
                <p className="pt-1 text-[11.5px] text-fg-subtle">
                  Email subject: {renderTemplatePreview(active.subject, variables) || '—'}
                </p>
              </div>
            </div>

            <Switch
              checked={active.emailEnabled !== false}
              label="Send as email"
              hint="In-app notifications are always created; this controls the email copy."
              onChange={(emailEnabled) => update(active.type, { emailEnabled })}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
