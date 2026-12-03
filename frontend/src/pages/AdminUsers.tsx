import React, { useState, useEffect, useRef, useMemo } from 'react';
import axios from 'axios';
import api, { getLogoUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { getUserDisplayName } from '../utils/userDisplay';
import { getOrganizationRoles, formatRoleLabel as formatRoleLabelFromOrg } from '../utils/access';
import type { RoleDefinition } from '../utils/access';
import {
    CAPABILITY_GROUPS,
    formatCapabilityLabel,
    partitionCapabilities
} from '../utils/capabilities';
import { toSafeObjectId, toSafeResourceKey } from '../utils/apiPath';
import {
    findDuplicateDepartmentName,
    getDepartmentDescriptionLengthError,
    getDepartmentNameLengthError,
    normalizeDepartmentName
} from '../utils/departmentForm';
import {
    buildWorkflowTierScoreFieldErrors,
    getWorkflowPolicyNameError,
    hasWorkflowTierScoreValidationErrors,
    listWorkflowTierScoreValidationMessages
} from '../utils/workflowPolicyValidation';

interface Department {
    _id: string;
    name: string;
    description: string;
    manager?: { username?: string; firstName?: string; lastName?: string };
}
interface Permission {
    department: { _id: string, name: string } | string;
    roles: string[];
    role?: string;
}
interface User {
    _id: string;
    username: string;
    firstName?: string;
    lastName?: string;
    email: string;
    isAdmin: boolean;
    isSuperAdmin?: boolean;
    permissions: Permission[];
    isVerified: boolean;
    isDisabled?: boolean;
    lastLoginAt?: string | null;
}

interface WorkflowPolicyPayload {
    _id?: string;
    name: string;
    description?: string;
    aiGate: {
        rejectBelow: number;
        enhancedOversightMax: number;
    };
    escalation: {
        forcedTierOnEscalation: number;
    };
    tiers: Array<{
        tier: number;
        label: string;
        minPriorityScore: number;
        maxPriorityScore: number;
        stages: Array<{
            stageKey: string;
            label: string;
            requiredRoleKeys: string[];
            minApprovals: number;
            onReject: 'REJECT' | 'ESCALATE_TO_NEXT';
            pendingStatusLabel?: string;
            approvedStatusLabel?: string;
            rejectedStatusLabel?: string;
        }>;
    }>;
    isActive?: boolean;
}

type WorkflowStageKey = 'CenterOfExcellence' | 'Governance' | 'Executive';

const WORKFLOW_STAGE_ORDER: WorkflowStageKey[] = ['CenterOfExcellence', 'Governance', 'Executive'];
const STAGE_CONFIG: Record<WorkflowStageKey, { title: string; hint: string }> = {
    CenterOfExcellence: {
        title: 'Center of Excellence Review',
        hint: 'Initial governance quality and architecture review.'
    },
    Governance: {
        title: 'Governance Committee Review',
        hint: 'Risk and compliance review before executive escalation.'
    },
    Executive: {
        title: 'Executive Approval',
        hint: 'Final leadership decision for high-priority projects.'
    }
};

const ROLE_COLOR_PALETTE = ['var(--brand-primary)', '#2196f3', '#ff9800', 'var(--sterling-red)', '#4caf50', '#9c27b0'];

const emptyRoleForm = () => ({
    name: '',
    key: '',
    description: '',
    capabilities: [] as string[],
    customCapabilities: '',
    isActive: true
});

const cloneValue = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const sanitizeCapabilities = (caps: string[]) => Array.from(new Set(caps.map(cap => cap.trim()).filter(Boolean)));

const findFirstRoleWithCapability = (roleList: RoleDefinition[], capability: string): string | null => {
    const match = roleList.find(role => role.isActive !== false && (role.capabilities || []).includes(capability));
    return match?.key || null;
};

const getFallbackRoleKey = (roleList: RoleDefinition[]): string => {
    const firstActive = roleList.find(role => role.isActive !== false);
    return firstActive?.key || 'Requester';
};

const buildDefaultStage = (tier: number, stageKey: WorkflowStageKey, roleList: RoleDefinition[]) => {
    const fallbackRole = getFallbackRoleKey(roleList);
    const preferredCapability =
        stageKey === 'CenterOfExcellence'
            ? 'projects.review.coe'
            : stageKey === 'Governance'
                ? 'projects.review.governance'
                : 'projects.review.executive';

    const preferredRoleKey = findFirstRoleWithCapability(roleList, preferredCapability);
    const defaultRoleKey = preferredRoleKey || fallbackRole;

    const defaultOnReject = stageKey === 'Governance' && tier === 3 ? 'ESCALATE_TO_NEXT' : 'REJECT';

    const label = STAGE_CONFIG[stageKey].title;
    const pendingStageLabel = stageKey === 'CenterOfExcellence'
        ? 'Pending Center of Excellence'
        : stageKey === 'Governance'
            ? 'Pending Governance'
            : 'Pending Executive';

    return {
        stageKey,
        label,
        requiredRoleKeys: [defaultRoleKey],
        minApprovals: 1,
        onReject: defaultOnReject as 'REJECT' | 'ESCALATE_TO_NEXT',
        pendingStatusLabel: pendingStageLabel,
        approvedStatusLabel: `${label} Approved`,
        rejectedStatusLabel: `${label} Rejected`
    };
};

const buildDefaultWorkflowPolicy = (roleList: RoleDefinition[]): WorkflowPolicyPayload => ({
    name: 'System Default Workflow Policy',
    description: 'Default tier routing and reviewer requirements for initiative approvals.',
    aiGate: {
        rejectBelow: 1.5,
        enhancedOversightMax: 2.0
    },
    escalation: {
        forcedTierOnEscalation: 3
    },
    tiers: [
        {
            tier: 1,
            label: 'Tier 1',
            minPriorityScore: 1.0,
            maxPriorityScore: 2.5,
            stages: [buildDefaultStage(1, 'CenterOfExcellence', roleList)]
        },
        {
            tier: 2,
            label: 'Tier 2',
            minPriorityScore: 2.6,
            maxPriorityScore: 3.5,
            stages: [
                buildDefaultStage(2, 'CenterOfExcellence', roleList),
                buildDefaultStage(2, 'Governance', roleList)
            ]
        },
        {
            tier: 3,
            label: 'Tier 3',
            minPriorityScore: 3.6,
            maxPriorityScore: 5.0,
            stages: [
                buildDefaultStage(3, 'CenterOfExcellence', roleList),
                buildDefaultStage(3, 'Governance', roleList),
                buildDefaultStage(3, 'Executive', roleList)
            ]
        }
    ],
    isActive: true
});

const normalizeWorkflowPolicy = (rawPolicy: any, roleList: RoleDefinition[]): WorkflowPolicyPayload => {
    const base = buildDefaultWorkflowPolicy(roleList);
    if (!rawPolicy || typeof rawPolicy !== 'object') return base;

    const tierMap = new Map<number, any>(
        Array.isArray(rawPolicy.tiers)
            ? rawPolicy.tiers
                .map((tier: any) => [Number(tier?.tier), tier] as const)
                .filter(([tier]: readonly [number, any]) => [1, 2, 3].includes(tier))
            : []
    );

    const tiers = base.tiers.map((defaultTier) => {
        const incomingTier = tierMap.get(defaultTier.tier);
        const incomingStages = Array.isArray(incomingTier?.stages) ? incomingTier.stages : [];
        const incomingStageMap = new Map<string, any>(
            incomingStages
                .map((stage: any) => [String(stage?.stageKey || ''), stage] as const)
                .filter(([stageKey]: readonly [string, any]) => WORKFLOW_STAGE_ORDER.includes(stageKey as WorkflowStageKey))
        );

        const stages = WORKFLOW_STAGE_ORDER
            .filter((stageKey) => incomingStageMap.has(stageKey) || defaultTier.stages.some((s) => s.stageKey === stageKey))
            .map((stageKey) => {
                const fallback = defaultTier.stages.find((stage) => stage.stageKey === stageKey)
                    || buildDefaultStage(defaultTier.tier, stageKey, roleList);
                const incoming = incomingStageMap.get(stageKey) || {};
                const sourceRoleKeys = Array.isArray(incoming.requiredRoleKeys)
                    ? incoming.requiredRoleKeys
                    : fallback.requiredRoleKeys;
                const requiredRoleKeys: string[] = Array.from(new Set(
                    sourceRoleKeys
                        .map((roleKey: any) => String(roleKey || '').trim())
                        .filter((roleKey: string) => Boolean(roleKey))
                ));

                return {
                    stageKey,
                    label: String(incoming.label || fallback.label),
                    requiredRoleKeys: requiredRoleKeys.length > 0 ? requiredRoleKeys : fallback.requiredRoleKeys,
                    minApprovals: Math.max(1, Number(incoming.minApprovals || fallback.minApprovals || 1)),
                    onReject: incoming.onReject === 'ESCALATE_TO_NEXT' ? 'ESCALATE_TO_NEXT' : (fallback.onReject || 'REJECT'),
                    pendingStatusLabel: String(incoming.pendingStatusLabel || fallback.pendingStatusLabel || ''),
                    approvedStatusLabel: String(incoming.approvedStatusLabel || fallback.approvedStatusLabel || ''),
                    rejectedStatusLabel: String(incoming.rejectedStatusLabel || fallback.rejectedStatusLabel || '')
                };
            });

        return {
            tier: defaultTier.tier,
            label: String(incomingTier?.label || defaultTier.label),
            minPriorityScore: Number(incomingTier?.minPriorityScore ?? defaultTier.minPriorityScore),
            maxPriorityScore: Number(incomingTier?.maxPriorityScore ?? defaultTier.maxPriorityScore),
            stages
        };
    });

    return {
        _id: rawPolicy._id,
        name: String(rawPolicy.name || base.name),
        description: String(rawPolicy.description || base.description || ''),
        aiGate: {
            rejectBelow: Number(rawPolicy?.aiGate?.rejectBelow ?? base.aiGate.rejectBelow),
            enhancedOversightMax: Number(rawPolicy?.aiGate?.enhancedOversightMax ?? base.aiGate.enhancedOversightMax)
        },
        escalation: {
            forcedTierOnEscalation: [1, 2, 3].includes(Number(rawPolicy?.escalation?.forcedTierOnEscalation))
                ? Number(rawPolicy.escalation.forcedTierOnEscalation)
                : base.escalation.forcedTierOnEscalation
        },
        tiers,
        isActive: rawPolicy.isActive !== false
    };
};

const USERS_PAGE_SIZE = 10;

const RoleList: React.FC<{ labels: string[] }> = ({ labels }) => {
    const [open, setOpen] = useState(false);
    if (labels.length === 0) return <span style={{ opacity: 0.5 }}>None</span>;
    const visible = labels.slice(0, 2);
    const hidden = labels.slice(2);
    return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
            {visible.map((label) => (
                <span key={label} style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.8rem' }}>
                    {label}
                </span>
            ))}
            {hidden.length > 0 && (
                <span
                    style={{ position: 'relative', display: 'inline-flex' }}
                    onMouseEnter={() => setOpen(true)}
                    onMouseLeave={() => setOpen(false)}
                    onFocus={() => setOpen(true)}
                    onBlur={() => setOpen(false)}
                    tabIndex={0}
                >
                    <span
                        title={hidden.join(', ')}
                        style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.8rem', cursor: 'default' }}
                    >
                        +{hidden.length}
                    </span>
                    {open && (
                        <span
                            style={{
                                position: 'absolute',
                                zIndex: 30,
                                top: 'calc(100% + 6px)',
                                left: 0,
                                minWidth: '10rem',
                                maxWidth: '18rem',
                                padding: '0.5rem 0.65rem',
                                borderRadius: '8px',
                                background: 'var(--glass-bg)',
                                border: '1px solid var(--glass-border)',
                                boxShadow: 'var(--glass-shadow)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                lineHeight: 1.45,
                                whiteSpace: 'normal',
                            }}
                        >
                            {hidden.join(', ')}
                        </span>
                    )}
                </span>
            )}
        </div>
    );
};

const AdminUsers: React.FC<{ embedSection?: 'users' | 'organization' | 'roles' | 'workflow' }> = ({
    embedSection,
}) => {
    const { activeOrganization, refreshOrganizations, switchOrganization, user } = useAuth();
    const canManageAdmins = user?.isSuperAdmin === true;
    const [activeTab, setActiveTab] = useState<'users' | 'organization'>(
        embedSection && embedSection !== 'users' ? 'organization' : 'users'
    );
    const [organizationTab, setOrganizationTab] = useState<'profile' | 'roles' | 'workflow'>(
        embedSection === 'roles' ? 'roles' : embedSection === 'workflow' ? 'workflow' : 'profile'
    );
    const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const [users, setUsers] = useState<User[]>([]);
    const [userPage, setUserPage] = useState(1);
    const [userQuery, setUserQuery] = useState('');
    const [departments, setDepartments] = useState<Department[]>([]);
    const [roles, setRoles] = useState<RoleDefinition[]>([]);
    const [loading, setLoading] = useState(true);
    const [orgSetupLoading, setOrgSetupLoading] = useState(true);
    const [orgSetupFailed, setOrgSetupFailed] = useState(false);
    const orgSetupSeq = useRef(0);
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [editIsAdmin, setEditIsAdmin] = useState(false);
    const [editIsDisabled, setEditIsDisabled] = useState(false);
    const [editPermissions, setEditPermissions] = useState<Record<string, string[]>>({});

    const [deptForm, setDeptForm] = useState({ name: '', description: '' });
    const [, setDeptLoading] = useState(false);
    const [, setDeptFormTouched] = useState({ name: false, description: false });
    const [, setDeptSubmitAttempted] = useState(false);
    const [orgName, setOrgName] = useState('');
    const [orgLoading, setOrgLoading] = useState(false);
    const [logoLoading, setLogoLoading] = useState(false);
    const [logoBackground, setLogoBackground] = useState<string>('transparent');
    const [logoMode, setLogoMode] = useState<'dark' | 'light' | 'system' | 'all'>('all');
    const [logoSettingsLoading, setLogoSettingsLoading] = useState(false);
    const [roleForm, setRoleForm] = useState(emptyRoleForm);
    const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
    const [roleSaving, setRoleSaving] = useState(false);
    const [workflowPolicy, setWorkflowPolicy] = useState<WorkflowPolicyPayload | null>(null);
    const [workflowSaving, setWorkflowSaving] = useState(false);
    const [missingSetup, setMissingSetup] = useState({ roles: false, workflow: false });
    const [setupWizardOpen, setSetupWizardOpen] = useState(false);
    const [setupActionLoading, setSetupActionLoading] = useState(false);
    const [wizardDismissed, setWizardDismissed] = useState(false);
    const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);
    const [permissionsSaving, setPermissionsSaving] = useState(false);

    useEffect(() => {
        if (!confirmDisableOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                setConfirmDisableOpen(false);
            }
        };
        document.addEventListener('keydown', handleKeyDown, true);
        return () => document.removeEventListener('keydown', handleKeyDown, true);
    }, [confirmDisableOpen]);
    const logoInputRef = useRef<HTMLInputElement>(null);
    const logoDarkInputRef = useRef<HTMLInputElement>(null);
    const logoLightInputRef = useRef<HTMLInputElement>(null);

    const roleOptions = useMemo(() => {
        if (roles.length > 0) {
            return roles.filter(role => role.isActive !== false);
        }
        if (activeOrganization?.roles && activeOrganization.roles.length > 0) {
            return activeOrganization.roles.filter(role => role.isActive !== false);
        }
        return getOrganizationRoles(null);
    }, [activeOrganization?.roles, roles]);

    const workflowTierScoreFieldErrors = useMemo(
        () => buildWorkflowTierScoreFieldErrors(workflowPolicy?.tiers || []),
        [workflowPolicy?.tiers]
    );
    const workflowPolicyNameError = useMemo(
        () => getWorkflowPolicyNameError(workflowPolicy?.name),
        [workflowPolicy?.name]
    );
    const workflowTierScoreMessages = useMemo(() => {
        const messages = listWorkflowTierScoreValidationMessages(workflowTierScoreFieldErrors);
        if (workflowPolicyNameError) {
            return [workflowPolicyNameError, ...messages];
        }
        return messages;
    }, [workflowTierScoreFieldErrors, workflowPolicyNameError]);
    const hasWorkflowTierScoreErrors = workflowTierScoreMessages.length > 0;
    const hasWorkflowSaveErrors = hasWorkflowTierScoreErrors || Boolean(workflowPolicyNameError);

    const roleNameByKey = useMemo(() => {
        const map = new Map<string, string>();
        roleOptions.forEach((role) => map.set(role.key, role.name));
        return map;
    }, [roleOptions]);

    const getRoleColor = (roleKey: string) => {
        const index = roleOptions.findIndex(role => role.key === roleKey);
        if (index < 0) return ROLE_COLOR_PALETTE[0];
        return ROLE_COLOR_PALETTE[index % ROLE_COLOR_PALETTE.length];
    };

    const formatRoleLabel = (roleKey: string) => roleNameByKey.get(roleKey) || formatRoleLabelFromOrg(activeOrganization, roleKey);

    const sortedUsers = useMemo(() => {
        const query = userQuery.trim().toLowerCase();
        const sorted = [...users].sort((a, b) => getUserDisplayName(a, a.username).localeCompare(
            getUserDisplayName(b, b.username),
            undefined,
            { sensitivity: 'base' }
        ));
        if (!query) return sorted;
        return sorted.filter((person) => {
            const roleLabels = (person.permissions || []).flatMap((permission) => {
                const roleKeys = permission.roles || (permission.role ? [permission.role] : []);
                return roleKeys.map((roleKey) => (roleNameByKey.get(roleKey) || roleKey).toLowerCase());
            });
            const haystack = [
                getUserDisplayName(person, person.username),
                person.username,
                person.email,
                person.isAdmin || person.isSuperAdmin ? 'All Access' : '',
                person.isDisabled ? 'Disabled' : 'Active',
                ...roleLabels,
            ].join(' ').toLowerCase();
            return haystack.includes(query);
        });
    }, [users, userQuery, roleNameByKey]);
    const userPageCount = Math.max(1, Math.ceil(sortedUsers.length / USERS_PAGE_SIZE));
    const currentUserPage = Math.min(userPage, userPageCount);
    const pagedUsers = sortedUsers.slice(
        (currentUserPage - 1) * USERS_PAGE_SIZE,
        currentUserPage * USERS_PAGE_SIZE
    );
    const roleLabelsFor = (person: User) => {
        const labels = new Set<string>();
        for (const permission of person.permissions || []) {
            const roleKeys = permission.roles || (permission.role ? [permission.role] : []);
            roleKeys.forEach((roleKey) => labels.add(formatRoleLabel(roleKey)));
        }
        return Array.from(labels);
    };

    useEffect(() => {
        setUserPage(1);
    }, [userQuery]);

    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => setToast(null), 5000);
            return () => clearTimeout(timer);
        }
    }, [toast]);

    useEffect(() => {
        if (activeOrganization?._id) {
            fetchData();
        }
    }, [activeOrganization?._id]);

    useEffect(() => {
        if (embedSection === 'roles') {
            setOrganizationTab('roles');
            if (missingSetup.roles && !wizardDismissed) {
                setSetupWizardOpen(true);
            }
            return;
        }
        if (embedSection === 'users') {
            return;
        }
        if ((missingSetup.roles || missingSetup.workflow) && !wizardDismissed) {
            setActiveTab('organization');
            setOrganizationTab(missingSetup.roles ? 'roles' : 'workflow');
            setSetupWizardOpen(true);
        }
    }, [embedSection, missingSetup.roles, missingSetup.workflow, wizardDismissed]);

    useEffect(() => {
        if (activeOrganization?.name) setOrgName(activeOrganization.name);
        if (activeOrganization?.logoBackground !== undefined) setLogoBackground(activeOrganization.logoBackground || 'transparent');
        if (activeOrganization?.logoMode) setLogoMode(activeOrganization.logoMode);
    }, [activeOrganization?.name, activeOrganization?.logoBackground, activeOrganization?.logoMode]);

    const loadOrgSetup = async () => {
        const seq = ++orgSetupSeq.current;
        setOrgSetupLoading(true);
        setOrgSetupFailed(false);

        const applySetup = (
            deptsRes: PromiseSettledResult<any>,
            rolesRes: PromiseSettledResult<any>,
            workflowRes: PromiseSettledResult<any>
        ) => {
            if (seq !== orgSetupSeq.current) return false;
            const departmentsOk = deptsRes.status === 'fulfilled';
            const rolesOk = rolesRes.status === 'fulfilled';

            if (departmentsOk) {
                const departmentList = deptsRes.value?.data;
                setDepartments(Array.isArray(departmentList) ? departmentList : []);
            }
            if (rolesOk) {
                const roleList: RoleDefinition[] = Array.isArray(rolesRes.value?.data) ? rolesRes.value.data : [];
                setRoles(roleList);
                const hasActiveRoles = roleList.some(role => role.isActive !== false);
                setMissingSetup(prev => ({ ...prev, roles: !hasActiveRoles }));
                if (hasActiveRoles) {
                    setSetupWizardOpen(false);
                }
            }
            if (workflowRes.status === 'fulfilled') {
                const rawPolicy = workflowRes.value?.data?.policy || workflowRes.value?.data || null;
                const roleList: RoleDefinition[] = rolesOk && Array.isArray(rolesRes.value?.data)
                    ? rolesRes.value.data
                    : getOrganizationRoles(activeOrganization);
                setWorkflowPolicy(normalizeWorkflowPolicy(rawPolicy, roleList));
                const hasWorkflowPolicy = !!rawPolicy && Array.isArray(rawPolicy.tiers) && rawPolicy.tiers.length > 0;
                setMissingSetup(prev => ({ ...prev, workflow: !hasWorkflowPolicy }));
                if (hasWorkflowPolicy) setWizardDismissed(false);
            }

            return departmentsOk && rolesOk;
        };

        const attempt = async () => {
            const [deptsRes, rolesRes, workflowRes] = await Promise.allSettled([
                api.get('/departments'),
                api.get('/roles'),
                api.get('/workflow-policy')
            ]);
            return applySetup(deptsRes, rolesRes, workflowRes);
        };

        try {
            let ready = await attempt();
            if (seq !== orgSetupSeq.current) return;
            if (!ready) ready = await attempt();
            if (seq !== orgSetupSeq.current) return;
            if (!ready) setOrgSetupFailed(true);
        } catch (error) {
            console.error(error);
            if (seq === orgSetupSeq.current) setOrgSetupFailed(true);
        } finally {
            if (seq === orgSetupSeq.current) setOrgSetupLoading(false);
        }
    };

    const fetchData = async () => {
        setLoading(true);
        const loadUsers = async () => {
            const loadOnce = () => api.get('/users');
            try {
                const usersRes = await loadOnce();
                setUsers(Array.isArray(usersRes.data) ? usersRes.data : []);
            } catch (error) {
                try {
                    const usersRes = await loadOnce();
                    setUsers(Array.isArray(usersRes.data) ? usersRes.data : []);
                } catch (retryError) {
                    console.error(retryError || error);
                }
            } finally {
                setLoading(false);
            }
        };
        await Promise.all([loadUsers(), loadOrgSetup()]);
    };

    const handleEditClick = (person: User) => {
        if (departments.length === 0) {
            void loadOrgSetup();
        }
        setEditingUser(person);
        setConfirmDisableOpen(false);
        setEditIsAdmin(person.isAdmin || false);
        setEditIsDisabled(person.isDisabled === true);
        const permMap: Record<string, string[]> = {};
        person.permissions.forEach(p => {
            const deptId = typeof p.department === 'string' ? p.department : p.department._id;
            permMap[deptId] = p.roles || (p.role ? [p.role] : []);
        });
        setEditPermissions(permMap);
    };

    const handleRoleToggle = (deptId: string, role: string) => {
        setEditPermissions(prev => {
            const currentRoles = prev[deptId] || [];
            const hasRole = currentRoles.includes(role);

            let newRoles: string[];
            if (hasRole) {
                newRoles = currentRoles.filter(r => r !== role);
            } else {
                newRoles = [...currentRoles, role];
            }

            const next = { ...prev };
            if (newRoles.length === 0) {
                delete next[deptId];
            } else {
                next[deptId] = newRoles;
            }
            return next;
        });
    };

    // Disabling an account locks the user out immediately, so it needs an explicit
    // confirmation. Re-enabling and other permission edits save without one.
    const isDisablingAccount = Boolean(editingUser && editIsDisabled && editingUser.isDisabled !== true);

    const handleSaveClick = () => {
        if (!editingUser || permissionsSaving) return;
        if (isDisablingAccount) {
            setConfirmDisableOpen(true);
            return;
        }
        void savePermissions();
    };

    const closeEditUser = () => {
        setConfirmDisableOpen(false);
        setEditingUser(null);
    };

    const savePermissions = async () => {
        if (!editingUser || permissionsSaving) return;
        const permissions = Object.entries(editPermissions).map(([deptId, roles]) => ({
            department: deptId,
            roles: roles
        }));
        setPermissionsSaving(true);
        try {
            await api.patch('/users/role', {
                userId: editingUser._id,
                ...(canManageAdmins ? { isAdmin: editIsAdmin } : {}),
                isDisabled: editIsDisabled,
                permissions: permissions
            });
            setConfirmDisableOpen(false);
            setEditingUser(null);
            fetchData();
            setToast({ type: 'success', text: 'Permissions updated successfully.' });
        } catch (error: unknown) {
            const message = axios.isAxiosError(error)
                && typeof error.response?.data === 'object'
                && error.response?.data
                && 'error' in error.response.data
                && typeof (error.response.data as { error?: unknown }).error === 'string'
                ? (error.response.data as { error: string }).error
                : 'Failed to update permissions';
            setConfirmDisableOpen(false);
            setToast({ type: 'error', text: message });
        } finally {
            setPermissionsSaving(false);
        }
    };

    const isEditingSelf = Boolean(editingUser && user && editingUser._id === user.id);
    const isEditingSuperAdmin = editingUser?.isSuperAdmin === true;
    // Disabling an administrator is reserved for a Superadmin, same as Global Admin.
    const canChangeAccountStatus = !isEditingSelf && !isEditingSuperAdmin && (canManageAdmins || !editingUser?.isAdmin);

    const handleCreateDept = async (e: React.FormEvent) => {
        e.preventDefault();
        setDeptSubmitAttempted(true);
        setDeptFormTouched({ name: true, description: true });

        const name = normalizeDepartmentName(deptForm.name);
        const description = deptForm.description.trim();
        const nameError = getDepartmentNameLengthError(name);
        const descriptionError = getDepartmentDescriptionLengthError(description);
        const duplicateError = findDuplicateDepartmentName(departments, name);
        const validationError = nameError || descriptionError || duplicateError;

        if (validationError) {
            if (validationError) setToast({ type: 'error', text: validationError });
            return;
        }

        setDeptLoading(true);
        try {
            await api.post('/departments', {
                name,
                description: description || undefined
            });
            setDeptForm({ name: '', description: '' });
            setDeptFormTouched({ name: false, description: false });
            setDeptSubmitAttempted(false);
            fetchData();
            setToast({ type: 'success', text: 'Department created.' });
        } catch (error: unknown) {
            const message = axios.isAxiosError(error)
                && typeof error.response?.data === 'object'
                && error.response?.data
                && 'error' in error.response.data
                && typeof (error.response.data as { error?: unknown }).error === 'string'
                ? (error.response.data as { error: string }).error
                : 'Failed to create department.';
            setToast({ type: 'error', text: message });
        } finally {
            setDeptLoading(false);
        }
    };

    const handleDeleteDept = async (id: string) => {
        if (!window.confirm('Delete this department? Users assigned to it might lose access.')) return;
        try {
            const safeId = toSafeObjectId(id);
            if (!safeId) {
                setToast({ type: 'error', text: 'Invalid department' });
                return;
            }
            await api.delete('/departments/' + safeId);
            fetchData();
            setToast({ type: 'success', text: 'Department deleted.' });
        } catch {
            setToast({ type: 'error', text: 'Failed to delete department' });
        }
    };
    const handleSaveOrgName = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!orgName.trim()) return;
        setOrgLoading(true);
        try {
            await api.patch('/organizations/current', { name: orgName.trim() });
            const orgs = await refreshOrganizations();
            const updated = orgs.find(o => o._id === activeOrganization?._id);
            if (updated) switchOrganization(updated);
            setToast({ type: 'success', text: 'Organization name saved' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to update organization name' });
        } finally {
            setOrgLoading(false);
        }
    };

    const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>, variant?: 'dark' | 'light') => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            setToast({ type: 'error', text: 'Please select an image file (PNG, JPG, GIF, or WebP)' });
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            setToast({ type: 'error', text: 'Image must be under 2MB' });
            return;
        }
        setLogoLoading(true);
        try {
            const formData = new FormData();
            formData.append('logo', file);
            const url = variant ? `/organizations/current/logo?variant=${variant}` : '/organizations/current/logo';
            await api.post(url, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const orgs = await refreshOrganizations();
            const updated = orgs.find(o => o._id === activeOrganization?._id);
            if (updated) switchOrganization(updated);
            setToast({ type: 'success', text: 'Logo uploaded successfully' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to upload logo' });
        } finally {
            setLogoLoading(false);
            e.target.value = '';
        }
    };

    const handleRemoveLogo = async (variant?: 'dark' | 'light') => {
        const hasLogo = variant
            ? (variant === 'dark' ? activeOrganization?.logoDark : activeOrganization?.logoLight)
            : activeOrganization?.logo;
        if (!hasLogo) return;
        const label = variant ? (variant === 'dark' ? 'Dark theme logo' : 'Light theme logo') : 'organization logo';
        if (!window.confirm(`Remove the ${label}?`)) return;
        setLogoLoading(true);
        try {
            const url = variant ? `/organizations/current/logo?variant=${variant}` : '/organizations/current/logo';
            await api.delete(url);
            const orgs = await refreshOrganizations();
            const updated = orgs.find(o => o._id === activeOrganization?._id);
            if (updated) switchOrganization(updated);
            setToast({ type: 'success', text: 'Logo removed successfully' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to remove logo' });
        } finally {
            setLogoLoading(false);
        }
    };

    const handleSaveLogoSettings = async () => {
        setLogoSettingsLoading(true);
        try {
            await api.patch('/organizations/current', { logoBackground, logoMode });
            const orgs = await refreshOrganizations();
            const updated = orgs.find(o => o._id === activeOrganization?._id);
            if (updated) switchOrganization(updated);
            setToast({ type: 'success', text: 'Display options saved' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to update logo settings' });
        } finally {
            setLogoSettingsLoading(false);
        }
    };

    const refreshActiveOrganizationContext = async () => {
        const orgs = await refreshOrganizations();
        const updated = orgs.find(o => o._id === activeOrganization?._id);
        if (updated) switchOrganization(updated);
    };

    const resetRoleForm = () => {
        setEditingRoleId(null);
        setRoleForm(emptyRoleForm());
    };

    const handleStartEditRole = (role: RoleDefinition) => {
        const roleId = role._id || '';
        if (!roleId) {
            setToast({ type: 'error', text: 'This role cannot be edited (missing id). Refresh and try again.' });
            return;
        }
        const { known, custom } = partitionCapabilities(role.capabilities || []);
        setEditingRoleId(roleId);
        setRoleForm({
            name: role.name || '',
            key: role.key || '',
            description: role.description || '',
            capabilities: known,
            customCapabilities: custom.join(', '),
            isActive: role.isActive !== false
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleSaveRole = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!roleForm.name.trim()) return;
        setRoleSaving(true);
        try {
            const manualCapabilities = roleForm.customCapabilities
                .split(',')
                .map((capability) => capability.trim())
                .filter(Boolean);
            const capabilities = sanitizeCapabilities([
                ...roleForm.capabilities,
                ...manualCapabilities
            ]);

            if (editingRoleId) {
                const safeRoleId = toSafeResourceKey(editingRoleId);
                if (!safeRoleId) {
                    setToast({ type: 'error', text: 'Invalid role' });
                    return;
                }
                await api.patch('/roles/' + safeRoleId, {
                    name: roleForm.name.trim(),
                    description: roleForm.description.trim() || undefined,
                    capabilities,
                    isActive: roleForm.isActive
                });
            } else {
                await api.post('/roles', {
                    name: roleForm.name.trim(),
                    key: roleForm.key.trim() || undefined,
                    description: roleForm.description.trim() || undefined,
                    capabilities,
                    isActive: roleForm.isActive
                });
            }
            resetRoleForm();
            await fetchData();
            await refreshActiveOrganizationContext();
            setToast({ type: 'success', text: editingRoleId ? 'Role updated successfully' : 'Role created successfully' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || (editingRoleId ? 'Failed to update role' : 'Failed to create role') });
        } finally {
            setRoleSaving(false);
        }
    };

    const handleDeleteRole = async (role: RoleDefinition) => {
        if (role.isSystem) {
            setToast({ type: 'error', text: 'System roles cannot be deleted. Edit their permissions or deactivate the role instead.' });
            return;
        }
        if (!window.confirm(`Delete role "${role.name}"? It will be removed from users and workflow stages.`)) return;
        try {
            const safeRoleId = toSafeResourceKey(role._id || role.key);
            if (!safeRoleId) {
                setToast({ type: 'error', text: 'Invalid role' });
                return;
            }
            await api.delete('/roles/' + safeRoleId);
            if (editingRoleId && (role._id === editingRoleId)) resetRoleForm();
            await fetchData();
            await refreshActiveOrganizationContext();
            setToast({ type: 'success', text: 'Role deleted successfully' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to delete role' });
        }
    };

    const handleToggleRoleCapability = (capabilityKey: string) => {
        setRoleForm((prev) => {
            const exists = prev.capabilities.includes(capabilityKey);
            return {
                ...prev,
                capabilities: exists
                    ? prev.capabilities.filter((cap) => cap !== capabilityKey)
                    : [...prev.capabilities, capabilityKey]
            };
        });
    };

    const handleApplyDefaultWorkflowTemplate = () => {
        setWorkflowPolicy(buildDefaultWorkflowPolicy(roleOptions));
    };

    const updateWorkflowPolicyDraft = (updater: (draft: WorkflowPolicyPayload) => void) => {
        setWorkflowPolicy(prev => {
            const base = prev ? cloneValue(prev) : buildDefaultWorkflowPolicy(roleOptions);
            updater(base);
            return base;
        });
    };

    const updateTierField = (
        tierNumber: number,
        field: 'label' | 'minPriorityScore' | 'maxPriorityScore',
        value: string | number
    ) => {
        updateWorkflowPolicyDraft((draft) => {
            const tier = draft.tiers.find(t => t.tier === tierNumber);
            if (!tier) return;
            if (field === 'label') {
                tier.label = String(value);
                return;
            }
            const num = Number(value);
            if (!Number.isNaN(num) && num < 0) return;
            tier[field] = num;
        });
    };

    const isStageEnabled = (tierNumber: number, stageKey: WorkflowStageKey) => {
        const tier = workflowPolicy?.tiers.find(t => t.tier === tierNumber);
        return !!tier?.stages.some(stage => stage.stageKey === stageKey);
    };

    const toggleTierStage = (tierNumber: number, stageKey: WorkflowStageKey) => {
        updateWorkflowPolicyDraft((draft) => {
            const tier = draft.tiers.find(t => t.tier === tierNumber);
            if (!tier) return;

            const existingIndex = tier.stages.findIndex(stage => stage.stageKey === stageKey);
            if (existingIndex >= 0) {
                tier.stages.splice(existingIndex, 1);
            } else {
                tier.stages.push(buildDefaultStage(tierNumber, stageKey, roleOptions));
            }

            tier.stages.sort((a, b) => {
                const aIndex = WORKFLOW_STAGE_ORDER.indexOf(a.stageKey as WorkflowStageKey);
                const bIndex = WORKFLOW_STAGE_ORDER.indexOf(b.stageKey as WorkflowStageKey);
                return aIndex - bIndex;
            });
        });
    };

    const updateTierStageField = (
        tierNumber: number,
        stageKey: WorkflowStageKey,
        field: 'label' | 'minApprovals' | 'onReject',
        value: string | number
    ) => {
        updateWorkflowPolicyDraft((draft) => {
            const tier = draft.tiers.find(t => t.tier === tierNumber);
            const stage = tier?.stages.find(s => s.stageKey === stageKey);
            if (!stage) return;

            if (field === 'label') {
                stage.label = String(value);
                return;
            }
            if (field === 'minApprovals') {
                stage.minApprovals = Math.max(1, Number(value || 1));
                return;
            }
            stage.onReject = value === 'ESCALATE_TO_NEXT' ? 'ESCALATE_TO_NEXT' : 'REJECT';
        });
    };

    const toggleTierStageRole = (tierNumber: number, stageKey: WorkflowStageKey, roleKey: string) => {
        updateWorkflowPolicyDraft((draft) => {
            const tier = draft.tiers.find(t => t.tier === tierNumber);
            const stage = tier?.stages.find(s => s.stageKey === stageKey);
            if (!stage) return;

            const current = new Set(stage.requiredRoleKeys || []);
            if (current.has(roleKey)) {
                if (current.size === 1) return;
                current.delete(roleKey);
            } else {
                current.add(roleKey);
            }

            stage.requiredRoleKeys = Array.from(current);
        });
    };

    const handleSetupNow = async () => {
        setSetupActionLoading(true);
        try {
            await api.get('/roles');
            if (missingSetup.workflow) {
                await api.post('/workflow-policy/reset');
            }
            await fetchData();
            await refreshActiveOrganizationContext();
            setSetupWizardOpen(false);
            setWizardDismissed(false);
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to initialize governance setup' });
        } finally {
            setSetupActionLoading(false);
        }
    };

    const handleResetWorkflowPolicy = async () => {
        if (!window.confirm('Reset workflow policy to the system default template?')) return;
        setWorkflowSaving(true);
        try {
            await api.post('/workflow-policy/reset');
            await fetchData();
            setToast({ type: 'success', text: 'Workflow policy reset successfully.' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to reset workflow policy' });
        } finally {
            setWorkflowSaving(false);
        }
    };

    const handleSaveWorkflowPolicy = async () => {
        if (!workflowPolicy) {
            setToast({ type: 'error', text: 'Workflow policy is not loaded yet.' });
            return;
        }

        const emptyTier = workflowPolicy.tiers.find(tier => !Array.isArray(tier.stages) || tier.stages.length === 0);
        if (emptyTier) {
            setToast({ type: 'error', text: `Tier ${emptyTier.tier} must include at least one review stage.` });
            return;
        }

        const invalidStage = workflowPolicy.tiers
            .flatMap(tier => tier.stages.map(stage => ({ tier: tier.tier, stage })))
            .find(({ stage }) => !Array.isArray(stage.requiredRoleKeys) || stage.requiredRoleKeys.length === 0);
        if (invalidStage) {
            setToast({ type: 'error', text: `Each stage needs at least one reviewer role. Tier ${invalidStage.tier}, stage ${invalidStage.stage.label}.` });
            return;
        }

        if (hasWorkflowTierScoreValidationErrors(workflowPolicy.tiers)) {
            setToast({ type: 'error', text: 'Fix workflow configuration before saving: ' + workflowTierScoreMessages[0] });
            return;
        }

        if (getWorkflowPolicyNameError(workflowPolicy.name)) {
            setToast({ type: 'error', text: getWorkflowPolicyNameError(workflowPolicy.name) as string });
            return;
        }

        setWorkflowSaving(true);
        try {
            await api.put('/workflow-policy', workflowPolicy);
            const workflowRes = await api.get('/workflow-policy');
            const refreshedPolicy = normalizeWorkflowPolicy(workflowRes.data?.policy || workflowRes.data || {}, roleOptions);
            setWorkflowPolicy(refreshedPolicy);
            setToast({ type: 'success', text: 'Workflow policy saved successfully.' });
        } catch (err: any) {
            setToast({ type: 'error', text: err.response?.data?.error || 'Failed to save workflow policy' });
        } finally {
            setWorkflowSaving(false);
        }
    };

    void handleCreateDept;
    void handleDeleteDept;

    if (!activeOrganization?.isAdmin) {
        return <div className="glass-panel">Access Denied</div>;
    }

    if (loading) return <div className="glass-panel">Loading Organization Data...</div>;

    return (
        <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
            {toast && (
                <div className="fixed right-6 top-6 z-[100] flex min-w-[320px] max-w-md items-start justify-between gap-4 rounded-xl border bg-surface p-4 shadow-2xl transition-all" style={{ borderColor: toast.type === 'error' ? 'rgba(244, 67, 54, 0.2)' : 'rgba(46, 204, 113, 0.2)', backgroundColor: 'var(--glass-bg)', backdropFilter: 'blur(12px)' }}>
                    <div className="flex items-start gap-3">
                        <span style={{ color: toast.type === 'error' ? '#f44336' : '#2ecc71', marginTop: '2px', fontSize: '1.2rem', lineHeight: 1 }}>
                            {toast.type === 'error' ? '⚠' : '✓'}
                        </span>
                        <span style={{ fontSize: '13.5px', fontWeight: 500, color: toast.type === 'error' ? '#f44336' : '#2ecc71' }}>
                            {toast.text}
                        </span>
                    </div>
                    <button type="button" onClick={() => setToast(null)} style={{ background: 'none', border: 'none', fontSize: '1.2rem', color: 'var(--text-secondary)', cursor: 'pointer', lineHeight: 1 }}>×</button>
                </div>
            )}

            {!embedSection && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
                <h2 style={{ margin: 0 }}>Settings</h2>
                <div style={{ display: 'flex', gap: '0.4rem', background: 'var(--glass-bg)', padding: '0.25rem', borderRadius: '10px', border: '1px solid var(--glass-border)' }}>
                    <button
                        onClick={() => setActiveTab('users')}
                        style={{
                            background: activeTab === 'users' ? 'var(--brand-primary)' : 'transparent',
                            color: activeTab === 'users' ? 'white' : 'var(--text-secondary)',
                            border: 'none', padding: '0.35rem 1rem',
                            borderRadius: '8px', cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s', fontSize: '0.9rem'
                        }}
                    >
                        Users
                    </button>
                    <button
                        onClick={() => setActiveTab('organization')}
                        style={{
                            background: activeTab === 'organization' ? 'var(--brand-primary)' : 'transparent',
                            color: activeTab === 'organization' ? 'white' : 'var(--text-secondary)',
                            border: 'none', padding: '0.35rem 1rem',
                            borderRadius: '8px', cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s', fontSize: '0.9rem'
                        }}
                    >
                        Organization
                    </button>
                </div>
            </div>
            )}

            {activeTab === 'organization' ? (
                <div>
                    {(missingSetup.roles || (missingSetup.workflow && !embedSection)) && (
                        <div className="glass-panel" style={{ border: '1px solid rgba(255, 152, 0, 0.4)', marginBottom: '1rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                                <div>
                                    <div style={{ fontWeight: 700, color: '#ffb74d', marginBottom: '0.35rem' }}>Setup Required</div>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                                        {missingSetup.roles && missingSetup.workflow && !embedSection
                                            ? 'This organization is missing role catalog and workflow policy setup.'
                                            : missingSetup.roles
                                                ? 'This organization is missing role catalog setup.'
                                                : 'This organization is missing workflow policy setup.'}
                                    </div>
                                </div>
                                <button type="button" className="btn-primary" onClick={() => setSetupWizardOpen(true)}>
                                    Open Setup Wizard
                                </button>
                            </div>
                        </div>
                    )}

                    {!embedSection && (
                    <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => setOrganizationTab('profile')}
                            style={{
                                background: organizationTab === 'profile' ? 'var(--brand-primary)' : 'var(--glass-bg)',
                                color: organizationTab === 'profile' ? 'white' : 'var(--text-primary)',
                                border: '1px solid',
                                borderColor: organizationTab === 'profile' ? 'var(--brand-primary)' : 'var(--glass-border)',
                                borderRadius: '999px',
                                padding: '0.35rem 1.2rem',
                                cursor: 'pointer',
                                fontWeight: 500,
                                fontSize: '0.85rem',
                                transition: 'all 0.2s'
                            }}
                        >
                            Profile
                        </button>
                        <button
                            type="button"
                            onClick={() => setOrganizationTab('roles')}
                            style={{
                                background: organizationTab === 'roles' ? 'var(--brand-primary)' : 'var(--glass-bg)',
                                color: organizationTab === 'roles' ? 'white' : 'var(--text-primary)',
                                border: '1px solid',
                                borderColor: organizationTab === 'roles' ? 'var(--brand-primary)' : 'var(--glass-border)',
                                borderRadius: '999px',
                                padding: '0.35rem 1.2rem',
                                cursor: 'pointer',
                                fontWeight: 500,
                                fontSize: '0.85rem',
                                transition: 'all 0.2s'
                            }}
                        >
                            Roles
                        </button>
                        <button
                            type="button"
                            onClick={() => setOrganizationTab('workflow')}
                            style={{
                                background: organizationTab === 'workflow' ? 'var(--brand-primary)' : 'var(--glass-bg)',
                                color: organizationTab === 'workflow' ? 'white' : 'var(--text-primary)',
                                border: '1px solid',
                                borderColor: organizationTab === 'workflow' ? 'var(--brand-primary)' : 'var(--glass-border)',
                                borderRadius: '999px',
                                padding: '0.35rem 1.2rem',
                                cursor: 'pointer',
                                fontWeight: 500,
                                fontSize: '0.85rem',
                                transition: 'all 0.2s'
                            }}
                        >
                            Workflow
                        </button>
                    </div>
                    )}

                    {organizationTab === 'profile' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem', alignItems: 'start' }}>
                                {/* Fixed standard form layout so the input doesn't stretch vertically */}
                                <div className="glass-panel">
                                    <h3 style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: '1.25rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--glass-border)' }}>Organization Name</h3>
                                    <form onSubmit={handleSaveOrgName} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'flex-start' }}>
                                        <input
                                            value={orgName}
                                            onChange={e => setOrgName(e.target.value)}
                                            placeholder="e.g. Acme Corp"
                                            required
                                            style={{ width: '100%', padding: '0.5rem 0.75rem', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', borderRadius: '8px', fontSize: '0.95rem', height: '40px' }}
                                        />
                                        <button type="submit" className="btn-primary" disabled={orgLoading} style={{ padding: '0 1.5rem', height: '40px' }}>
                                            {orgLoading ? 'Saving...' : 'Save Name'}
                                        </button>
                                    </form>
                                </div>

                                <div className="glass-panel">
                                    <h3 style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: '1.25rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--glass-border)' }}>
                                        {logoMode === 'all' ? 'Organization Logo' : 'Theme-specific logos'}
                                    </h3>
                                    {logoMode === 'all' ? (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
                                            {activeOrganization?.logo ? (
                                                <div style={{ flexShrink: 0 }}>
                                                    <img src={getLogoUrl(activeOrganization.logo) || ''} alt={activeOrganization.name} style={{ width: 80, height: 80, objectFit: 'contain', borderRadius: '10px', background: 'rgba(255,255,255,0.06)', padding: '8px', boxSizing: 'border-box' }} />
                                                </div>
                                            ) : (
                                                <div style={{ width: 80, height: 80, borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '2px dashed var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '1.8rem', flexShrink: 0 }}>🖼️</div>
                                            )}
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/jpg,image/gif,image/webp" onChange={(e) => handleLogoUpload(e)} style={{ display: 'none' }} />
                                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                                                    <button type="button" onClick={() => logoInputRef.current?.click()} className="btn-primary" disabled={logoLoading} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                                                        {logoLoading ? 'Uploading...' : (activeOrganization?.logo ? 'Change Logo' : 'Upload Logo')}
                                                    </button>
                                                    {activeOrganization?.logo && (
                                                        <button type="button" onClick={() => handleRemoveLogo()} disabled={logoLoading} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', background: 'rgba(244, 67, 54, 0.15)', border: '1px solid rgba(244, 67, 54, 0.4)', color: '#f44336', borderRadius: '8px', cursor: 'pointer', fontWeight: 500 }}>Remove</button>
                                                    )}
                                                </div>
                                                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>PNG, JPG, GIF or WebP. Max 2MB.</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                                    {activeOrganization?.logoDark ? (
                                                        <img src={getLogoUrl(activeOrganization.logoDark) || ''} alt="Dark" style={{ width: 48, height: 48, objectFit: 'contain', borderRadius: '8px', background: '#1a1a2e', padding: '6px' }} />
                                                    ) : (
                                                        <div style={{ width: 48, height: 48, borderRadius: '8px', background: '#1a1a2e', border: '2px dashed var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '1.2rem' }}>🌙</div>
                                                    )}
                                                    <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>Dark theme logo</div>
                                                </div>
                                                <div>
                                                    <input ref={logoDarkInputRef} type="file" accept="image/png,image/jpeg,image/jpg,image/gif,image/webp" onChange={(e) => handleLogoUpload(e, 'dark')} style={{ display: 'none' }} />
                                                    <button type="button" onClick={() => logoDarkInputRef.current?.click()} className="btn-primary" disabled={logoLoading} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', marginRight: '0.5rem' }}>
                                                        {activeOrganization?.logoDark ? 'Change' : 'Upload'}
                                                    </button>
                                                    {activeOrganization?.logoDark && (
                                                        <button type="button" onClick={() => handleRemoveLogo('dark')} disabled={logoLoading} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', background: 'rgba(244, 67, 54, 0.15)', border: '1px solid rgba(244, 67, 54, 0.4)', color: '#f44336', borderRadius: '8px', cursor: 'pointer' }}>Remove</button>
                                                    )}
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                                    {activeOrganization?.logoLight ? (
                                                        <img src={getLogoUrl(activeOrganization.logoLight) || ''} alt="Light" style={{ width: 48, height: 48, objectFit: 'contain', borderRadius: '8px', background: '#f5f5f5', padding: '6px' }} />
                                                    ) : (
                                                        <div style={{ width: 48, height: 48, borderRadius: '8px', background: '#f5f5f5', border: '2px dashed var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '1.2rem' }}>☀️</div>
                                                    )}
                                                    <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>Light theme logo</div>
                                                </div>
                                                <div>
                                                    <input ref={logoLightInputRef} type="file" accept="image/png,image/jpeg,image/jpg,image/gif,image/webp" onChange={(e) => handleLogoUpload(e, 'light')} style={{ display: 'none' }} />
                                                    <button type="button" onClick={() => logoLightInputRef.current?.click()} className="btn-primary" disabled={logoLoading} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', marginRight: '0.5rem' }}>
                                                        {activeOrganization?.logoLight ? 'Change' : 'Upload'}
                                                    </button>
                                                    {activeOrganization?.logoLight && (
                                                        <button type="button" onClick={() => handleRemoveLogo('light')} disabled={logoLoading} style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', background: 'rgba(244, 67, 54, 0.15)', border: '1px solid rgba(244, 67, 54, 0.4)', color: '#f44336', borderRadius: '8px', cursor: 'pointer' }}>Remove</button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="glass-panel">
                                <h3 style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: '1.25rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--glass-border)' }}>Logo display options</h3>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '2rem', marginBottom: '1.5rem' }}>
                                    <div>
                                        <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>Show logo in</div>
                                        <select
                                            value={logoMode}
                                            onChange={e => setLogoMode(e.target.value as 'dark' | 'light' | 'system' | 'all')}
                                            style={{ height: '40px', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', fontSize: '0.9rem', width: '100%' }}
                                        >
                                            <option value="all">All themes (always)</option>
                                            <option value="dark">Dark mode only</option>
                                            <option value="light">Light mode only</option>
                                            <option value="system">Follow system preference</option>
                                        </select>
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>Background</div>
                                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                            <select
                                                value={logoBackground === 'transparent' ? 'transparent' : 'custom'}
                                                onChange={e => {
                                                    setLogoBackground(e.target.value === 'transparent' ? 'transparent' : '#1a1a2e');
                                                }}
                                                style={{ height: '40px', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                                            >
                                                <option value="transparent">Transparent</option>
                                                <option value="custom">Custom color</option>
                                            </select>
                                            {logoBackground !== 'transparent' && (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                    <input
                                                        type="color"
                                                        value={logoBackground.startsWith('#') ? logoBackground : '#1a1a2e'}
                                                        onChange={e => setLogoBackground(e.target.value)}
                                                        style={{ width: 40, height: 40, padding: 2, border: '1px solid var(--glass-border)', borderRadius: '8px', cursor: 'pointer', background: 'transparent' }}
                                                    />
                                                    <input
                                                        type="text"
                                                        value={logoBackground}
                                                        onChange={e => setLogoBackground(e.target.value)}
                                                        placeholder="#1a1a2e"
                                                        style={{ height: '40px', width: 100, padding: '0.5rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleSaveLogoSettings}
                                    disabled={logoSettingsLoading}
                                    className="btn-primary"
                                    style={{ padding: '0 1.5rem', height: '40px', fontSize: '0.9rem' }}
                                >
                                    {logoSettingsLoading ? 'Saving...' : 'Save display options'}
                                </button>
                            </div>
                        </div>
                    )}

                    {organizationTab === 'roles' && (
                        <div className="glass-panel" style={{ maxWidth: '960px' }}>
                            <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
                                Roles are bundles of granular capabilities (dotted keys like <code>cases.submit</code>).
                                Assign Mosaic case access, task work, and decisions.
                                System roles can be edited; they cannot be deleted.
                            </div>
                            <div style={{ padding: '1.25rem', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)', borderRadius: '12px', marginBottom: '1.5rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                        {editingRoleId ? 'Edit role' : 'Create role'}
                                    </div>
                                    {editingRoleId && (
                                        <button
                                            type="button"
                                            onClick={resetRoleForm}
                                            style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', borderRadius: '6px', cursor: 'pointer' }}
                                        >
                                            Cancel edit
                                        </button>
                                    )}
                                </div>
                                <form onSubmit={handleSaveRole} style={{ display: 'grid', gap: '1rem' }}>
                                    <input
                                        value={roleForm.name}
                                        onChange={(e) => setRoleForm(prev => ({ ...prev, name: e.target.value }))}
                                        placeholder="Role name (e.g. Risk Reviewer)"
                                        required
                                        style={{ width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)' }}
                                    />
                                    <input
                                        value={roleForm.key}
                                        onChange={(e) => setRoleForm(prev => ({ ...prev, key: e.target.value }))}
                                        placeholder="Role key (optional, auto-generated)"
                                        disabled={Boolean(editingRoleId)}
                                        style={{ width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: editingRoleId ? 'rgba(255,255,255,0.02)' : 'var(--glass-bg)', color: 'var(--text-primary)', opacity: editingRoleId ? 0.7 : 1 }}
                                    />
                                    <input
                                        value={roleForm.description}
                                        onChange={(e) => setRoleForm(prev => ({ ...prev, description: e.target.value }))}
                                        placeholder="Description (optional)"
                                        style={{ width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)' }}
                                    />

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                                        <input
                                            type="checkbox"
                                            checked={roleForm.isActive}
                                            onChange={(e) => setRoleForm(prev => ({ ...prev, isActive: e.target.checked }))}
                                        />
                                        Role is active (inactive roles cannot be newly assigned)
                                    </label>

                                    <div style={{ display: 'grid', gap: '1rem', marginTop: '0.5rem' }}>
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>Privileges</div>
                                        {CAPABILITY_GROUPS.map((group) => (
                                            <div key={group.id} style={{ display: 'grid', gap: '0.75rem' }}>
                                                <div>
                                                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>{group.title}</div>
                                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{group.description}</div>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.75rem' }}>
                                                    {group.capabilities.map((preset) => {
                                                        const selected = roleForm.capabilities.includes(preset.key);
                                                        return (
                                                            <label key={preset.key} style={{
                                                                display: 'flex',
                                                                alignItems: 'flex-start',
                                                                gap: '0.5rem',
                                                                border: '1px solid var(--glass-border)',
                                                                borderRadius: '8px',
                                                                padding: '0.75rem',
                                                                cursor: 'pointer',
                                                                background: selected ? 'rgba(34, 139, 230, 0.08)' : 'rgba(255,255,255,0.02)'
                                                            }}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selected}
                                                                    onChange={() => handleToggleRoleCapability(preset.key)}
                                                                    style={{ marginTop: '0.15rem' }}
                                                                />
                                                                <span>
                                                                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.8rem', color: 'var(--text-primary)' }}>{preset.label}</span>
                                                                    <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-secondary)', fontFamily: 'ui-monospace, monospace' }}>{preset.key}</span>
                                                                    <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>{preset.description}</span>
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <input
                                        value={roleForm.customCapabilities}
                                        onChange={(e) => setRoleForm(prev => ({ ...prev, customCapabilities: e.target.value }))}
                                        placeholder="Advanced: extra capability keys (comma-separated)"
                                        style={{ width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', marginTop: '0.5rem' }}
                                    />
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.5rem' }}>
                                        <button type="submit" className="btn-primary" disabled={roleSaving} style={{ width: 'fit-content', padding: '0 1.5rem', height: '40px' }}>
                                            {roleSaving ? 'Saving...' : editingRoleId ? 'Save changes' : 'Create Role'}
                                        </button>
                                        {editingRoleId && (
                                            <button type="button" onClick={resetRoleForm} disabled={roleSaving} style={{ padding: '0 1.5rem', height: '40px', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                                                Cancel
                                            </button>
                                        )}
                                    </div>
                                </form>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                {roles.map((role, index) => (
                                    <div key={role.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1.5rem', padding: '1.25rem', border: '1px solid var(--glass-border)', borderRadius: '12px', background: editingRoleId === role._id ? 'rgba(34, 139, 230, 0.05)' : 'rgba(255,255,255,0.02)' }}>
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                                                <div style={{ fontWeight: 600, color: ROLE_COLOR_PALETTE[index % ROLE_COLOR_PALETTE.length] }}>{role.name}</div>
                                                {role.isSystem && (
                                                    <span style={{ fontSize: '0.7rem', border: '1px solid var(--glass-border)', borderRadius: '999px', padding: '0.1rem 0.5rem', color: 'var(--text-secondary)' }}>System</span>
                                                )}
                                                {role.isActive === false && (
                                                    <span style={{ fontSize: '0.7rem', border: '1px solid rgba(244,67,54,0.35)', borderRadius: '999px', padding: '0.1rem 0.5rem', color: '#f44336' }}>Inactive</span>
                                                )}
                                            </div>
                                            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>{role.key}</div>
                                            {role.description ? (
                                                <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginBottom: '0.75rem' }}>{role.description}</div>
                                            ) : null}
                                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                {(role.capabilities || []).length === 0 ? (
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>No privileges</span>
                                                ) : (
                                                    (role.capabilities || []).map((cap) => (
                                                        <span key={cap} title={cap} style={{ border: '1px solid var(--glass-border)', borderRadius: '999px', padding: '0.2rem 0.6rem', fontSize: '0.75rem', color: 'var(--text-secondary)', background: 'var(--glass-bg)' }}>
                                                            {formatCapabilityLabel(cap)}
                                                        </span>
                                                    ))
                                                )}
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', flexShrink: 0 }}>
                                            <button
                                                type="button"
                                                onClick={() => handleStartEditRole(role)}
                                                style={{ padding: '0.4rem 1rem', fontSize: '0.85rem', background: 'rgba(33, 150, 243, 0.1)', border: '1px solid rgba(33, 150, 243, 0.3)', color: '#2196f3', borderRadius: '8px', cursor: 'pointer' }}
                                            >
                                                Edit
                                            </button>
                                            {!role.isSystem && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteRole(role)}
                                                    style={{ padding: '0.4rem 1rem', fontSize: '0.85rem', background: 'rgba(244,67,54,0.1)', border: '1px solid rgba(244,67,54,0.3)', color: '#f44336', borderRadius: '8px', cursor: 'pointer' }}
                                                >
                                                    Delete
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {organizationTab === 'workflow' && (
                        <div className="glass-panel">
                            <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
                                Configure this workflow visually. Example: Tier 1 (CoE only), Tier 2 (CoE + Governance), Tier 3 (CoE + Governance + Executive).
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                        Policy Name <span style={{ color: '#d63637' }}>*</span>
                                    </span>
                                    <input
                                        value={workflowPolicy?.name || ''}
                                        onChange={(e) => updateWorkflowPolicyDraft((draft) => { draft.name = e.target.value; })}
                                        aria-invalid={Boolean(workflowPolicyNameError)}
                                        required
                                        style={{
                                            width: '100%',
                                            padding: '0.5rem 0.75rem',
                                            borderRadius: '8px',
                                            border: `1px solid ${workflowPolicyNameError ? '#f44336' : 'var(--glass-border)'}`,
                                            background: 'var(--glass-bg)',
                                            color: 'var(--text-primary)',
                                            height: '40px'
                                        }}
                                    />
                                </label>
                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Reject Below Priority</span>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={workflowPolicy?.aiGate?.rejectBelow ?? 1.5}
                                        onChange={(e) => updateWorkflowPolicyDraft((draft) => { draft.aiGate.rejectBelow = Number(e.target.value || 0); })}
                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '40px' }}
                                    />
                                </label>
                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Enhanced Oversight Max</span>
                                    <input
                                        type="number"
                                        step="0.1"
                                        value={workflowPolicy?.aiGate?.enhancedOversightMax ?? 2.0}
                                        onChange={(e) => updateWorkflowPolicyDraft((draft) => { draft.aiGate.enhancedOversightMax = Number(e.target.value || 0); })}
                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '40px' }}
                                    />
                                </label>
                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Escalation Tier</span>
                                    <select
                                        value={workflowPolicy?.escalation?.forcedTierOnEscalation || 3}
                                        onChange={(e) => updateWorkflowPolicyDraft((draft) => { draft.escalation.forcedTierOnEscalation = Number(e.target.value); })}
                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '40px' }}
                                    >
                                        <option value={1}>Tier 1</option>
                                        <option value={2}>Tier 2</option>
                                        <option value={3}>Tier 3</option>
                                    </select>
                                </label>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                                {(workflowPolicy?.tiers || [])
                                    .slice()
                                    .sort((a, b) => a.tier - b.tier)
                                    .map((tier) => {
                                        const tierFieldErrors = workflowTierScoreFieldErrors[tier.tier];
                                        return (
                                        <div key={tier.tier} style={{ border: `1px solid ${tierFieldErrors ? 'rgba(244, 67, 54, 0.45)' : 'var(--glass-border)'}`, borderRadius: '12px', padding: '1.25rem', background: 'rgba(255,255,255,0.02)' }}>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
                                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Tier Label</span>
                                                    <input
                                                        value={tier.label}
                                                        onChange={(e) => updateTierField(tier.tier, 'label', e.target.value)}
                                                        aria-invalid={Boolean(tierFieldErrors?.label)}
                                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: `1px solid ${tierFieldErrors?.label ? '#f44336' : 'var(--glass-border)'}`, background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '36px' }}
                                                    />
                                                </label>
                                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Min Score</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="0.1"
                                                        value={tier.minPriorityScore}
                                                        onChange={(e) => updateTierField(tier.tier, 'minPriorityScore', e.target.value)}
                                                        aria-invalid={Boolean(tierFieldErrors?.minPriorityScore)}
                                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: `1px solid ${tierFieldErrors?.minPriorityScore ? '#f44336' : 'var(--glass-border)'}`, background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '36px' }}
                                                    />
                                                </label>
                                                <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Max Score</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step="0.1"
                                                        value={tier.maxPriorityScore}
                                                        onChange={(e) => updateTierField(tier.tier, 'maxPriorityScore', e.target.value)}
                                                        aria-invalid={Boolean(tierFieldErrors?.maxPriorityScore)}
                                                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: `1px solid ${tierFieldErrors?.maxPriorityScore ? '#f44336' : 'var(--glass-border)'}`, background: 'var(--glass-bg)', color: 'var(--text-primary)', height: '36px' }}
                                                    />
                                                </label>
                                            </div>

                                            <div style={{ display: 'grid', gap: '0.5rem', marginBottom: '1.25rem' }}>
                                                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Select stages for Tier {tier.tier}:</div>
                                                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                                    {WORKFLOW_STAGE_ORDER.map((stageKey) => (
                                                        <label key={`${tier.tier}-${stageKey}`} style={{
                                                            border: '1px solid var(--glass-border)',
                                                            borderRadius: '999px',
                                                            padding: '0.35rem 0.75rem',
                                                            background: isStageEnabled(tier.tier, stageKey) ? 'rgba(34, 139, 230, 0.12)' : 'rgba(255,255,255,0.02)',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '0.4rem',
                                                            cursor: 'pointer'
                                                        }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={isStageEnabled(tier.tier, stageKey)}
                                                                onChange={() => toggleTierStage(tier.tier, stageKey)}
                                                            />
                                                            <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>{STAGE_CONFIG[stageKey].title}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>

                                            <div style={{ display: 'grid', gap: '1rem' }}>
                                                {tier.stages.map((stage) => (
                                                    <div key={stage.stageKey} style={{ border: '1px solid var(--glass-border)', borderRadius: '10px', padding: '1.25rem', background: 'rgba(0,0,0,0.1)' }}>
                                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>{STAGE_CONFIG[stage.stageKey as WorkflowStageKey]?.title || stage.label}</div>
                                                        <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>{STAGE_CONFIG[stage.stageKey as WorkflowStageKey]?.hint || 'Workflow stage'}</div>
                                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                                                            <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Stage Name</span>
                                                                <input
                                                                    value={stage.label}
                                                                    onChange={(e) => updateTierStageField(tier.tier, stage.stageKey as WorkflowStageKey, 'label', e.target.value)}
                                                                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)' }}
                                                                />
                                                            </label>
                                                            <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Approvals Required</span>
                                                                <input
                                                                    type="number"
                                                                    min={1}
                                                                    value={stage.minApprovals}
                                                                    onChange={(e) => updateTierStageField(tier.tier, stage.stageKey as WorkflowStageKey, 'minApprovals', e.target.value)}
                                                                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)' }}
                                                                />
                                                            </label>
                                                            <label style={{ display: 'grid', gap: '0.4rem' }}>
                                                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>If Rejected</span>
                                                                <select
                                                                    value={stage.onReject}
                                                                    onChange={(e) => updateTierStageField(tier.tier, stage.stageKey as WorkflowStageKey, 'onReject', e.target.value)}
                                                                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--glass-border)', background: 'var(--glass-bg)', color: 'var(--text-primary)' }}
                                                                >
                                                                    <option value="REJECT">Stop and Reject</option>
                                                                    <option value="ESCALATE_TO_NEXT">Escalate to Next Stage</option>
                                                                </select>
                                                            </label>
                                                        </div>

                                                        <div style={{ display: 'grid', gap: '0.5rem' }}>
                                                            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Reviewer roles for this stage:</div>
                                                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                                {roleOptions.map((role) => {
                                                                    const checked = (stage.requiredRoleKeys || []).includes(role.key);
                                                                    return (
                                                                        <label key={`${tier.tier}-${stage.stageKey}-${role.key}`} style={{
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            gap: '0.4rem',
                                                                            border: '1px solid var(--glass-border)',
                                                                            borderRadius: '999px',
                                                                            padding: '0.25rem 0.75rem',
                                                                            cursor: 'pointer',
                                                                            background: checked ? 'rgba(46, 204, 113, 0.12)' : 'rgba(255,255,255,0.02)'
                                                                        }}>
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={checked}
                                                                                onChange={() => toggleTierStageRole(tier.tier, stage.stageKey as WorkflowStageKey, role.key)}
                                                                            />
                                                                            <span style={{ fontSize: '0.85rem', color: checked ? '#66bb6a' : 'var(--text-primary)' }}>{role.name}</span>
                                                                        </label>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                        );
                                    })}
                            </div>

                            <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', borderTop: '1px solid var(--glass-border)', paddingTop: '1.5rem' }}>
                                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                    Workflow updates apply to new and in-progress projects.
                                </span>
                                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                    <button type="button" onClick={handleApplyDefaultWorkflowTemplate} className="btn-secondary" disabled={workflowSaving} style={{ padding: '0 1rem', height: '40px' }}>
                                        Use Recommended Template
                                    </button>
                                    <button type="button" onClick={handleResetWorkflowPolicy} disabled={workflowSaving} style={{ padding: '0 1rem', height: '40px', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--glass-border)', borderRadius: '8px', cursor: 'pointer' }}>
                                        Reset Defaults
                                    </button>
                                    <button type="button" onClick={handleSaveWorkflowPolicy} className="btn-primary" disabled={workflowSaving || hasWorkflowSaveErrors} style={{ padding: '0 1.5rem', height: '40px' }}>
                                        {workflowSaving ? 'Saving...' : 'Save Workflow Policy'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div className="glass-panel">
                    <div style={{ marginBottom: '1rem' }}>
                        <input
                            type="search"
                            value={userQuery}
                            onChange={(event) => setUserQuery(event.target.value)}
                            placeholder="Search by name, email, or role"
                            aria-label="Search users"
                            style={{
                                width: '100%',
                                maxWidth: '22rem',
                                padding: '0.55rem 0.85rem',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                            }}
                        />
                    </div>
                    <div className="table-scroll-container">
                        <table className="data-table table-min-width">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left', padding: '1rem' }}>User</th>
                                    <th style={{ textAlign: 'left', padding: '1rem' }}>Status</th>
                                    <th style={{ textAlign: 'left', padding: '1rem' }}>Last login</th>
                                    <th style={{ textAlign: 'left', padding: '1rem' }}>Global Admin</th>
                                    <th style={{ textAlign: 'left', padding: '1rem' }}>Roles</th>
                                    <th style={{ textAlign: 'right', padding: '1rem' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pagedUsers.length === 0 && (
                                    <tr>
                                        <td colSpan={6} style={{ padding: '1.5rem', color: 'var(--text-secondary)' }}>
                                            {userQuery.trim() ? 'No users match that search.' : 'No users yet.'}
                                        </td>
                                    </tr>
                                )}
                                {pagedUsers.map(user => (
                                    <tr key={user._id}>
                                        <td style={{ padding: '1rem' }}>
                                            <div style={{ fontWeight: 'bold' }}>{getUserDisplayName(user, user.username)}</div>
                                            <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>{user.email}</div>
                                        </td>
                                        <td style={{ padding: '1rem' }}>
                                            {user.isDisabled ? (
                                                <span style={{ color: 'var(--sterling-red)', fontWeight: 600 }}>Disabled</span>
                                            ) : (
                                                <span style={{ opacity: 0.7 }}>Active</span>
                                            )}
                                        </td>
                                        <td style={{ padding: '1rem', fontSize: '0.85rem', opacity: 0.75 }}>
                                            {user.lastLoginAt
                                                ? new Date(user.lastLoginAt).toLocaleString()
                                                : 'Never'}
                                        </td>
                                        <td style={{ padding: '1rem' }}>
                                            {user.isSuperAdmin ? (
                                                <span style={{ color: 'var(--brand-primary)', fontWeight: 'bold' }}>SUPERADMIN</span>
                                            ) : user.isAdmin ? (
                                                <span style={{ color: 'var(--sterling-red)', fontWeight: 'bold' }}>YES</span>
                                            ) : (
                                                <span style={{ opacity: 0.3 }}>-</span>
                                            )}
                                        </td>
                                        <td style={{ padding: '1rem' }}>
                                            {user.isSuperAdmin || user.isAdmin ? (
                                                <span style={{ opacity: 0.7 }}>All Access</span>
                                            ) : (
                                                <RoleList labels={roleLabelsFor(user)} />
                                            )}
                                        </td>
                                        <td style={{ textAlign: 'right', padding: '1rem' }}>
                                            {user.isSuperAdmin ? (
                                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', opacity: 0.7 }}>Protected</span>
                                            ) : (
                                                <button className="btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.85rem' }} onClick={() => handleEditClick(user)}>
                                                    Manage
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {sortedUsers.length > 0 && (
                        <div style={{
                            padding: '1rem 0 0',
                            borderTop: '1px solid var(--glass-border)',
                            marginTop: '0.5rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '1rem',
                            flexWrap: 'wrap'
                        }}>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                                Showing {((currentUserPage - 1) * USERS_PAGE_SIZE) + 1}-{Math.min(currentUserPage * USERS_PAGE_SIZE, sortedUsers.length)} of {sortedUsers.length}
                            </span>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                <button
                                    type="button"
                                    onClick={() => setUserPage((page) => Math.max(1, page - 1))}
                                    disabled={currentUserPage === 1}
                                    className="pagination-btn"
                                >
                                    ← Previous
                                </button>
                                <span style={{ padding: '0.4rem 0.8rem', color: 'var(--text-primary)' }}>
                                    Page {currentUserPage} of {userPageCount}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setUserPage((page) => Math.min(userPageCount, page + 1))}
                                    disabled={currentUserPage === userPageCount}
                                    className="pagination-btn"
                                >
                                    Next →
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {setupWizardOpen && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '1.5rem' }}>
                    <div className="glass-panel" style={{ width: '100%', maxWidth: '680px' }}>
                        <h3 style={{ marginTop: 0, marginBottom: '0.5rem' }}>Organization Setup Wizard</h3>
                        <p style={{ marginTop: 0, color: 'var(--text-secondary)' }}>
                            This organization needs required governance setup before normal approval workflows can run.
                        </p>

                        <div style={{ display: 'grid', gap: '0.75rem', marginBottom: '1.25rem' }}>
                            <div style={{ padding: '1rem', border: '1px solid var(--glass-border)', borderRadius: '10px', background: missingSetup.roles ? 'rgba(255, 152, 0, 0.12)' : 'rgba(46, 204, 113, 0.12)' }}>
                                <strong>Role Catalog:</strong> {missingSetup.roles ? 'Not configured' : 'Configured'}
                            </div>
                            <div style={{ padding: '1rem', border: '1px solid var(--glass-border)', borderRadius: '10px', background: missingSetup.workflow ? 'rgba(255, 152, 0, 0.12)' : 'rgba(46, 204, 113, 0.12)' }}>
                                <strong>Workflow Policy:</strong> {missingSetup.workflow ? 'Not configured' : 'Configured'}
                            </div>
                        </div>

                        <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
                            Selecting <strong>Setup Now</strong> will create/refresh standard roles and policy so you can then customize them in the Roles and Workflow tabs.
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => {
                                    setSetupWizardOpen(false);
                                    setWizardDismissed(true);
                                }}
                                style={{ padding: '0 1.5rem', height: '40px', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--glass-border)', borderRadius: '8px', cursor: 'pointer' }}
                            >
                                Later
                            </button>
                            <button
                                type="button"
                                className="btn-primary"
                                onClick={handleSetupNow}
                                disabled={setupActionLoading}
                                style={{ padding: '0 1.5rem', height: '40px' }}
                            >
                                {setupActionLoading ? 'Setting Up...' : 'Setup Now'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {editingUser && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '2rem' }}>
                    <div className="glass-panel" style={{ width: '100%', maxWidth: '1200px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
                        <div style={{ padding: '0 2rem', marginTop: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexShrink: 0 }}>
                            <div>
                                <h2 style={{ margin: 0, fontSize: '1.5rem', color: 'var(--text-primary)' }}>Edit Permissions</h2>
                                <p style={{ margin: '0.25rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>User: <strong style={{ color: 'var(--text-primary)' }}>{getUserDisplayName(editingUser, editingUser.username)}</strong></p>
                            </div>
                            <button onClick={closeEditUser} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '1.5rem', cursor: 'pointer' }}>✕</button>
                        </div>

                        <div style={{ height: '1px', background: 'var(--glass-border)', margin: '0 2rem', flexShrink: 0 }} />

                        <div style={{ padding: '2rem', overflowY: 'auto', flex: 1 }}>
                            <div style={{ marginBottom: '2rem', padding: '1.5rem', background: 'var(--glass-bg)', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '1rem', cursor: canManageAdmins && !isEditingSelf ? 'pointer' : 'not-allowed', opacity: canManageAdmins ? (isEditingSelf ? 0.7 : 1) : 0.7 }}>
                                    <input
                                        type="checkbox"
                                        checked={editIsAdmin}
                                        disabled={!canManageAdmins || isEditingSelf || isEditingSuperAdmin}
                                        onChange={e => {
                                            if (canManageAdmins && !isEditingSelf) setEditIsAdmin(e.target.checked);
                                        }}
                                        style={{ width: '1.25rem', height: '1.25rem', accentColor: 'var(--sterling-red)' }}
                                    />
                                    <div>
                                        <span style={{ fontSize: '1.1rem', fontWeight: 600, display: 'block', color: 'var(--text-primary)' }}>Global Admin</span>
                                        <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 400, marginTop: '0.25rem', display: 'block' }}>
                                            {!canManageAdmins
                                                ? 'Only a Superadmin can grant or revoke Global Admin access.'
                                                : isEditingSelf
                                                    ? 'Another administrator must change your Global Admin access.'
                                                    : 'Grants full access to all departments and system settings.'}
                                        </span>
                                    </div>
                                </label>
                            </div>

                            <div style={{ marginBottom: '2rem', padding: '1.5rem', background: 'var(--glass-bg)', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '1rem', cursor: canChangeAccountStatus ? 'pointer' : 'not-allowed', opacity: canChangeAccountStatus ? 1 : 0.7 }}>
                                    <input
                                        type="checkbox"
                                        checked={editIsDisabled}
                                        disabled={!canChangeAccountStatus}
                                        onChange={e => {
                                            if (canChangeAccountStatus) setEditIsDisabled(e.target.checked);
                                        }}
                                        style={{ width: '1.25rem', height: '1.25rem' }}
                                    />
                                    <div>
                                        <span style={{ fontSize: '1.1rem', fontWeight: 600, display: 'block', color: 'var(--text-primary)' }}>Disable account</span>
                                        <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 400, marginTop: '0.25rem', display: 'block' }}>
                                            {isEditingSelf
                                                ? 'Another administrator must disable or re-enable your account.'
                                                : isEditingSuperAdmin
                                                    ? 'Superadmin accounts cannot be disabled from here.'
                                                    : editingUser?.isAdmin && !canManageAdmins
                                                        ? 'Only a Superadmin can disable or re-enable an administrator account.'
                                                        : 'Disabled users cannot sign in until an administrator re-enables them.'}
                                        </span>
                                    </div>
                                </label>
                            </div>

                            {!editIsAdmin && (
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                                        <h3 style={{ margin: 0, fontSize: '1.2rem' }}>Roles</h3>
                                        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                                            Select capabilities for each area.
                                        </p>
                                    </div>
                                    {orgSetupLoading || (orgSetupFailed && departments.length === 0) ? (
                                        <div className="flex items-center gap-3 text-[0.9rem]" style={{ color: 'var(--text-secondary)' }}>
                                            {orgSetupLoading ? (
                                                <>
                                                    <span
                                                        aria-hidden="true"
                                                        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                                                    />
                                                    Loading roles…
                                                </>
                                            ) : (
                                                <>
                                                    <span>Roles could not be loaded.</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => { void loadOrgSetup(); }}
                                                        style={{ background: 'transparent', border: 'none', color: 'var(--brand-primary)', cursor: 'pointer', fontWeight: 600, padding: 0 }}
                                                    >
                                                        Try again
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    ) : departments.length === 0 ? (
                                        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                                            No areas are configured yet. Role assignment will appear here once available.
                                        </p>
                                    ) : (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: '1.5rem' }}>
                                        {departments.map(dept => (
                                            <div key={dept._id} className="glass-card" style={{
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '1rem'
                                            }}>
                                                <div style={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-primary)' }}>{dept.name}</div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                    {roleOptions.map((roleOption) => (
                                                        <label key={roleOption.key} style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '0.75rem',
                                                            cursor: 'pointer',
                                                            fontSize: '0.9rem',
                                                            padding: '0.75rem',
                                                            borderRadius: '8px',
                                                            transition: 'background 0.2s',
                                                            color: 'var(--text-primary)',
                                                            background: (editPermissions[dept._id] || []).includes(roleOption.key) ? 'rgba(155, 81, 224, 0.08)' : 'rgba(255,255,255,0.02)',
                                                            border: '1px solid var(--glass-border)'
                                                        }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={(editPermissions[dept._id] || []).includes(roleOption.key)}
                                                                onChange={() => handleRoleToggle(dept._id, roleOption.key)}
                                                                style={{ width: '1rem', height: '1rem', accentColor: getRoleColor(roleOption.key) }}
                                                            />
                                                            <span style={{
                                                                fontWeight: (editPermissions[dept._id] || []).includes(roleOption.key) ? 600 : 400,
                                                                color: getRoleColor(roleOption.key)
                                                            }}>
                                                                {roleOption.name}
                                                            </span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', padding: '1.5rem 2rem', borderTop: '1px solid var(--glass-border)', background: 'var(--glass-bg)', flexShrink: 0 }}>
                            <button onClick={closeEditUser} style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', padding: '0 1.5rem', height: '40px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.95rem' }}>Cancel</button>
                            <button onClick={handleSaveClick} disabled={permissionsSaving} className="btn-primary" style={{ padding: '0 2rem', height: '40px', fontSize: '0.95rem' }}>{permissionsSaving ? 'Saving...' : 'Save Changes'}</button>
                        </div>
                    </div>
                </div>
            )}

            {editingUser && confirmDisableOpen && (
                <div
                    style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '2rem' }}
                    onClick={() => setConfirmDisableOpen(false)}
                >
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="confirm-disable-title"
                        aria-describedby="confirm-disable-desc"
                        className="glass-panel"
                        onClick={e => e.stopPropagation()}
                        style={{ width: '100%', maxWidth: '480px', padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}
                    >
                        <h2 id="confirm-disable-title" style={{ margin: 0, fontSize: '1.25rem', color: 'var(--text-primary)' }}>
                            {editingUser.isAdmin ? 'Disable administrator account?' : 'Disable account?'}
                        </h2>
                        <div id="confirm-disable-desc" style={{ display: 'grid', gap: '0.5rem', fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            <p style={{ margin: 0 }}>
                                Are you sure you want to disable <strong style={{ color: 'var(--text-primary)' }}>{getUserDisplayName(editingUser, editingUser.username)}</strong>? They will be signed out and cannot sign in until an administrator re-enables the account.
                            </p>
                            {editingUser.isAdmin && (
                                <p style={{ margin: 0, color: 'var(--sterling-red)', fontWeight: 600 }}>
                                    This account has Global Admin access. Disabling it removes that administrator's ability to manage the organisation.
                                </p>
                            )}
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                            <button
                                type="button"
                                autoFocus
                                onClick={() => setConfirmDisableOpen(false)}
                                disabled={permissionsSaving}
                                style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', padding: '0 1.5rem', height: '40px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.95rem' }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => { void savePermissions(); }}
                                disabled={permissionsSaving}
                                style={{ background: 'rgba(244, 67, 54, 0.15)', border: '1px solid rgba(244, 67, 54, 0.5)', color: '#f44336', padding: '0 1.5rem', height: '40px', borderRadius: '8px', cursor: permissionsSaving ? 'not-allowed' : 'pointer', fontSize: '0.95rem', fontWeight: 600 }}
                            >
                                {permissionsSaving ? 'Disabling...' : 'Yes, disable account'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminUsers;
