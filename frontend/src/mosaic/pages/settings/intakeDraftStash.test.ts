import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
    clearIntakeDraftStash,
    readIntakeDraftStash,
    stashToFormDefinition,
    writeIntakeDraftStash,
} from './intakeDraftStash.ts';

// Minimal in-memory sessionStorage, since these tests run under plain Node.
const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => (memory.has(key) ? memory.get(key)! : null),
        setItem: (key: string, value: string) => void memory.set(key, value),
        removeItem: (key: string) => void memory.delete(key),
    },
});

beforeEach(() => memory.clear());

const stash = {
    organizationId: 'org-1',
    baseVersion: 2,
    name: 'Case intake',
    fields: [
        { fieldId: 'businessOwner', label: 'Business owner', type: 'text' as const, required: true },
        // A field added in the editor and not yet published has no id.
        { fieldId: '', label: 'Cost centre', type: 'text' as const, required: false },
        { fieldId: '', label: '', type: 'text' as const, required: false },
    ],
    documentCategories: [
        { categoryId: '', label: 'Budget approval', required: true },
    ],
};

test('unpublished edits round-trip through the stash', () => {
    writeIntakeDraftStash(stash);
    assert.deepEqual(readIntakeDraftStash('org-1'), stash);
});

test('a stash from another organisation is never read', () => {
    writeIntakeDraftStash(stash);
    assert.equal(readIntakeDraftStash('org-2'), null);
    assert.equal(readIntakeDraftStash(null), null);
});

test('clearing removes the stash', () => {
    writeIntakeDraftStash(stash);
    clearIntakeDraftStash();
    assert.equal(readIntakeDraftStash('org-1'), null);
});

test('corrupt or malformed stash data is ignored instead of throwing', () => {
    memory.set('mosaic.intakeFieldsDraft', '{not json');
    assert.equal(readIntakeDraftStash('org-1'), null);
    memory.set('mosaic.intakeFieldsDraft', JSON.stringify({ organizationId: 'org-1' }));
    assert.equal(readIntakeDraftStash('org-1'), null);
});

test('the preview of unpublished edits is labelled as the next version', () => {
    const def = stashToFormDefinition(stash);
    assert.equal(def.version, 3);
    assert.equal(def.status, 'draft');
});

test('new unpublished fields get distinct preview-only ids, and the stash keeps them blank', () => {
    const def = stashToFormDefinition(stash);
    const ids = def.fields.map((f) => f.fieldId);
    assert.equal(new Set(ids).size, ids.length, 'preview ids must be unique so answers do not collide');
    assert.equal(def.fields[0].fieldId, 'businessOwner');
    assert.match(def.fields[1].fieldId, /^preview_field_/);
    // The id exists only for the preview: publishing must still let the backend mint real ones.
    assert.equal(stash.fields[1].fieldId, '');
});

test('blank labels are shown as untitled rather than empty', () => {
    const def = stashToFormDefinition(stash);
    assert.equal(def.fields[2].label, 'Untitled field');
});

test('unpublished evidence categories get preview ids too', () => {
    const def = stashToFormDefinition(stash);
    assert.match(def.documentCategories![0].categoryId, /^preview_category_/);
});
