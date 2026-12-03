import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import type { RuleEffectDraftState, RuleFormState } from '../types/ruleForm';
import {
    buildRuleDraftKey,
    deleteRuleDraft,
    hasRuleDraft,
    readRuleDraft,
    writeRuleDraft,
    type RuleDraft
} from './ruleDraftStore';

export { clearAllRuleDrafts } from './ruleDraftStore';

interface SaveRuleDraftInput {
    form: RuleFormState;
    effectDraft: RuleEffectDraftState;
}

interface RuleDraftContextValue {
    draftKey: string | null;
    getDraft: () => RuleDraft | null;
    saveDraft: (input: SaveRuleDraftInput) => void;
    clearDraft: () => void;
    hasDraft: () => boolean;
    draftVersion: number;
}

const RuleDraftContext = createContext<RuleDraftContextValue | undefined>(undefined);

export const RuleDraftProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, activeOrganization } = useAuth();
    const [draftVersion, setDraftVersion] = useState(0);

    const draftKey = useMemo(() => {
        if (!user?.id || !activeOrganization?._id) return null;
        return buildRuleDraftKey(user.id, activeOrganization._id);
    }, [user?.id, activeOrganization?._id]);

    const bump = useCallback(() => setDraftVersion((value) => value + 1), []);

    const getDraft = useCallback(() => readRuleDraft(draftKey), [draftKey, draftVersion]);

    const saveDraft = useCallback((input: SaveRuleDraftInput) => {
        if (!draftKey) return;
        writeRuleDraft(draftKey, {
            form: input.form,
            effectDraft: input.effectDraft
        });
        bump();
    }, [draftKey, bump]);

    const clearDraft = useCallback(() => {
        if (!draftKey) return;
        deleteRuleDraft(draftKey);
        bump();
    }, [draftKey, bump]);

    const hasDraftFn = useCallback(() => hasRuleDraft(draftKey), [draftKey, draftVersion]);

    const value = useMemo(() => ({
        draftKey,
        getDraft,
        saveDraft,
        clearDraft,
        hasDraft: hasDraftFn,
        draftVersion
    }), [draftKey, getDraft, saveDraft, clearDraft, hasDraftFn, draftVersion]);

    return (
        <RuleDraftContext.Provider value={value}>
            {children}
        </RuleDraftContext.Provider>
    );
};

export const useRuleDraft = () => {
    const context = useContext(RuleDraftContext);
    if (!context) {
        throw new Error('useRuleDraft must be used within a RuleDraftProvider');
    }
    return context;
};
