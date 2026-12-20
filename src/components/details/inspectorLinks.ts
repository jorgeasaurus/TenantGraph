import type { TenantNode } from '../../models/tenantGraph';
import { isVirtualTenantGroup, nodeApiId } from '../../utils/graphUtils';

export function isSyntheticSignInDevice(node: TenantNode): boolean {
  return (
    node.type === 'device' &&
    (node.id.startsWith('device:signin-') || node.metadata?.signInProjected === true)
  );
}

export function graphQueryForNode(node: TenantNode): string | undefined {
  if (isSyntheticSignInDevice(node) || isVirtualTenantGroup(node)) {
    return undefined;
  }

  const id = nodeApiId(node);
  switch (node.type) {
    case 'user':
      return `/users/${id}`;
    case 'group':
      return `/groups/${id}`;
    case 'directoryRole':
      return `/directoryRoles/${id}`;
    case 'device':
      return `/deviceManagement/managedDevices/${id}`;
    case 'app':
      return `/deviceAppManagement/mobileApps/${id}`;
    case 'cloudApp':
      return '/auditLogs/signIns';
    case 'assignmentFilter':
      return `/deviceManagement/assignmentFilters/${id}`;
    case 'scopeTag':
      return `/deviceManagement/roleScopeTags/${id}`;
    case 'conditionalAccessPolicy':
      return `/identity/conditionalAccess/policies/${id}`;
    case 'signInEvent':
      return `/auditLogs/signIns/${id}`;
    default:
      return `/directoryObjects/${id}`;
  }
}

export function intuneUrlForNode(node: TenantNode): string | undefined {
  if (isSyntheticSignInDevice(node) || isVirtualTenantGroup(node)) {
    return undefined;
  }

  const id = encodeURIComponent(nodeApiId(node));
  switch (node.type) {
    case 'device':
      return `https://intune.microsoft.com/#view/Microsoft_Intune_Devices/DeviceSettingsMenuBlade/~/overview/mdmDeviceId/${id}`;
    case 'app':
      return `https://intune.microsoft.com/#view/Microsoft_Intune_Apps/SettingsMenu/~/0/appId/${id}`;
    case 'compliancePolicy':
      return 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/DevicesComplianceMenu/~/policies';
    case 'settingsCatalogPolicy':
    case 'deviceConfigurationProfile':
      return 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/DevicesMenu/~/configuration';
    case 'enrollmentProfile':
      return 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/DevicesEnrollmentMenu/~/windowsEnrollment';
    case 'assignmentFilter':
      return 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/TenantAdminMenu/~/filters';
    case 'scopeTag':
      return 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/TenantAdminMenu/~/scopeTags';
    default:
      return 'https://intune.microsoft.com/';
  }
}

export function entraUrlForNode(node: TenantNode): string | undefined {
  if (isVirtualTenantGroup(node)) {
    return undefined;
  }

  const id = encodeURIComponent(nodeApiId(node));
  switch (node.type) {
    case 'user':
      return `https://entra.microsoft.com/#view/Microsoft_AAD_UsersAndTenants/UserProfileMenuBlade/~/overview/userId/${id}`;
    case 'group':
      return `https://entra.microsoft.com/#view/Microsoft_AAD_IAM/GroupDetailsMenuBlade/~/Overview/groupId/${id}`;
    case 'directoryRole':
      return 'https://entra.microsoft.com/#view/Microsoft_AAD_IAM/RolesManagementMenuBlade/~/AllRoles';
    case 'conditionalAccessPolicy':
      return `https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/PolicyBlade/policyId/${id}`;
    case 'signInEvent':
      return 'https://entra.microsoft.com/#view/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/~/SignIns';
    case 'cloudApp':
      return 'https://entra.microsoft.com/#view/Microsoft_AAD_IAM/StartboardApplicationsMenuBlade/~/AppAppsPreview';
    default:
      return 'https://entra.microsoft.com/';
  }
}
