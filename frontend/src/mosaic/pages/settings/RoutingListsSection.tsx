import { useEffect, useMemo, useState } from 'react';
import { EyeOff } from 'lucide-react';
import {
  apiErrorMessage,
  getReferenceData,
  putReferenceData,
} from '../../../api/mosaic';
import type { ReferenceData, ReferenceItem } from '../../../api/mosaicTypes';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextInput } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { SaveBar } from '../../ui/SaveBar';
import { Switch } from '../../ui/Switch';
import { Tabs } from '../../ui/Tabs';
import { SettingsFlash } from './SettingsLayout';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { SettingsEntityList, SettingsEntityRow, SettingsIntro } from './components/SettingsList';

type ListKey = 'groupDivisions' | 'platforms' | 'projectTypes';

const LISTS: Array<{ key: ListKey; label: string; singular: string; description: string }> = [
  {
    key: 'groupDivisions',
    label: 'Group / division',
    singular: 'division',
    description: 'Business areas a requester can raise a case for. Include “Other” to allow a custom value. Block an item to reject submissions that select it.',
  },
  {
    key: 'platforms',
    label: 'Platform',
    singular: 'platform',
    description: 'Target platforms and products. Block an item to reject submissions that select it.',
  },
  {
    key: 'projectTypes',
    label: 'Project type',
    singular: 'project type',
    description: 'Nature of the work being requested. Block an item to reject submissions that select it.',
  },
];

/** Row identity is positional: reference items have no id of their own. */
type Editing = { key: ListKey; index: number } | null;

export default function RoutingListsSection() {
  const [data, setData] = useState<ReferenceData | null>(null);
  const [baseline, setBaseline] = useState<string>('');
  const [tab, setTab] = useState<ListKey>('groupDivisions');
  const [editing, setEditing] = useState<Editing>(null);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getReferenceData()
      .then((loaded) => {
        setData(loaded);
        setBaseline(JSON.stringify(loaded));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load lists')));
  }, []);

  const dirty = Boolean(data) && JSON.stringify(data) !== baseline;

  const setList = (key: ListKey, items: ReferenceItem[]) => {
    setData((prev) => (prev ? { ...prev, [key]: items } : prev));
  };

  const save = async () => {
    if (!data) return;
    setBusy(true);
    setError('');
    try {
      // `value` is what cases store, so it is never re-derived for an existing
      // item — renaming a label must not orphan cases already referencing it.
      const payload = Object.fromEntries(
        LISTS.map(({ key }) => [
          key,
          (data[key] || []).map((item, index) => ({
            value: item.value || item.label,
            label: item.label,
            active: item.active !== false,
            order: (index + 1) * 10,
            blocked: item.blocked === true,
            blockMessage: item.blocked ? item.blockMessage || '' : '',
          })),
        ]),
      ) as Partial<ReferenceData>;

      const saved = await putReferenceData({ ...payload, changeNote: changeNote.trim() });
      setData(saved);
      setBaseline(JSON.stringify(saved));
      setChangeNote('');
      setMessage('Routing lists saved');
    } catch (err) {
      setError(apiErrorMessage(err, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const activeList = useMemo(() => LISTS.find((l) => l.key === tab)!, [tab]);
  const items = data?.[tab] || [];
  // An option with no name is discarded by the API, so block the save instead.
  const unnamed = LISTS.some(({ key }) =>
    (data?.[key] || []).some((item) => !item.label.trim()),
  );
  const editingItem =
    editing && data ? (data[editing.key] || [])[editing.index] : undefined;

  if (!data) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Options offered on the intake form. An empty list lets requesters type free text; once a
        list has entries, submissions must match an active one. Turn an entry off to retire it
        without affecting cases that already use it.
      </SettingsIntro>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-e2">
        <Tabs
          tabs={LISTS.map(({ key, label }) => ({
            id: key,
            label,
            count: (data[key] || []).length,
          }))}
          value={tab}
          onChange={(id) => setTab(id as ListKey)}
        />
        <SettingsEntityList
          title={activeList.label}
          description={activeList.description}
          count={items.length}
          onAdd={() => {
            const next = [...items, { value: '', label: '', active: true, order: 0 }];
            setList(tab, next);
            setEditing({ key: tab, index: next.length - 1 });
          }}
          addLabel={`Add ${activeList.singular}`}
          empty={`No ${activeList.label.toLowerCase()} options — requesters will type free text.`}
        >
          {items.map((item, index) => (
            <SettingsEntityRow
              key={`${tab}-${index}`}
              title={item.label || <span className="text-fg-subtle">Untitled</span>}
              dimmed={item.active === false}
              badges={
                <>
                  {item.blocked ? <Chip tone="danger">Blocked</Chip> : null}
                  {item.active === false ? (
                    <Chip tone="neutral" icon={<EyeOff className="h-3 w-3" />}>
                      Hidden on intake
                    </Chip>
                  ) : null}
                </>
              }
              onEdit={() => setEditing({ key: tab, index })}
              onDelete={() => setList(tab, items.filter((_, i) => i !== index))}
              onMoveUp={
                index > 0
                  ? () => {
                      const next = [...items];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      setList(tab, next);
                    }
                  : undefined
              }
              onMoveDown={
                index < items.length - 1
                  ? () => {
                      const next = [...items];
                      [next[index + 1], next[index]] = [next[index], next[index + 1]];
                      setList(tab, next);
                    }
                  : undefined
              }
            />
          ))}
        </SettingsEntityList>
      </div>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onReset={() => setData(JSON.parse(baseline) as ReferenceData)}
        saveLabel="Save lists"
        blocked={withChangeNoteBlock(dirty, changeNote, unnamed ? 'Every option needs a name.' : undefined)}
      />

      <Modal
        open={Boolean(editing && editingItem)}
        onClose={() => setEditing(null)}
        title={editingItem?.label ? 'Edit option' : 'New option'}
        eyebrow={LISTS.find((l) => l.key === editing?.key)?.label}
        description="The name shown to requesters on the intake form."
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            Done
          </Button>
        }
      >
        {editing && editingItem && (
          <div className="space-y-5">
            <TextInput
              label="Name"
              autoFocus
              value={editingItem.label}
              hint={
                editingItem.value
                  ? `Cases store this option as “${editingItem.value}”. Renaming is safe — the stored value does not change.`
                  : 'The stored value is set from this name the first time you save.'
              }
              onChange={(e) => {
                const next = [...(data[editing.key] || [])];
                next[editing.index] = { ...editingItem, label: e.target.value };
                setList(editing.key, next);
              }}
            />
            <Switch
              checked={editingItem.active !== false}
              label="Available on intake"
              hint="Turn off to retire the option without breaking existing cases."
              onChange={(checked) => {
                const next = [...(data[editing.key] || [])];
                next[editing.index] = { ...editingItem, active: checked };
                setList(editing.key, next);
              }}
            />
            {editing && (
              <>
                <Switch
                  checked={editingItem.blocked === true}
                  label="Block submissions"
                  hint="Requesters can still see this option, but they cannot continue or submit with it selected."
                  onChange={(checked) => {
                    const next = [...(data[editing.key] || [])];
                    next[editing.index] = { ...editingItem, blocked: checked };
                    setList(editing.key, next);
                  }}
                />
                {editingItem.blocked && (
                  <TextInput
                    label="Block message"
                    value={editingItem.blockMessage || ''}
                    hint="Shown when someone selects this option."
                    onChange={(e) => {
                      const next = [...(data[editing.key] || [])];
                      next[editing.index] = { ...editingItem, blockMessage: e.target.value };
                      setList(editing.key, next);
                    }}
                  />
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
