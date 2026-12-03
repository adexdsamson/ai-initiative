import type { RuleEffectDraftState, RuleFormState } from '../types/ruleForm';
import {
    buildDraftKey,
    clearDraftsByNamespace,
    deleteDraft,
    hasDraft,
    readDraft,
    writeDraft
} from '../services/draftStore';

export interface RuleDraft {
    form: RuleFormState;
    effectDraft: RuleEffectDraftState;
    updatedAt: string;
}

type RuleDraftPayload = Omit<RuleDraft, 'updatedAt'>;

export const buildRuleDraftKey = (userId: string, organizationId: string) =>
    buildDraftKey('rule', userId, organizationId);

const cloneRuleForm = (form: RuleFormState): RuleFormState => ({
    ...form,
    effects: Array.isArray(form.effects) ? form.effects.map((effect) => ({ ...effect, params: { ...effect.params } })) : []
});

export const readRuleDraft = (key: string | null): RuleDraft | null => {
    const stored = readDraft<RuleDraftPayload>(key);
    if (!stored) return null;
    return {
        form: cloneRuleForm(stored.payload.form),
        effectDraft: { ...stored.payload.effectDraft },
        updatedAt: stored.updatedAt
    };
};

export const writeRuleDraft = (key: string | null, draft: RuleDraftPayload) => {
    if (!key) return;
    writeDraft(key, {
        form: cloneRuleForm(draft.form),
        effectDraft: { ...draft.effectDraft }
    });
};

export const deleteRuleDraft = (key: string | null) => deleteDraft(key);

export const clearAllRuleDrafts = () => clearDraftsByNamespace('rule');

export const hasRuleDraft = (key: string | null): boolean => hasDraft(key);
