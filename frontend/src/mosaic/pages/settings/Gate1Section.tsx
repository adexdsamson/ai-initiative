import { useEffect, useState } from 'react';
import { apiErrorMessage, getGate1Config, putGate1Config } from '../../../api/mosaic';
import type { Gate1Config } from '../../../api/mosaicTypes';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextArea, TextInput } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Panel, PanelHeader } from '../../ui/Panel';
import { SaveBar } from '../../ui/SaveBar';
import { Switch } from '../../ui/Switch';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsEntityList, SettingsEntityRow, SettingsIntro } from './components/SettingsList';

type ClaimKey = 'r1a' | 'r1b' | 'r2';

const CLAIMS: Array<{ key: ClaimKey; code: string; band: string; purpose: string }> = [
  {
    key: 'r1a',
    code: 'R1(a)',
    band: 'R1',
    purpose: 'Regulatory mandate — a directive or audit finding compels the work.',
  },
  {
    key: 'r1b',
    code: 'R1(b)',
    band: 'R1',
    purpose: 'Risk mandate — a risk incident or operational-risk finding compels the work.',
  },
  {
    key: 'r2',
    code: 'R2',
    band: 'R2',
    purpose: 'Strategic mandate — ExCo approval or an approved strategy paper drives the work.',
  },
];

export default function Gate1Section() {
  const [gate1, setGate1] = useState<Gate1Config | null>(null);
  const [baseline, setBaseline] = useState('');
  const [editing, setEditing] = useState<ClaimKey | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getGate1Config()
      .then((config) => {
        setGate1(config);
        setBaseline(JSON.stringify(config));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load Gate 1')));
  }, []);

  const dirty = Boolean(gate1) && JSON.stringify(gate1) !== baseline;

  const save = async () => {
    if (!gate1) return;
    setBusy(true);
    setError('');
    try {
      const saved = await putGate1Config({ ...gate1, changeNote: changeNote.trim() });
      setGate1(saved);
      setBaseline(JSON.stringify(saved));
      setChangeNote('');
      setMessage('Gate 1 saved');
    } catch (err) {
      setError(apiErrorMessage(err, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const updateClaim = (key: ClaimKey, patch: Partial<Gate1Config['claims'][ClaimKey]>) => {
    setGate1((prev) =>
      prev
        ? { ...prev, claims: { ...prev.claims, [key]: { ...prev.claims[key], ...patch } } }
        : prev,
    );
  };

  if (!gate1) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  const activeClaim = CLAIMS.find((claim) => claim.key === editing);

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Gate 1 asks the requester whether a case is mandated. Answering Yes assigns a mandate band
        that outranks the calculated priority score, and requires matching evidence plus a
        validator sign-off.
      </SettingsIntro>

      <SettingsEntityList
        title="Mandate claims"
        description="Wording shown to requesters on the Gate 1 step. The claims themselves are fixed by the workflow."
      >
        {CLAIMS.map((claim) => (
          <SettingsEntityRow
            key={claim.key}
            title={gate1.claims[claim.key].label || claim.code}
            subtitle={gate1.claims[claim.key].helpText || claim.purpose}
            badges={
              <Chip tone={claim.band === 'R1' ? 'danger' : 'warn'} mono>
                {claim.code} → band {claim.band}
              </Chip>
            }
            onEdit={() => setEditing(claim.key)}
          />
        ))}
      </SettingsEntityList>

      <Panel>
        <PanelHeader title="Validation behaviour" />
        <div className="p-5">
          <Switch
            checked={gate1.skipR2ValidationWhenR1Applies === true}
            label="Skip R2 validation when an R1 claim applies"
            hint="A case already mandated by regulation or risk lands in band R1, so the strategy validator adds no ranking value."
            onChange={(checked) => setGate1({ ...gate1, skipR2ValidationWhenR1Applies: checked })}
          />
        </div>
      </Panel>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onReset={() => {
          setGate1(JSON.parse(baseline) as Gate1Config);
          setChangeNote('');
        }}
        saveLabel="Save Gate 1"
        blocked={withChangeNoteBlock(dirty, changeNote)}
      />

      <Modal
        open={Boolean(activeClaim)}
        onClose={() => setEditing(null)}
        title={activeClaim ? `${activeClaim.code} claim` : ''}
        eyebrow="Gate 1 claim"
        description={activeClaim?.purpose}
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            Done
          </Button>
        }
      >
        {activeClaim && (
          <div className="space-y-5">
            <TextInput
              label="Question"
              autoFocus
              value={gate1.claims[activeClaim.key].label}
              hint="Phrase it so Yes means the mandate applies."
              onChange={(e) => updateClaim(activeClaim.key, { label: e.target.value })}
            />
            <TextArea
              label="Help text"
              hint="Explain what evidence a Yes answer will require."
              value={gate1.claims[activeClaim.key].helpText || ''}
              onChange={(e) => updateClaim(activeClaim.key, { helpText: e.target.value })}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
