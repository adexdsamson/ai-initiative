import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import type { InitiativeFormState } from '../types/initiativeForm';
import {
    buildInitiativeDraftKey,
    deleteInitiativeDraft,
    hasInitiativeDraft,
    readInitiativeDraft,
    writeInitiativeDraft,
    type InitiativeDraft
} from './initiativeDraftStore';

export { clearAllInitiativeDrafts } from './initiativeDraftStore';

interface SaveInitiativeDraftInput {
    form: InitiativeFormState;
    step: number;
    departmentId?: string | null;
}

interface InitiativeDraftContextValue {
    draftKey: string | null;
    getDraft: () => InitiativeDraft | null;
    saveDraft: (input: SaveInitiativeDraftInput) => void;
    clearDraft: () => void;
    hasDraft: () => boolean;
    draftVersion: number;
}

const InitiativeDraftContext = createContext<InitiativeDraftContextValue | undefined>(undefined);

export const InitiativeDraftProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, activeOrganization } = useAuth();
    const [draftVersion, setDraftVersion] = useState(0);

    const draftKey = useMemo(() => {
        if (!user?.id || !activeOrganization?._id) return null;
        return buildInitiativeDraftKey(user.id, activeOrganization._id);
    }, [user?.id, activeOrganization?._id]);

    const bump = useCallback(() => setDraftVersion((value) => value + 1), []);

    const getDraft = useCallback(() => readInitiativeDraft(draftKey), [draftKey, draftVersion]);

    const saveDraft = useCallback((input: SaveInitiativeDraftInput) => {
        if (!draftKey) return;
        writeInitiativeDraft(draftKey, {
            form: input.form,
            step: input.step,
            departmentId: input.departmentId ?? null
        });
        bump();
    }, [draftKey, bump]);

    const clearDraft = useCallback(() => {
        if (!draftKey) return;
        deleteInitiativeDraft(draftKey);
        bump();
    }, [draftKey, bump]);

    const hasDraft = useCallback(() => hasInitiativeDraft(draftKey), [draftKey, draftVersion]);

    const value = useMemo(() => ({
        draftKey,
        getDraft,
        saveDraft,
        clearDraft,
        hasDraft,
        draftVersion
    }), [draftKey, getDraft, saveDraft, clearDraft, hasDraft, draftVersion]);

    return (
        <InitiativeDraftContext.Provider value={value}>
            {children}
        </InitiativeDraftContext.Provider>
    );
};

export const useInitiativeDraft = () => {
    const context = useContext(InitiativeDraftContext);
    if (!context) {
        throw new Error('useInitiativeDraft must be used within an InitiativeDraftProvider');
    }
    return context;
};
