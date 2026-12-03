/** Mirrors the backend rule (utils/changeNote.js): a note of at least this length. */
export const MIN_CHANGE_NOTE_LENGTH = 3;
export const MAX_CHANGE_NOTE_LENGTH = 1000;

export function hasChangeNote(note: string): boolean {
  return note.trim().length >= MIN_CHANGE_NOTE_LENGTH;
}

/**
 * Text for `SaveBar`'s `blocked` prop. Returns the existing reason when there is
 * one, otherwise asks for a note once there is something to save.
 */
export function withChangeNoteBlock(
  dirty: boolean,
  note: string,
  otherReason?: string,
): string | undefined {
  if (otherReason) return otherReason;
  if (dirty && !hasChangeNote(note)) return 'Add a change note to save.';
  return undefined;
}
