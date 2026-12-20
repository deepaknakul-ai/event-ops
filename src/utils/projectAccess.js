import { can } from './permissions';

// True when empId is set and is the client owner or creator of the project.
export const isProjectOwner = (project, empId) =>
  !!empId && (project?.client_owner_id === empId || project?.created_by === empId);

// The one rule for who may see a project's money (rates, billed amounts, package price).
export const canSeeProjectMoney = (project, { role, currentEmpId } = {}) =>
  role === 'admin' || role === 'accountant'
  || (can(role, 'projects', 'view_rates') && isProjectOwner(project, currentEmpId));
