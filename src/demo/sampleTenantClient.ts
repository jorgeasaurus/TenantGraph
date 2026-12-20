import type { GraphObject } from '../graph/adapters';
import { GraphError, type GraphClient, type GraphPage } from '../graph/client';
import type { GraphSignIn } from '../graph/signInLogAdapter';
import {
  sampleAssignmentFilters,
  sampleAssignmentsByOwnerId,
  sampleCompliancePolicies,
  sampleCurrentUserId,
  sampleDetectedAppsByDeviceId,
  sampleDeviceConfigurations,
  sampleDirectoryRoles,
  sampleEnrollmentProfiles,
  sampleGroups,
  sampleManagedDevices,
  sampleMembersByDirectoryRoleId,
  sampleMembersByGroupId,
  sampleMembershipsByUserId,
  sampleMobileApps,
  sampleScopeTags,
  sampleSettingsCatalogPolicies,
  sampleSignIns,
  sampleUserPhotoDataUrl,
  sampleUsers,
} from './sampleTenantData';
import {
  stressAssignmentFilters,
  stressAssignmentsByOwnerId,
  stressCompliancePolicies,
  stressCurrentUserId,
  stressDetectedAppsByDeviceId,
  stressDeviceConfigurations,
  stressDirectoryRoles,
  stressEnrollmentProfiles,
  stressGroups,
  stressManagedDevices,
  stressMembersByDirectoryRoleId,
  stressMembersByGroupId,
  stressMembershipsByUserId,
  stressMobileApps,
  stressScopeTags,
  stressSettingsCatalogPolicies,
  stressSignIns,
  stressUserPhotoDataUrl,
  stressUsers,
} from './stressTenantData';

type SampleRoute = {
  pathname: string;
  searchParams: URLSearchParams;
};

type TenantFixture = {
  name: string;
  currentUserId: string;
  users: GraphObject[];
  groups: GraphObject[];
  directoryRoles: GraphObject[];
  managedDevices: GraphObject[];
  mobileApps: GraphObject[];
  compliancePolicies: GraphObject[];
  deviceConfigurations: GraphObject[];
  settingsCatalogPolicies: GraphObject[];
  enrollmentProfiles: GraphObject[];
  assignmentFilters: GraphObject[];
  scopeTags: GraphObject[];
  detectedAppsByDeviceId: Record<string, GraphObject[]>;
  membersByGroupId: Record<string, GraphObject[]>;
  membershipsByUserId: Record<string, GraphObject[]>;
  membersByDirectoryRoleId: Record<string, GraphObject[]>;
  assignmentsByOwnerId: Record<string, GraphObject[]>;
  signIns: GraphSignIn[];
  userPhotoDataUrl: (userId: string) => string;
};

const sampleTenantFixture: TenantFixture = {
  name: 'Sample tenant',
  currentUserId: sampleCurrentUserId,
  users: sampleUsers,
  groups: sampleGroups,
  directoryRoles: sampleDirectoryRoles,
  managedDevices: sampleManagedDevices,
  mobileApps: sampleMobileApps,
  compliancePolicies: sampleCompliancePolicies,
  deviceConfigurations: sampleDeviceConfigurations,
  settingsCatalogPolicies: sampleSettingsCatalogPolicies,
  enrollmentProfiles: sampleEnrollmentProfiles,
  assignmentFilters: sampleAssignmentFilters,
  scopeTags: sampleScopeTags,
  detectedAppsByDeviceId: sampleDetectedAppsByDeviceId,
  membersByGroupId: sampleMembersByGroupId,
  membershipsByUserId: sampleMembershipsByUserId,
  membersByDirectoryRoleId: sampleMembersByDirectoryRoleId,
  assignmentsByOwnerId: sampleAssignmentsByOwnerId,
  signIns: sampleSignIns,
  userPhotoDataUrl: sampleUserPhotoDataUrl,
};

const stressTenantFixture: TenantFixture = {
  name: 'Stress tenant',
  currentUserId: stressCurrentUserId,
  users: stressUsers,
  groups: stressGroups,
  directoryRoles: stressDirectoryRoles,
  managedDevices: stressManagedDevices,
  mobileApps: stressMobileApps,
  compliancePolicies: stressCompliancePolicies,
  deviceConfigurations: stressDeviceConfigurations,
  settingsCatalogPolicies: stressSettingsCatalogPolicies,
  enrollmentProfiles: stressEnrollmentProfiles,
  assignmentFilters: stressAssignmentFilters,
  scopeTags: stressScopeTags,
  detectedAppsByDeviceId: stressDetectedAppsByDeviceId,
  membersByGroupId: stressMembersByGroupId,
  membershipsByUserId: stressMembershipsByUserId,
  membersByDirectoryRoleId: stressMembersByDirectoryRoleId,
  assignmentsByOwnerId: stressAssignmentsByOwnerId,
  signIns: stressSignIns,
  userPhotoDataUrl: stressUserPhotoDataUrl,
};

export const sampleTenantClient = createFixtureTenantClient(sampleTenantFixture);
export const stressTenantClient = createFixtureTenantClient(stressTenantFixture);

function createFixtureTenantClient(fixture: TenantFixture): GraphClient {
  return {
    async get<T>(path: string): Promise<T> {
      const route = parseRoute(path);
      if (route.pathname === '/me') {
        return clone(findById(fixture.users, fixture.currentUserId)) as T;
      }

      const mobileAppDetail = route.pathname.match(/^\/deviceAppManagement\/mobileApps\/([^/]+)$/);
      if (mobileAppDetail) {
        return clone(findById(fixture.mobileApps, decodeURIComponent(mobileAppDetail[1]))) as T;
      }

      throw new GraphError(404, `${fixture.name} has no object route for ${path}`, 'NotFound');
    },

    async getDataUrl(path: string): Promise<string> {
      const route = parseRoute(path);
      const userPhoto = route.pathname.match(/^\/users\/([^/]+)\/photos\/48x48\/\$value$/);
      if (userPhoto) {
        return fixture.userPhotoDataUrl(decodeURIComponent(userPhoto[1]));
      }

      throw new GraphError(404, `${fixture.name} has no media route for ${path}`, 'NotFound');
    },

    async getPage<T>(
      path: string,
    ): Promise<GraphPage<T>> {
      const route = parseRoute(path);
      if (route.pathname === '/auditLogs/signIns') {
        return { value: clone(fixture.signIns) as T[] };
      }

      return { value: clone(routePaged(fixture, route)) as T[] };
    },

    async getPaged<T>(
      path: string,
    ): Promise<T[]> {
      return clone(routePaged(fixture, parseRoute(path))) as T[];
    },
  };
}

function routePaged(fixture: TenantFixture, route: SampleRoute): GraphObject[] | GraphSignIn[] {
  const { pathname } = route;

  if (pathname === '/users') {
    return filterBySearch(fixture.users, route, ['displayName', 'userPrincipalName', 'mail']);
  }
  if (pathname === '/groups') {
    return filterBySearch(fixture.groups, route, ['displayName', 'mailNickname']);
  }
  if (pathname === '/directoryRoles') {
    return filterBySearch(fixture.directoryRoles, route, ['displayName', 'description', 'roleTemplateId']);
  }
  if (pathname === '/deviceManagement/managedDevices') {
    return filterDevices(fixture, route);
  }
  if (pathname === '/deviceAppManagement/mobileApps') {
    return filterBySearch(fixture.mobileApps, route, ['displayName', 'publisher']);
  }
  if (pathname === '/deviceManagement/deviceCompliancePolicies') {
    return filterBySearch(fixture.compliancePolicies, route, ['displayName', 'description']);
  }
  if (pathname === '/deviceManagement/deviceConfigurations') {
    return filterBySearch(fixture.deviceConfigurations, route, ['displayName', 'description']);
  }
  if (pathname === '/deviceManagement/configurationPolicies') {
    return filterBySearch(fixture.settingsCatalogPolicies, route, ['displayName', 'description']);
  }
  if (pathname === '/deviceManagement/windowsAutopilotDeploymentProfiles') {
    return filterBySearch(fixture.enrollmentProfiles, route, ['displayName', 'description']);
  }
  if (pathname === '/deviceManagement/assignmentFilters') {
    return filterBySearch(fixture.assignmentFilters, route, ['displayName', 'platform', 'rule']);
  }
  if (pathname === '/deviceManagement/roleScopeTags') {
    return filterBySearch(fixture.scopeTags, route, ['displayName', 'description']);
  }

  const managedDeviceUsers = pathname.match(/^\/deviceManagement\/managedDevices\/([^/]+)\/users$/);
  if (managedDeviceUsers) {
    const device = findById(fixture.managedDevices, decodeURIComponent(managedDeviceUsers[1]));
    const userId = text(device, 'userId');
    return userId && userId !== '00000000-0000-0000-0000-000000000000' ? [findById(fixture.users, userId)] : [];
  }

  const detectedApps = pathname.match(/^\/deviceManagement\/managedDevices\/([^/]+)\/detectedApps$/);
  if (detectedApps) {
    return fixture.detectedAppsByDeviceId[decodeURIComponent(detectedApps[1])] ?? [];
  }

  const userMemberships = pathname.match(/^\/users\/([^/]+)\/memberOf$/);
  if (userMemberships) {
    return fixture.membershipsByUserId[decodeURIComponent(userMemberships[1])] ?? [];
  }

  const groupMembers = pathname.match(/^\/groups\/([^/]+)\/members$/);
  if (groupMembers) {
    return fixture.membersByGroupId[decodeURIComponent(groupMembers[1])] ?? [];
  }

  const roleMembers = pathname.match(/^\/directoryRoles\/([^/]+)\/members$/);
  if (roleMembers) {
    return fixture.membersByDirectoryRoleId[decodeURIComponent(roleMembers[1])] ?? [];
  }

  const assignmentOwner = assignmentOwnerId(pathname);
  if (assignmentOwner) {
    return fixture.assignmentsByOwnerId[assignmentOwner] ?? [];
  }

  if (pathname === '/auditLogs/signIns') {
    return fixture.signIns;
  }

  throw new GraphError(404, `${fixture.name} has no collection route for ${pathname}`, 'NotFound');
}

function assignmentOwnerId(pathname: string): string | undefined {
  return [
    /^\/deviceAppManagement\/mobileApps\/([^/]+)\/assignments$/,
    /^\/deviceManagement\/deviceCompliancePolicies\/([^/]+)\/assignments$/,
    /^\/deviceManagement\/deviceConfigurations\/([^/]+)\/assignments$/,
    /^\/deviceManagement\/configurationPolicies\/([^/]+)\/assignments$/,
    /^\/deviceManagement\/windowsAutopilotDeploymentProfiles\/([^/]+)\/assignments$/,
  ]
    .map((pattern) => pathname.match(pattern)?.[1])
    .find((id): id is string => Boolean(id));
}

function parseRoute(path: string): SampleRoute {
  const url = path.startsWith('https://')
    ? new URL(path)
    : new URL(path, 'https://graph.microsoft.com/v1.0');
  const pathname = url.pathname.replace(/^\/(?:v1\.0|beta)/, '') || '/';

  return { pathname, searchParams: url.searchParams };
}

function filterDevices(fixture: TenantFixture, route: SampleRoute): GraphObject[] {
  const filter = route.searchParams.get('$filter') ?? '';
  const userPrincipalName = filter.match(/userPrincipalName eq '([^']+)'/)?.[1];
  if (userPrincipalName) {
    return fixture.managedDevices.filter((device) => text(device, 'userPrincipalName') === userPrincipalName);
  }

  return filterBySearch(fixture.managedDevices, route, ['deviceName', 'userPrincipalName', 'operatingSystem']);
}

function filterBySearch(items: GraphObject[], route: SampleRoute, fields: string[]): GraphObject[] {
  const terms = searchTerms(route);
  if (terms.length === 0) {
    return items;
  }

  return items.filter((item) =>
    terms.some((term) =>
      fields.some((field) => text(item, field)?.toLowerCase().includes(term)),
    ),
  );
}

function searchTerms(route: SampleRoute): string[] {
  const filter = route.searchParams.get('$filter') ?? '';
  return [...filter.matchAll(/'([^']+)'/g)]
    .map((match) => match[1].toLowerCase())
    .filter((term) => Boolean(term) && !/^\d{4}-\d{2}-\d{2}t/.test(term));
}

function findById(items: GraphObject[], id: string): GraphObject {
  const item = items.find((candidate) => text(candidate, 'id') === id);
  if (!item) {
    throw new GraphError(404, `Sample object ${id} was not found.`, 'NotFound');
  }

  return item;
}

function text(source: GraphObject | undefined, key: string): string | undefined {
  const value = source?.[key];
  return typeof value === 'string' ? value : undefined;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
