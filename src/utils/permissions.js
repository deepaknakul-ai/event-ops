/**
 * permissions.js — Central Role-Based Access Control
 *
 * Roles:
 *   admin       → Owner           (full access to everything)
 *   accountant  → Accountant      (all finance, reports, view-only on operations)
 *   manager     → Project Manager (projects, clients, inventory, outsourcing, challans)
 *   tech        → Field Tech      (challans, own expenses, view projects/inventory)
 *   user        → General User    (view-only on projects, clients, inventory)
 *   partner     → Partner         (principal of a partnership firm: full READ of
 *                                   the books — s.12(d) Partnership Act — plus
 *                                   approval powers; NOT a data-entry role)
 */

// ── Role labels shown in UI ───────────────────────────────────────────────────
export const ROLE_LABELS = {
  admin:      'Owner',
  accountant: 'Accountant',
  manager:    'Project Manager',
  tech:       'Field Tech',
  user:       'Coordinator',
  partner:    'Partner',
};

// ── All selectable roles (for employee form dropdown) ─────────────────────────
export const ROLE_OPTIONS = [
  { value: 'admin',      label: 'Owner' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'manager',    label: 'Project Manager' },
  { value: 'tech',       label: 'Field Tech' },
  { value: 'user',       label: 'Coordinator' },
  { value: 'partner',    label: 'Partner' },
];

// ── Role avatar color ─────────────────────────────────────────────────────────
export const ROLE_COLOR = {
  admin:      'bg-red-500',
  accountant: 'bg-emerald-600',
  manager:    'bg-blue-500',
  tech:       'bg-orange-500',
  user:       'bg-slate-400',
  partner:    'bg-purple-600',
};

// ── Central permission definitions ───────────────────────────────────────────
//
//  Structure: PERMISSIONS[resource][action] = [roles...]
//
//  Resources: clients, projects, inventory, finance, reports,
//             employees, outsourcing, challans, expenses,
//             purchase_invoices, documents, admin_tools, audit_logs
//
//  Actions:   view, create, edit, delete, close (projects), approve (expenses),
//             view_rates, view_amounts, manage_roles

export const PERMISSIONS = {
  clients: {
    view:   ['admin', 'accountant', 'manager', 'partner'],   // financial dashboard — Coordinators use `contacts` instead
    create: ['admin', 'manager'],
    edit:   ['admin', 'manager'],
    delete: ['admin'],
  },
  // Stripped contact directory (name / phone / address only — NO financials) for
  // roles that must not see the client financial dashboard.
  contacts: {
    view: ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
  },
  leads: {
    view:   ['admin', 'manager', 'accountant'],
    create: ['admin', 'manager'],
    edit:   ['admin', 'manager'],
    delete: ['admin'],
  },
  chat: {
    view:     ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    create:   ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],  // post messages
    announce: ['admin', 'manager'],                                // post to Announcements
    moderate: ['admin', 'manager'],                                // delete others' messages
  },
  tracking: {
    view: ['admin', 'manager', 'partner'],   // live employee map (management + partners)
  },
  commission: {
    view: ['admin', 'accountant', 'manager', 'user', 'partner'],  // admin/accountant/partner see all; others see own
    pay:  ['admin', 'accountant'],                      // record a commission payout
  },
  projects: {
    view:         ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    view_rates:   ['admin', 'accountant', 'manager', 'partner'],          // hides rate/amount cols from tech/user
    create:       ['admin', 'manager'],
    create_draft: ['admin', 'manager', 'user'],
    edit:         ['admin', 'manager'],
    delete:       ['admin'],
    close:        ['admin'],
    invoice:      ['admin', 'accountant', 'manager'],
    team_manage:  ['admin', 'manager'],
    allocation:   ['admin', 'manager'],
  },
  inventory: {
    view:          ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    view_rates:    ['admin', 'accountant', 'partner'],                     // rental/purchase rates — finance only
    create:        ['admin', 'manager'],
    edit:          ['admin', 'manager'],
    delete:        ['admin'],
    scan_movement: ['admin', 'manager', 'tech'],                // warehouse dispatch scan (functional, not financial)
  },
  finance: {
    view:               ['admin', 'accountant', 'partner'],
    create:             ['admin', 'accountant'],
    create_own_receipt: ['admin', 'accountant', 'manager'],     // manager: scoped on-site receipt from OWN clients only
    edit:               ['admin', 'accountant'],
    delete:             ['admin', 'accountant'],
  },
  reports: {
    view: ['admin', 'accountant', 'partner'],   // company-wide P&L / receivables / margins / analytics — no manager
  },
  daily_reports: {
    view: ['admin', 'accountant', 'partner'],
  },
  employees: {
    view:         ['admin', 'accountant', 'manager', 'partner'],   // full staff records (Coordinators/Techs use `contacts`)
    view_pay:     ['admin', 'accountant', 'partner'],              // salary / hourly rate / advances / ledger — finance + partners
    create:       ['admin', 'manager'],
    edit:         ['admin', 'manager'],
    delete:       ['admin'],
    manage_roles: ['admin'],              // only admin can change a user's role
  },
  outsourcing: {
    view:        ['admin', 'accountant', 'manager', 'partner'],   // manager scoped to OWN projects in the page UI
    view_amounts:['admin', 'accountant', 'manager', 'partner'],
    create:      ['admin', 'manager'],
    edit:         ['admin', 'manager'],
    delete:      ['admin'],
  },
  challans: {
    view:         ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    view_amounts: ['admin', 'accountant', 'manager', 'partner'],  // pricing on challan docs/PDF — hidden from tech/user
    create:       ['admin', 'manager', 'tech'],
    edit:         ['admin', 'manager', 'tech'],
    delete:       ['admin'],
  },
  expenses: {
    view_all:      ['admin', 'accountant', 'manager', 'partner'],   // see everyone's expenses (manager scoped to team in UI)
    view_own:      ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    view_payments: ['admin', 'accountant', 'partner'],              // payout/salary statements — finance only
    create:        ['admin', 'accountant', 'manager', 'tech', 'user'],
    edit:          ['admin', 'accountant', 'manager'],
    delete:        ['admin', 'accountant'],
    approve:       ['admin', 'accountant', 'manager'],
  },
  purchase_invoices: {
    view:   ['admin', 'accountant', 'partner'],
    create: ['admin', 'accountant'],
    edit:   ['admin', 'accountant'],
    delete: ['admin', 'accountant'],
  },
  tax_invoices: {
    view:   ['admin', 'accountant', 'manager', 'partner'],
    create: ['admin', 'accountant', 'manager'],
    edit:   ['admin', 'accountant', 'manager'],
    delete: ['admin', 'accountant'],
  },
  documents: {
    view:   ['admin', 'accountant', 'manager', 'partner'],   // PO amounts / cost breakdown / PI totals — no tech
    create: ['admin', 'manager'],
    edit:   ['admin', 'manager'],
    delete: ['admin'],
  },
  admin_tools: {
    view:   ['admin'],
    edit:   ['admin'],
  },
  audit_logs: {
    view: ['admin', 'partner'],   // security trail — Owner + partners (s.12(d) books inspection)
  },
  // ── HR Module Resources ──────────────────────────────────────────────────────
  hr_dashboard: {
    view: ['admin', 'accountant', 'manager', 'partner'],
  },
  hr_attendance: {
    view:        ['admin', 'accountant', 'manager'],
    create:      ['admin', 'manager'],
    edit:        ['admin', 'manager'],
    delete:      ['admin'],
    close_shift: ['admin', 'manager'],
  },
  hr_leaves: {
    view:      ['admin', 'accountant', 'manager'],
    view_own:  ['admin', 'accountant', 'manager', 'tech', 'user'],
    create:    ['admin', 'accountant', 'manager', 'tech', 'user'],
    approve:   ['admin', 'manager'],
    cancel:    ['admin', 'manager', 'accountant'],
    edit_type: ['admin'],   // re-categorise an approved/pending leave (affects balance + payroll)
  },
  hr_shifts: {
    view:     ['admin', 'accountant', 'manager'],
    view_own: ['admin', 'accountant', 'manager', 'tech', 'user'],
    create:   ['admin', 'accountant', 'manager', 'tech', 'user'],
    approve:  ['admin'],   // only admin actions attendance/shift requests (creates the SR record)
    clarify:  ['admin'],
  },
  hr_penalties: {
    view:       ['admin', 'accountant', 'manager'],
    create:     ['admin', 'manager'],
    bulk_apply: ['admin'],
  },
  hr_payroll: {
    view:     ['admin', 'accountant', 'partner'],
    generate: ['admin', 'accountant'],
  },
  hr_reports: {
    view:   ['admin', 'accountant', 'partner'],   // includes payroll summary + employee financial performance — finance + partners
    export: ['admin', 'accountant'],
  },
  hr_settings: {
    view: ['admin'],
    edit: ['admin'],
  },
  hr_portal: {
    view: ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
  },
  configurations: {
    view:   ['admin', 'accountant', 'manager', 'tech', 'user', 'partner'],
    create: ['admin', 'manager'],
    edit:   ['admin', 'manager'],
    delete: ['admin'],
  },
  // ── Partnership module: firm constitution, partner registry, spend approvals,
  //    consent register, share report. Approval POWER additionally requires being
  //    listed in settings/partnership.partners — enforced in firestore.rules.
  partnership: {
    view:    ['admin', 'accountant', 'partner'],
    approve: ['admin', 'partner'],
    manage:  ['admin'],
  },
};

// ── Human-readable resource definitions (used by RBACManager matrix) ─────────
export const RESOURCE_DEFS = {
  clients:           { label: 'Clients & Vendors',   actions: ['view', 'create', 'edit', 'delete'] },
  contacts:          { label: 'Contact Directory',   actions: ['view'] },
  leads:             { label: 'Leads / CRM',         actions: ['view', 'create', 'edit', 'delete'] },
  chat:              { label: 'Team Chat',           actions: ['view', 'create', 'announce', 'moderate'] },
  tracking:          { label: 'Live Tracking',       actions: ['view'] },
  commission:        { label: 'Referral Commission', actions: ['view', 'pay'] },
  projects:          { label: 'Projects / Quotes',   actions: ['view', 'view_rates', 'create', 'create_draft', 'edit', 'delete', 'close', 'invoice', 'team_manage', 'allocation'] },
  inventory:         { label: 'Inventory',           actions: ['view', 'view_rates', 'create', 'edit', 'delete', 'scan_movement'] },
  finance:           { label: 'Finance',             actions: ['view', 'create', 'create_own_receipt', 'edit', 'delete'] },
  reports:           { label: 'Reports',             actions: ['view'] },
  daily_reports:     { label: 'Daily Report',        actions: ['view'] },
  employees:         { label: 'Employees',           actions: ['view', 'view_pay', 'create', 'edit', 'delete', 'manage_roles'] },
  outsourcing:       { label: 'Outsourcing / POs',   actions: ['view', 'view_amounts', 'create', 'edit', 'delete'] },
  challans:          { label: 'Challans',            actions: ['view', 'view_amounts', 'create', 'edit', 'delete'] },
  expenses:          { label: 'Expenses',            actions: ['view_all', 'view_own', 'view_payments', 'create', 'edit', 'delete', 'approve'] },
  purchase_invoices: { label: 'Purchase Invoices',   actions: ['view', 'create', 'edit', 'delete'] },
  tax_invoices:      { label: 'Tax Invoices',        actions: ['view', 'create', 'edit', 'delete'] },
  documents:         { label: 'Documents',           actions: ['view', 'create', 'edit', 'delete'] },
  admin_tools:       { label: 'Admin Tools',         actions: ['view', 'edit'] },
  audit_logs:        { label: 'Audit Logs',          actions: ['view'] },
  // HR Module
  hr_dashboard:      { label: 'HR Dashboard',        actions: ['view'] },
  hr_attendance:     { label: 'HR Attendance',       actions: ['view', 'create', 'edit', 'delete', 'close_shift'] },
  hr_leaves:         { label: 'HR Leaves',           actions: ['view', 'view_own', 'create', 'approve', 'cancel', 'edit_type'] },
  hr_shifts:         { label: 'HR Shift Requests',   actions: ['view', 'view_own', 'create', 'approve', 'clarify'] },
  hr_penalties:      { label: 'HR Penalties',        actions: ['view', 'create', 'bulk_apply'] },
  hr_payroll:        { label: 'HR Payroll',          actions: ['view', 'generate'] },
  hr_reports:        { label: 'HR Reports',          actions: ['view', 'export'] },
  hr_settings:       { label: 'HR Settings',         actions: ['view', 'edit'] },
  hr_portal:         { label: 'HR Portal',           actions: ['view'] },
  configurations:    { label: 'Configurations',       actions: ['view', 'create', 'edit', 'delete'] },
  partnership:       { label: 'Partnership',          actions: ['view', 'approve', 'manage'] },
};

// ── Human-readable action labels ──────────────────────────────────────────────
export const ACTION_LABELS = {
  view:         'View',
  view_rates:   'View Rates/Amounts',
  view_amounts: 'View Amounts',
  view_pay:     'View Pay/Salary',
  view_payments:'View Payout Statements',
  view_all:     'View All (any user)',
  view_own:     'View Own',
  create_own_receipt: 'Record Own-Client Receipt',
  scan_movement:'Scan Warehouse Movement',
  create:       'Create / Add',
  edit:         'Edit / Update',
  delete:       'Delete',
  close:        'Close Project',
  invoice:      'Mark Invoiced',
  team_manage:  'Manage Team',
  allocation:   'Allocate Items',
  approve:      'Approve',
  manage_roles: 'Change User Roles',
  announce:     'Post Announcements',
  moderate:     'Moderate / Delete',
  edit_type:    'Change Leave Category',
  pay:          'Record Payout',
  // HR actions
  close_shift: 'Close Open Shift',
  bulk_apply:  'Bulk Apply',
  generate:    'Generate',
  clarify:     'Request Clarification',
  export:      'Export',
};

// ── Build full boolean config from static PERMISSIONS (used as default) ───────
export const buildDefaultConfig = () => {
  const roles = Object.keys(ROLE_LABELS);
  const config = { permissions: {}, rolesMeta: {} };
  const colorMap = {
    admin: 'bg-red-500', accountant: 'bg-emerald-600',
    manager: 'bg-blue-500', tech: 'bg-orange-500', user: 'bg-slate-400',
  };
  roles.forEach(role => {
    config.rolesMeta[role] = {
      label: ROLE_LABELS[role],
      color: colorMap[role] || 'bg-slate-400',
      isBuiltIn: true,
    };
    config.permissions[role] = {};
    Object.entries(RESOURCE_DEFS).forEach(([resource, def]) => {
      config.permissions[role][resource] = {};
      def.actions.forEach(action => {
        config.permissions[role][resource][action] =
          PERMISSIONS[resource]?.[action]?.includes(role) ?? false;
      });
    });
  });
  return config;
};

// ── Live config (set by App.jsx when Firestore rbac doc is loaded) ────────────
let _liveConfig = null;
export const setLiveConfig = (config) => { _liveConfig = config; };
export const getLiveConfig = () => _liveConfig;

// ── Security floor: locked resource/actions ──────────────────────────────────
// These financial/admin capabilities are ALWAYS evaluated from the static
// PERMISSIONS below — never from the UI-editable live (settings/rbac) config.
// The financial-segregation model is therefore authoritative in code: a stale,
// mistaken, or tampered live config can neither re-open a financial leak nor
// escalate privilege into the admin/security surface (RBAC Manager cannot grant
// these to a role the code doesn't allow).
export const LOCKED_PERMISSIONS = {
  finance:           ['view', 'create', 'create_own_receipt', 'edit', 'delete'],
  reports:           ['view'],
  daily_reports:     ['view'],
  purchase_invoices: ['view', 'create', 'edit', 'delete'],
  tax_invoices:      ['view', 'create', 'edit', 'delete'],
  outsourcing:       ['view', 'view_amounts', 'create', 'edit', 'delete'],  // PO / vendor-cost writes
  inventory:         ['view_rates'],
  challans:          ['view_amounts'],
  expenses:          ['view_all', 'view_payments', 'approve', 'edit', 'delete'],  // approval/edit = money control
  employees:         ['view', 'view_pay', 'manage_roles'],
  clients:           ['view'],
  leads:             ['view', 'create', 'edit', 'delete'],  // pipeline deal values — manager-own-scoped
  documents:         ['view', 'create', 'edit', 'delete'],  // PO amounts / cost breakdowns / PI totals
  projects:          ['view_rates', 'invoice'],             // project rates / margins / invoice actions
  commission:        ['view', 'pay'],
  hr_payroll:        ['view', 'generate'],
  hr_reports:        ['view', 'export'],
  hr_penalties:      ['view', 'create', 'bulk_apply'],      // salary-deduction writes
  hr_dashboard:      ['view'],                              // HR attendance/penalty aggregates
  hr_attendance:     ['view', 'create', 'edit', 'delete', 'close_shift'],  // feeds payroll hours
  hr_leaves:         ['approve', 'edit_type', 'cancel'],    // paid-leave payroll control
  hr_shifts:         ['approve', 'clarify'],                // approved shift → payroll timeLog
  hr_settings:       ['view', 'edit'],                      // admin-only HR/payroll config
  audit_logs:        ['view'],
  admin_tools:       ['view', 'edit'],
  partnership:       ['view', 'approve', 'manage'],         // partner money controls — never runtime-tunable
};
const isLockedPermission = (resource, action) => {
  const actions = LOCKED_PERMISSIONS[resource];
  return !!actions && actions.indexOf(action) !== -1;
};

// ── Main helper: can(role, resource, action) ─────────────────────────────────
/**
 * Returns true if `role` is allowed to perform `action` on `resource`.
 * Security-floor (LOCKED_PERMISSIONS) resources always use static defaults;
 * all other resources honour the Firestore-stored live config first, then fall
 * back to static PERMISSIONS.
 * @param {string} role - The user's role
 * @param {string} resource - The resource (e.g. 'finance', 'projects')
 * @param {string} action - The action (e.g. 'create', 'delete', 'view_rates')
 * @returns {boolean}
 */
/**
 * Whose staff record a role may change. This mirrors the employees rule in
 * firestore.rules, which is what actually enforces it: an admin may change any
 * record; a manager only a Field Tech's or a Coordinator's (and never the role).
 * Unlike `can`, this cannot be widened from the RBAC screen.
 */
export const canEditStaffRecord = (role, targetRole) =>
  role === 'admin' || (role === 'manager' && (targetRole === 'tech' || targetRole === 'user'));

export const can = (role, resource, action) => {
  if (!role || !resource || !action) return false;
  // Non-locked resources: honour the live config if it has an explicit entry.
  if (!isLockedPermission(resource, action) && _liveConfig) {
    const liveResult = _liveConfig.permissions?.[role]?.[resource]?.[action];
    if (liveResult !== undefined) return liveResult;
    // Resource not in live config — fall through to static defaults
  }
  // Static compile-time permissions (authoritative for locked resources).
  const resource_perms = PERMISSIONS[resource];
  if (!resource_perms) return false;
  const allowed = resource_perms[action];
  if (!allowed) return false;
  return allowed.includes(role);
};

// ── Nav visibility helper ─────────────────────────────────────────────────────
/**
 * Returns an object describing which nav sections are visible for the role.
 */
export const getNavAccess = (role) => ({
  dashboard:         true,
  projects:          can(role, 'projects', 'view'),
  outsourcing:       can(role, 'outsourcing', 'view'),
  clients:           can(role, 'clients', 'view'),
  contacts:          can(role, 'contacts', 'view'),
  leads:             can(role, 'leads', 'view'),
  chat:              can(role, 'chat', 'view'),
  tracking:          can(role, 'tracking', 'view'),
  commission:        can(role, 'commission', 'view'),
  inventory:         can(role, 'inventory', 'view'),
  expenses:          can(role, 'expenses', 'view_own'),
  finance:           can(role, 'finance', 'view'),
  challans:          can(role, 'challans', 'view'),
  reports:           can(role, 'reports', 'view'),
  daily_reports:     can(role, 'daily_reports', 'view'),
  purchase_invoices: can(role, 'purchase_invoices', 'view'),
  documents:         can(role, 'documents', 'view'),
  employees:         can(role, 'employees', 'view'),
  admin_tools:       can(role, 'admin_tools', 'view'),
  audit_logs:        can(role, 'audit_logs', 'view'),
  // HR Module
  hr_dashboard:      can(role, 'hr_dashboard', 'view'),
  hr_attendance:     can(role, 'hr_attendance', 'view'),
  hr_leaves:         can(role, 'hr_leaves', 'view') || can(role, 'hr_leaves', 'view_own'),
  hr_shifts:         can(role, 'hr_shifts', 'view') || can(role, 'hr_shifts', 'view_own'),
  hr_penalties:      can(role, 'hr_penalties', 'view'),
  hr_payroll:        can(role, 'hr_payroll', 'view'),
  hr_reports:        can(role, 'hr_reports', 'view'),
  hr_settings:       can(role, 'hr_settings', 'view'),
  hr_portal:         can(role, 'hr_portal', 'view'),
});
