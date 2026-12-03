import type { InitiativeFormState } from '../types/initiativeForm';
import {
    buildDraftKey,
    clearDraftsByNamespace,
    deleteDraft,
    hasDraft,
    readDraft,
    writeDraft
} from '../services/draftStore';

export interface InitiativeDraft {
    form: InitiativeFormState;
    step: number;
    departmentId: string | null;
    updatedAt: string;
}

type InitiativeDraftPayload = Omit<InitiativeDraft, 'updatedAt'>;

export const buildInitiativeDraftKey = (userId: string, organizationId: string) =>
    buildDraftKey('initiative', userId, organizationId);

const cloneInitiativeForm = (form: InitiativeFormState): InitiativeFormState => ({
    ...form,
    improvements: Array.isArray(form.improvements) ? [...form.improvements] : []
});

export const readInitiativeDraft = (key: string | null): InitiativeDraft | null => {
    const stored = readDraft<InitiativeDraftPayload>(key);
    if (!stored) return null;
    return {
        ...stored.payload,
        form: cloneInitiativeForm(stored.payload.form),
        updatedAt: stored.updatedAt
    };
};

export const writeInitiativeDraft = (key: string | null, draft: InitiativeDraftPayload) => {
    if (!key) return;
    writeDraft(key, {
        ...draft,
        form: cloneInitiativeForm(draft.form)
    });
};

export const deleteInitiativeDraft = (key: string | null) => deleteDraft(key);

export const clearAllInitiativeDrafts = () => clearDraftsByNamespace('initiative');

export const hasInitiativeDraft = (key: string | null): boolean => hasDraft(key);
