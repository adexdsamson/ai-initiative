import { TextInput } from '../../../ui/Field';
import { MAX_CHANGE_NOTE_LENGTH } from './changeNote';

/**
 * Every configuration change must say why it was made. The note is recorded in
 * the audit log next to what changed. Only shown once there are edits to save.
 */
export function ChangeNoteField({
  visible,
  value,
  onChange,
}: {
  visible: boolean;
  value: string;
  onChange: (next: string) => void;
}) {
  if (!visible) return null;
  return (
    <TextInput
      label="Change note"
      required
      value={value}
      maxLength={MAX_CHANGE_NOTE_LENGTH}
      placeholder="What did you change, and why?"
      hint="Required. Recorded in the audit log with the old and new values."
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
