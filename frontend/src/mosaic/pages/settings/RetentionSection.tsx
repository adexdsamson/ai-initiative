import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  apiErrorMessage,
  getRetentionPolicy,
  putRetentionPolicy,
  runRetentionPolicy,
} from '../../../api/mosaic';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextInput } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Panel, PanelHeader } from '../../ui/Panel';
import { SaveBar } from '../../ui/SaveBar';
import { Switch } from '../../ui/Switch';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsIntro, SettingsSummary } from './components/SettingsList';

type Policy = {
  enabled?: boolean;
  draftRetentionDays?: number;
  notificationRetentionDays?: number;
  decidedCaseRetentionDays?: number;
  purgeDecidedCases?: boolean;
};

type RunResult = {
  skipped?: boolean;
  draftsDeleted?: number;
  notificationsDeleted?: number;
  casesDeleted?: number;
};

const dayLabel = (days?: number, fallback = 0) => {
  const value = days ?? fallback;
  return value > 0 ? `After ${value} days` : 'Kept indefinitely';
};

export default function RetentionSection() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [baseline, setBaseline] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getRetentionPolicy()
      .then((data) => {
        setPolicy(data as Policy);
        setBaseline(JSON.stringify(data));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load retention')));
  }, []);

  const dirty = Boolean(policy) && JSON.stringify(policy) !== baseline;

  const save = async () => {
    if (!policy) return;
    setBusy(true);
    setError('');
    try {
      const saved = (await putRetentionPolicy({ ...policy, changeNote: changeNote.trim() })) as Policy;
      setPolicy(saved);
      setBaseline(JSON.stringify(saved));
      setChangeNote('');
      setMessage('Retention policy saved');
    } catch (err) {
      setError(apiErrorMessage(err, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setBusy(true);
    setError('');
    try {
      const raw = (await runRetentionPolicy()) as RunResult & { result?: RunResult };
      const result = raw.result || raw;
      setMessage(
        result.skipped
          ? 'Skipped — retention is currently disabled'
          : `Removed ${result.draftsDeleted ?? 0} drafts, ${result.notificationsDeleted ?? 0} notifications and ${result.casesDeleted ?? 0} cases`,
      );
    } catch (err) {
      setError(apiErrorMessage(err, 'Run failed'));
    } finally {
      setBusy(false);
      setConfirmRun(false);
    }
  };

  if (!policy) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  const enabled = policy.enabled !== false;

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Scheduled clean-up of old records. Deletions are permanent and are not recoverable from the
        application.
      </SettingsIntro>

      <Panel>
        <PanelHeader
          title="Retention policy"
          meta={
            <Chip tone={enabled ? 'success' : 'neutral'} dot>
              {enabled ? 'Active' : 'Paused'}
            </Chip>
          }
          action={
            <Button size="sm" onClick={() => setEditOpen(true)}>
              Edit
            </Button>
          }
        />
        <div className="p-5">
          <SettingsSummary
            items={[
              { label: 'Abandoned drafts', value: dayLabel(policy.draftRetentionDays, 90) },
              { label: 'Notifications', value: dayLabel(policy.notificationRetentionDays, 180) },
              {
                label: 'Decided cases',
                value: policy.purgeDecidedCases
                  ? dayLabel(policy.decidedCaseRetentionDays, 0)
                  : 'Kept indefinitely',
              },
              {
                label: 'Case purging',
                value: policy.purgeDecidedCases ? 'Enabled' : 'Disabled',
              },
            ]}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          title="Run clean-up now"
          meta={
            <p className="text-[12.5px] font-normal text-fg-muted">
              Applies the saved policy immediately instead of waiting for the schedule.
            </p>
          }
          action={
            <Button
              size="sm"
              variant="destructive"
              disabled={busy || dirty}
              onClick={() => setConfirmRun(true)}
            >
              Run now
            </Button>
          }
        />
        {dirty && (
          <p className="border-t border-line px-5 py-3 text-[12.5px] text-warn">
            Save your changes first — a run uses the saved policy, not the one on screen.
          </p>
        )}
      </Panel>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onReset={() => {
          setPolicy(JSON.parse(baseline) as Policy);
          setChangeNote('');
        }}
        saveLabel="Save policy"
        blocked={withChangeNoteBlock(dirty, changeNote)}
      />

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Retention policy"
        eyebrow="Data lifecycle"
        description="Set 0 days to keep a record type indefinitely."
        footer={
          <Button variant="primary" onClick={() => setEditOpen(false)}>
            Done
          </Button>
        }
      >
        <div className="space-y-5">
          <Switch
            checked={enabled}
            label="Retention enabled"
            hint="When paused, nothing is deleted on the schedule or by a manual run."
            onChange={(checked) => setPolicy({ ...policy, enabled: checked })}
          />
          <TextInput
            label="Abandoned draft days"
            type="number"
            min={0}
            mono
            value={policy.draftRetentionDays ?? 90}
            hint="Drafts never submitted are deleted after this many days."
            onChange={(e) => setPolicy({ ...policy, draftRetentionDays: Number(e.target.value) })}
          />
          <TextInput
            label="Notification days"
            type="number"
            min={0}
            mono
            value={policy.notificationRetentionDays ?? 180}
            hint="In-app notification history is trimmed past this age."
            onChange={(e) =>
              setPolicy({ ...policy, notificationRetentionDays: Number(e.target.value) })
            }
          />
          <Switch
            checked={Boolean(policy.purgeDecidedCases)}
            label="Purge decided cases"
            hint="Permanently deletes approved and rejected cases, including their evidence."
            onChange={(checked) => setPolicy({ ...policy, purgeDecidedCases: checked })}
          />
          {policy.purgeDecidedCases && (
            <TextInput
              label="Decided-case days"
              type="number"
              min={0}
              mono
              value={policy.decidedCaseRetentionDays ?? 0}
              hint="Age at which a decided case becomes eligible for deletion."
              onChange={(e) =>
                setPolicy({ ...policy, decidedCaseRetentionDays: Number(e.target.value) })
              }
            />
          )}
        </div>
      </Modal>

      <Modal
        open={confirmRun}
        onClose={() => setConfirmRun(false)}
        title="Run clean-up now?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmRun(false)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={busy} onClick={() => void runNow()}>
              Delete matching records
            </Button>
          </>
        }
      >
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
          <div className="space-y-2 text-[13px] leading-relaxed text-fg-muted">
            <p>
              This immediately deletes every record older than the saved thresholds. Deletions are
              permanent.
            </p>
            {policy.purgeDecidedCases && (
              <p className="text-danger">
                Case purging is enabled, so decided cases and their evidence will also be removed.
              </p>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
