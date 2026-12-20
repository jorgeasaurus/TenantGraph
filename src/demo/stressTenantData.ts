import type { GraphObject } from '../graph/adapters';
import type { GraphSignIn } from '../graph/signInLogAdapter';
import { sampleAppIcons, type SampleAppIconKey } from './sampleAppIcons';

export const stressCurrentUserId = 'stress-user-01';

const appIconKeys = Object.keys(sampleAppIcons) as SampleAppIconKey[];

const departments = [
  'Platform Engineering',
  'Cloud Security',
  'Global Sales',
  'Finance Operations',
  'Workplace IT',
  'Field Operations',
  'Executive Office',
  'Research & AI',
  'Customer Support',
  'Compliance & Legal',
] as const;

const jobTitles = [
  'Principal Security Architect',
  'Staff Systems Engineer',
  'Endpoint Operations Lead',
  'Regional Account Director',
  'Financial Controller',
  'Cloud Identity Engineer',
  'Field Service Technician',
  'VP of Operations',
  'Applied AI Researcher',
  'Support Escalation Engineer',
] as const;

const firstNames = [
  'Elena',
  'Marcus',
  'Priya',
  'Devon',
  'Hannah',
  'Kenji',
  'Sofia',
  'Liam',
  'Amara',
  'Noah',
  'Chloe',
  'Mateo',
  'Nadia',
  'Lucas',
  'Zara',
] as const;

const lastNames = [
  'Vance',
  'Okafor',
  'Chen',
  'Kowalski',
  'Alvarez',
  'Patel',
  'Lindqvist',
  'Brooks',
  'Nakamura',
  'Haddad',
  'Sinclair',
  'Moreau',
] as const;

export const stressUsers: GraphObject[] = Array.from({ length: 425 }, (_, index) => {
  const number = pad2(index + 1);
  const first = firstNames[index % firstNames.length];
  const last =
    lastNames[(Math.floor(index / firstNames.length) * 3) % lastNames.length] ??
    lastNames[index % lastNames.length];
  const displayName =
    index === 0
      ? 'Elena Vance'
      : index === 58
        ? 'Break Glass Admin 01'
        : index === 59
          ? 'Break Glass Admin 02'
          : `${first} ${last} ${number}`;
  const slug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
  const upn = `${slug}@contoso-stress.example`;
  const department = departments[index % departments.length];
  const jobTitle =
    index === 58 || index === 59 ? 'Emergency Access Account' : jobTitles[index % jobTitles.length];

  return {
    id: `stress-user-${number}`,
    displayName,
    userPrincipalName: upn,
    mail: upn,
    jobTitle,
    department,
  };
});

const groupSpecs: ReadonlyArray<{ id: string; displayName: string; mailNickname: string; unified?: boolean }> = [
  { id: 'stress-grp-all-corp-users', displayName: 'All Corporate Users (Dynamic)', mailNickname: 'all-corp-users' },
  { id: 'stress-grp-all-managed-endpoints', displayName: 'All Managed Endpoints (Dynamic)', mailNickname: 'all-managed-endpoints' },
  { id: 'stress-grp-global-security-baseline', displayName: 'Global Security Baseline', mailNickname: 'global-security-baseline' },
  { id: 'stress-grp-emea-engineering', displayName: 'EMEA Engineering', mailNickname: 'emea-engineering' },
  { id: 'stress-grp-na-commercial', displayName: 'North America Commercial', mailNickname: 'na-commercial' },
  { id: 'stress-grp-apac-operations', displayName: 'APAC Operations', mailNickname: 'apac-operations' },
  { id: 'stress-grp-frontline-field', displayName: 'Frontline Field Devices', mailNickname: 'frontline-field' },
  { id: 'stress-grp-windows-enterprise', displayName: 'Windows 11 Enterprise Fleet', mailNickname: 'windows-enterprise' },
  { id: 'stress-grp-macos-developers', displayName: 'macOS Developer Fleet', mailNickname: 'macos-developers' },
  { id: 'stress-grp-ios-supervised', displayName: 'iOS Supervised Fleet', mailNickname: 'ios-supervised' },
  { id: 'stress-grp-android-work', displayName: 'Android Enterprise Work', mailNickname: 'android-work' },
  { id: 'stress-grp-cloudpc-users', displayName: 'Windows 365 Cloud PC Users', mailNickname: 'cloudpc-users' },
  { id: 'stress-grp-exec-vips', displayName: 'Executive VIPs', mailNickname: 'exec-vips' },
  { id: 'stress-grp-finance-sox', displayName: 'Finance SOX Controls', mailNickname: 'finance-sox' },
  { id: 'stress-grp-security-ops', displayName: 'Security Operations Center', mailNickname: 'security-ops' },
  { id: 'stress-grp-intune-admins', displayName: 'Intune Endpoint Administrators', mailNickname: 'intune-admins' },
  { id: 'stress-grp-ca-pilots', displayName: 'Conditional Access Pilot Ring', mailNickname: 'ca-pilots' },
  { id: 'stress-grp-update-ring-fast', displayName: 'Windows Update Ring - Fast', mailNickname: 'update-ring-fast' },
  { id: 'stress-grp-update-ring-broad', displayName: 'Windows Update Ring - Broad', mailNickname: 'update-ring-broad' },
  { id: 'stress-grp-byod-personal', displayName: 'BYOD Personal Access', mailNickname: 'byod-personal' },
  { id: 'stress-grp-shared-kiosks', displayName: 'Shared Floor Kiosks', mailNickname: 'shared-kiosks' },
  { id: 'stress-grp-vpn-global', displayName: 'Global Zero Trust VPN', mailNickname: 'vpn-global' },
  { id: 'stress-grp-m365-collab', displayName: 'M365 Global Collaboration', mailNickname: 'm365-collab', unified: true },
  { id: 'stress-grp-ai-sandbox', displayName: 'AI Research Sandbox', mailNickname: 'ai-sandbox' },
  { id: 'stress-grp-privileged-workstations', displayName: 'Privileged Access Workstations', mailNickname: 'privileged-workstations' },
  { id: 'stress-grp-excl-break-glass', displayName: 'Exclusion - Break Glass Accounts', mailNickname: 'excl-break-glass' },
  { id: 'stress-grp-excl-legacy-kiosks', displayName: 'Exclusion - Legacy Kiosks', mailNickname: 'excl-legacy-kiosks' },
  { id: 'stress-grp-excl-lab-quarantine', displayName: 'Exclusion - Lab Quarantine', mailNickname: 'excl-lab-quarantine' },
  { id: 'stress-grp-excl-pilot-optout', displayName: 'Exclusion - Pilot Opt-Out', mailNickname: 'excl-pilot-optout' },
  { id: 'stress-grp-excl-executive-travel', displayName: 'Exclusion - Executive Travel Override', mailNickname: 'excl-exec-travel' },
];

export const stressGroups: GraphObject[] = groupSpecs.map((spec) => ({
  id: spec.id,
  displayName: spec.displayName,
  mailNickname: spec.mailNickname,
  securityEnabled: true,
  groupTypes: spec.unified ? ['Unified'] : [],
}));

export const stressDirectoryRoles: GraphObject[] = [
  directoryRole('stress-role-global-admin', 'Global Administrator', 'Full administrative access across Microsoft Entra ID and Intune.', '62e90394-69f5-4237-9190-012177145e10'),
  directoryRole('stress-role-intune-admin', 'Intune Administrator', 'Manages Intune devices, apps, and endpoint configuration policies.', '3a2c62db-5318-420d-8d74-23affee5d9d5'),
  directoryRole('stress-role-ca-admin', 'Conditional Access Administrator', 'Configures Conditional Access policies and named locations.', 'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9'),
  directoryRole('stress-role-security-admin', 'Security Administrator', 'Manages security alerts, defender baselines, and identity protection.', '194ae4cb-b126-40b2-bd5b-6091b380977d'),
  directoryRole('stress-role-security-reader', 'Security Reader', 'Read-only access to sign-in logs and security configuration.', '5d6b6bb7-de71-4623-b4af-96380a352509'),
  directoryRole('stress-role-global-reader', 'Global Reader', 'Read-only visibility across all directory and endpoint settings.', 'f2ef992c-3afb-46b9-b7cf-a126ee74c451'),
  directoryRole('stress-role-priv-role-admin', 'Privileged Role Administrator', 'Manages role assignments and PIM workflows.', 'e8611ab8-c189-46e8-94e1-60213ab1f814'),
  directoryRole('stress-role-helpdesk-admin', 'Helpdesk Administrator', 'Resets passwords and troubleshoots user sign-ins.', '729827e3-9c14-49f7-bb1b-9608f156bbb8'),
];

const deviceProfiles: ReadonlyArray<{ os: string; manufacturer: string; model: string; prefix: string }> = [
  { os: 'Windows', manufacturer: 'Dell', model: 'Latitude 7450', prefix: 'WIN-CORP' },
  { os: 'Windows', manufacturer: 'Microsoft', model: 'Surface Laptop 7', prefix: 'WIN-EXEC' },
  { os: 'Windows', manufacturer: 'Microsoft', model: 'Cloud PC Enterprise 8vCPU', prefix: 'W365-CPC' },
  { os: 'macOS', manufacturer: 'Apple', model: 'MacBook Pro 16 M4', prefix: 'MAC-DEV' },
  { os: 'iOS', manufacturer: 'Apple', model: 'iPhone 16 Pro', prefix: 'IOS-MOB' },
  { os: 'iPadOS', manufacturer: 'Apple', model: 'iPad Air M3', prefix: 'IPAD-FLD' },
  { os: 'Android', manufacturer: 'Samsung', model: 'Galaxy S25 Enterprise', prefix: 'AND-WRK' },
];

export const stressManagedDevices: GraphObject[] = Array.from({ length: 142 }, (_, index) => {
  const number = pad2(index + 1);
  const profile = deviceProfiles[index % deviceProfiles.length];
  const isSharedKiosk = index >= 88 && index < 96;
  const userIndex = isSharedKiosk
    ? undefined
    : index < 60
      ? index
      : index < 96
        ? (index - 60) % 28
        : 60 + (index - 96);
  const primaryUser = userIndex !== undefined ? stressUsers[userIndex] : undefined;
  const complianceState =
    index % 7 === 1 ? 'noncompliant' : index % 11 === 4 ? 'unknown' : 'compliant';
  const deviceName = isSharedKiosk ? `KIOSK-SHARED-${number}` : `${profile.prefix}-${number}`;

  return {
    id: `stress-device-${number}`,
    azureADDeviceId: `aad-stress-device-${number}`,
    complianceState,
    deviceName,
    managementAgent: 'mdm',
    manufacturer: isSharedKiosk ? 'Lenovo' : profile.manufacturer,
    model: isSharedKiosk ? 'ThinkCentre Kiosk' : profile.model,
    operatingSystem: isSharedKiosk ? 'Windows' : profile.os,
    userDisplayName: primaryUser?.displayName,
    userId: primaryUser ? String(primaryUser.id) : '00000000-0000-0000-0000-000000000000',
    userPrincipalName: primaryUser?.userPrincipalName ?? '',
  };
});

const appNames = [
  'Microsoft 365 Enterprise Suite',
  'Microsoft Edge Security Baseline',
  'Global Zero Trust VPN Client',
  'Company Portal',
  'Microsoft Teams Enterprise',
  'Defender Endpoint Agent',
  'Contoso ERP Finance',
  'Contoso HR Workday Bridge',
  'Visual Studio Code Enterprise',
  'GitHub Desktop Enterprise',
  'Slack Enterprise Grid',
  'Zoom Workplace MDM',
  'Salesforce Mobile CRM',
  'ServiceNow Agent',
  'SAP Fiori Client',
  'Okta Verify Companion',
  'OneDrive Known Folder Sync',
  'Power BI Desktop',
  'Adobe Acrobat Enterprise',
  'Figma Desktop Managed',
  'Docker Desktop Business',
  'Legacy Kiosk Browser (Stale)',
  'Deprecated VPN v1 (Stale)',
  'Field Telemetry Collector',
] as const;

export const stressMobileApps: GraphObject[] = appNames.map((displayName, index) => {
  const number = pad2(index + 1);
  const iconKey = appIconKeys[index % appIconKeys.length];
  const isStaleUnassigned = index === 21 || index === 22;

  return {
    id: `stress-app-${number}`,
    appAvailability: 'global',
    displayName,
    informationUrl: `https://contoso-stress.example/apps/stress-app-${number}`,
    isAssigned: !isStaleUnassigned,
    largeIcon: sampleAppIcons[iconKey],
    publisher: index % 3 === 0 ? 'Microsoft' : 'Contoso IT',
  };
});

export const stressScopeTags: GraphObject[] = [
  { id: 'stress-scope-global', displayName: 'Global Core', description: 'Tenant-wide core security baseline scope.' },
  { id: 'stress-scope-na', displayName: 'North America', description: 'North America regional endpoints and apps.' },
  { id: 'stress-scope-emea', displayName: 'EMEA', description: 'European and Middle East endpoints and compliance.' },
  { id: 'stress-scope-apac', displayName: 'APAC', description: 'Asia-Pacific regional devices and policies.' },
  { id: 'stress-scope-engineering', displayName: 'Engineering', description: 'Developer workstations and build hosts.' },
  { id: 'stress-scope-finance', displayName: 'Finance SOX', description: 'Regulated financial workstations and apps.' },
  { id: 'stress-scope-security', displayName: 'Security Ops', description: 'SOC consoles and privileged access hosts.' },
  { id: 'stress-scope-executive', displayName: 'Executive VIP', description: 'Board and executive devices.' },
  { id: 'stress-scope-frontline', displayName: 'Frontline', description: 'Shared tablets and field service endpoints.' },
  { id: 'stress-scope-kiosk', displayName: 'Kiosks', description: 'Unattended lobby and floor kiosks.' },
  { id: 'stress-scope-lab', displayName: 'Lab Quarantine', description: 'Isolated test rings and hardware labs.' },
  { id: 'stress-scope-byod', displayName: 'BYOD Personal', description: 'MAM and personal enrolled devices.' },
];

const scopeTagIds = stressScopeTags.map((tag) => String(tag.id));

function pickScopeTags(seed: number, count: number): string[] {
  const result: string[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    result.push(scopeTagIds[(seed + offset * 5) % scopeTagIds.length]);
  }
  return [...new Set(result)];
}

export const stressCompliancePolicies: GraphObject[] = Array.from({ length: 28 }, (_, index) => {
  const number = pad2(index + 1);
  const platforms = ['windows10', 'macOS', 'iOS', 'androidForWork'] as const;
  const platform = platforms[index % platforms.length];
  const recent = index < 6;

  return {
    id: `stress-comp-${number}`,
    createdDateTime: '2025-04-10T09:00:00Z',
    description: `Compliance guardrail ${number} for ${platform} fleet encryption, firewall, and OS patch minimum.`,
    displayName: `Compliance ${number} - ${platform.toUpperCase()} ${index % 4 === 0 ? 'Zero Trust' : index % 4 === 1 ? 'SOX Hardened' : index % 4 === 2 ? 'Regional Baseline' : 'Field Standard'}`,
    lastModifiedDateTime: recent ? '2026-12-10T16:30:00Z' : '2025-09-14T11:15:00Z',
    platform,
    platforms: platform,
    roleScopeTagIds: pickScopeTags(index, 4),
  };
});

export const stressDeviceConfigurations: GraphObject[] = Array.from({ length: 28 }, (_, index) => {
  const number = pad2(index + 1);
  const platforms = ['windows10', 'macOS', 'iOS', 'androidEnterprise'] as const;
  const platform = platforms[index % platforms.length];
  const categories = ['Wi-Fi Certs', 'VPN Tunnel', 'BitLocker/FileVault', 'Kiosk Lockdown', 'Endpoint Firewall', 'Browser Hardening', 'Defender ATP'] as const;
  const category = categories[index % categories.length];

  return {
    id: `stress-cfg-${number}`,
    createdDateTime: '2025-05-02T08:00:00Z',
    description: `Device configuration ${number} deploying ${category} on ${platform}.`,
    displayName: `Config ${number} - ${category} (${platform})`,
    lastModifiedDateTime: index < 5 ? '2026-12-12T14:20:00Z' : '2025-10-20T10:00:00Z',
    platform,
    platforms: platform,
    roleScopeTagIds: pickScopeTags(index + 2, 4),
  };
});

export const stressSettingsCatalogPolicies: GraphObject[] = Array.from({ length: 32 }, (_, index) => {
  const number = pad2(index + 1);
  const platforms = ['windows10', 'macOS', 'iOS'] as const;
  const platform = platforms[index % platforms.length];
  const themes = ['ASR Rules', 'LAPS Credential Guard', 'USB Block', 'Windows Hello', 'Update Ring', 'TLS Cipher Hardening', 'Audit Logging', 'Edge SmartScreen'] as const;
  const theme = themes[index % themes.length];

  return {
    id: `stress-set-${number}`,
    createdDateTime: '2025-06-15T12:00:00Z',
    description: `Settings Catalog ${number} enforcing ${theme} controls across ${platform}.`,
    displayName: `Settings ${number} - ${theme} (${platform})`,
    lastModifiedDateTime: index < 6 ? '2026-12-15T18:05:00Z' : '2025-08-08T09:45:00Z',
    platform,
    platforms: platform,
    technologies: 'mdm',
    roleScopeTagIds: pickScopeTags(index + 5, 5),
  };
});

export const stressEnrollmentProfiles: GraphObject[] = Array.from({ length: 14 }, (_, index) => {
  const number = pad2(index + 1);
  const platforms = ['windows10', 'macOS', 'iOS'] as const;
  const platform = platforms[index % platforms.length];

  return {
    id: `stress-enroll-${number}`,
    createdDateTime: '2025-03-01T07:30:00Z',
    description: `Automated enrollment profile ${number} for ${platform} provisioning.`,
    displayName: `Enrollment ${number} - ${platform === 'windows10' ? 'Autopilot User-Driven' : platform === 'macOS' ? 'ADE Mac Provisioning' : 'Supervised iOS DEP'}`,
    lastModifiedDateTime: index < 3 ? '2026-12-08T13:10:00Z' : '2025-07-19T15:00:00Z',
    platform,
    platforms: platform,
    roleScopeTagIds: pickScopeTags(index + 7, 4),
  };
});

export const stressAssignmentFilters: GraphObject[] = [
  filter('stress-flt-win-corp', 'Corporate Windows 11 Devices', 'windows10AndLater', '(device.deviceOwnership -eq "Corporate") and (device.osVersion -startsWith "10.0.2")'),
  filter('stress-flt-win-cloudpc', 'Windows 365 Cloud PCs', 'windows10AndLater', '(device.model -contains "Cloud PC")'),
  filter('stress-flt-mac-m4', 'Apple Silicon Developer Macs', 'macOS', '(device.manufacturer -eq "Apple") and (device.deviceName -startsWith "MAC-DEV-")'),
  filter('stress-flt-ios-supervised', 'Supervised Corporate iPhones', 'iOS', '(device.isSupervised -eq true) and (device.deviceOwnership -eq "Corporate")'),
  filter('stress-flt-ipad-field', 'Field Service iPads', 'iOS', '(device.deviceName -startsWith "IPAD-FLD-")'),
  filter('stress-flt-android-work', 'Android Enterprise Work Profile', 'androidForWork', '(device.enrollmentProfileName -contains "Work")'),
  filter('stress-flt-byod-personal', 'Personal BYOD Devices', 'windows10AndLater', '(device.deviceOwnership -eq "Personal")'),
  filter('stress-flt-shared-kiosks', 'Shared Unattended Kiosks', 'windows10AndLater', '(device.deviceName -startsWith "KIOSK-SHARED-")'),
  filter('stress-flt-exec-hardware', 'Executive Surface Hardware', 'windows10AndLater', '(device.deviceName -startsWith "WIN-EXEC-")'),
  filter('stress-flt-noncompliant-watch', 'Legacy OS Patch Watchlist', 'windows10AndLater', '(device.osVersion -startsWith "10.0.19")'),
  filter('stress-flt-emea-geo', 'EMEA Enrollment Tag', 'windows10AndLater', '(device.enrollmentProfileName -contains "EMEA")'),
  filter('stress-flt-na-geo', 'NA Enrollment Tag', 'windows10AndLater', '(device.enrollmentProfileName -contains "NA")'),
  filter('stress-flt-soc-paw', 'Privileged Access Workstations', 'windows10AndLater', '(device.deviceCategory -eq "PAW")'),
  filter('stress-flt-lab-vms', 'Isolated Lab VMs', 'windows10AndLater', '(device.model -contains "Virtual")'),
];

const userIds = stressUsers.map((item) => String(item.id));

function sliceUsers(start: number, count: number, step = 1): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(userIds[(start + i * step) % userIds.length]);
  }
  return [...new Set(result)];
}

const stressGroupMemberIds: Record<string, readonly string[]> = {
  'stress-grp-all-corp-users': sliceUsers(0, 415, 1),
  'stress-grp-all-managed-endpoints': sliceUsers(0, 64, 1),
  'stress-grp-global-security-baseline': sliceUsers(0, 40, 1),
  'stress-grp-emea-engineering': sliceUsers(0, 28, 2),
  'stress-grp-na-commercial': sliceUsers(1, 28, 2),
  'stress-grp-apac-operations': sliceUsers(2, 20, 3),
  'stress-grp-frontline-field': sliceUsers(3, 24, 2),
  'stress-grp-windows-enterprise': sliceUsers(0, 32, 1),
  'stress-grp-macos-developers': sliceUsers(4, 18, 3),
  'stress-grp-ios-supervised': sliceUsers(5, 22, 2),
  'stress-grp-android-work': sliceUsers(6, 16, 3),
  'stress-grp-cloudpc-users': sliceUsers(2, 18, 3),
  'stress-grp-exec-vips': sliceUsers(0, 8, 7),
  'stress-grp-finance-sox': sliceUsers(3, 14, 4),
  'stress-grp-security-ops': sliceUsers(0, 10, 5),
  'stress-grp-intune-admins': sliceUsers(0, 6, 4),
  'stress-grp-ca-pilots': sliceUsers(0, 12, 5),
  'stress-grp-update-ring-fast': sliceUsers(0, 15, 4),
  'stress-grp-update-ring-broad': sliceUsers(10, 36, 1),
  'stress-grp-byod-personal': sliceUsers(12, 16, 3),
  'stress-grp-shared-kiosks': sliceUsers(15, 10, 4),
  'stress-grp-vpn-global': sliceUsers(0, 38, 1),
  'stress-grp-m365-collab': sliceUsers(0, 46, 1),
  'stress-grp-ai-sandbox': sliceUsers(8, 12, 4),
  'stress-grp-privileged-workstations': sliceUsers(0, 6, 6),
  'stress-grp-excl-break-glass': ['stress-user-59', 'stress-user-60'],
  'stress-grp-excl-legacy-kiosks': ['stress-user-41', 'stress-user-42', 'stress-user-43', 'stress-user-44'],
  'stress-grp-excl-lab-quarantine': ['stress-user-45', 'stress-user-46', 'stress-user-47', 'stress-user-48'],
  'stress-grp-excl-pilot-optout': ['stress-user-12', 'stress-user-24', 'stress-user-36'],
  'stress-grp-excl-executive-travel': ['stress-user-01', 'stress-user-08', 'stress-user-15'],
};

const stressDirectoryRoleMemberIds: Record<string, readonly string[]> = {
  'stress-role-global-admin': ['stress-user-01', 'stress-user-59', 'stress-user-60'],
  'stress-role-intune-admin': ['stress-user-01', 'stress-user-03', 'stress-user-05'],
  'stress-role-ca-admin': ['stress-user-01', 'stress-user-02', 'stress-user-06'],
  'stress-role-security-admin': ['stress-user-02', 'stress-user-06', 'stress-user-11'],
  'stress-role-security-reader': ['stress-user-04', 'stress-user-07', 'stress-user-14'],
  'stress-role-global-reader': ['stress-user-08', 'stress-user-09', 'stress-user-15'],
  'stress-role-priv-role-admin': ['stress-user-01', 'stress-user-59'],
  'stress-role-helpdesk-admin': ['stress-user-10', 'stress-user-16', 'stress-user-22'],
};

export const stressMembersByGroupId: Record<string, GraphObject[]> = Object.fromEntries(
  Object.entries(stressGroupMemberIds).map(([groupId, memberIds]) => [
    groupId,
    memberIds.map((id) => directoryObject(requireObject(stressUsers, id), 'user')),
  ]),
);

export const stressMembersByDirectoryRoleId: Record<string, GraphObject[]> = Object.fromEntries(
  Object.entries(stressDirectoryRoleMemberIds).map(([roleId, memberIds]) => [
    roleId,
    memberIds.map((id) => directoryObject(requireObject(stressUsers, id), 'user')),
  ]),
);

export const stressMembershipsByUserId: Record<string, GraphObject[]> = buildMembershipsByUserId();

function buildMembershipsByUserId(): Record<string, GraphObject[]> {
  const memberships = new Map<string, GraphObject[]>(stressUsers.map((item) => [String(item.id), []]));

  for (const [groupId, memberIds] of Object.entries(stressGroupMemberIds)) {
    const groupObj = directoryObject(requireObject(stressGroups, groupId), 'group');
    for (const userId of memberIds) {
      memberships.get(userId)?.push(groupObj);
    }
  }

  for (const [roleId, memberIds] of Object.entries(stressDirectoryRoleMemberIds)) {
    const roleObj = directoryObject(requireObject(stressDirectoryRoles, roleId), 'directoryRole');
    for (const userId of memberIds) {
      memberships.get(userId)?.push(roleObj);
    }
  }

  return Object.fromEntries([...memberships.entries()].filter(([, list]) => list.length > 0));
}

export const stressDetectedAppsByDeviceId: Record<string, GraphObject[]> = Object.fromEntries(
  stressManagedDevices.slice(0, 48).map((dev, index) => {
    const deviceId = String(dev.id);
    const installed = [0, 1, 2, 3].map((offset) => {
      const appObj = stressMobileApps[(index + offset * 5) % stressMobileApps.length];
      return {
        id: `stress-detected-${deviceId}-${String(appObj.id)}`,
        displayName: String(appObj.displayName),
        publisher: String(appObj.publisher),
        version: `2026.${(index % 12) + 1}.${offset + 2}`,
      };
    });
    return [deviceId, installed];
  }),
);

const inclusionGroupIds = groupSpecs.slice(0, 25).map((spec) => spec.id);
const exclusionGroupIds = groupSpecs.slice(25).map((spec) => spec.id);
const filterIds = stressAssignmentFilters.map((item) => String(item.id));

function buildStressAssignments(): Record<string, GraphObject[]> {
  const assignments: Record<string, GraphObject[]> = {};

  // Mobile apps: mix of All Users, All Devices, large groups + explicit exclusions + filters
  stressMobileApps.forEach((appObj, index) => {
    const appId = String(appObj.id);
    // Keep 2 stale unassigned apps for hygiene auditing
    if (index === 21 || index === 22) {
      return;
    }

    const list: GraphObject[] = [];
    const primaryFilter = filterIds[index % filterIds.length];
    const exclusionGroup = exclusionGroupIds[index % exclusionGroupIds.length];

    if (index < 6) {
      list.push(assignment(`sa-${appId}-all-users`, 'required', allUsersTarget(primaryFilter, 'include')));
      list.push(assignment(`sa-${appId}-excl`, 'required', exclusionGroupTarget(exclusionGroup)));
    } else if (index < 10) {
      list.push(assignment(`sa-${appId}-all-devices`, 'required', allDevicesTarget(primaryFilter, 'exclude')));
      list.push(assignment(`sa-${appId}-excl`, 'required', exclusionGroupTarget(exclusionGroup)));
    } else {
      const primaryGroup = inclusionGroupIds[index % inclusionGroupIds.length];
      const secondaryGroup = inclusionGroupIds[(index + 7) % inclusionGroupIds.length];
      list.push(assignment(`sa-${appId}-grp1`, index % 3 === 0 ? 'available' : 'required', groupTarget(primaryGroup, primaryFilter, 'include')));
      list.push(assignment(`sa-${appId}-grp2`, 'required', groupTarget(secondaryGroup)));
      list.push(assignment(`sa-${appId}-excl`, 'required', exclusionGroupTarget(exclusionGroup)));
    }

    assignments[appId] = list;
  });

  // Compliance, Device Config, Settings Catalog, and Enrollment policies
  const policyCollections: GraphObject[][] = [
    stressCompliancePolicies,
    stressDeviceConfigurations,
    stressSettingsCatalogPolicies,
    stressEnrollmentProfiles,
  ];

  let policyCounter = 0;
  for (const collection of policyCollections) {
    for (const pol of collection) {
      const polId = String(pol.id);
      const index = policyCounter;
      policyCounter += 1;

      // Leave a few policies intentionally unassigned for stale/unconnected audit checks
      if (index % 19 === 18) {
        continue;
      }

      const list: GraphObject[] = [];
      const flt = filterIds[index % filterIds.length];
      const excl = exclusionGroupIds[index % exclusionGroupIds.length];

      if (index % 5 === 0) {
        list.push(assignment(`sa-${polId}-all-devices`, 'required', allDevicesTarget(flt, index % 2 === 0 ? 'include' : 'exclude')));
        list.push(assignment(`sa-${polId}-excl`, 'required', exclusionGroupTarget(excl)));
      } else if (index % 5 === 1) {
        list.push(assignment(`sa-${polId}-all-users`, 'required', allUsersTarget(flt, 'include')));
        list.push(assignment(`sa-${polId}-excl`, 'required', exclusionGroupTarget(excl)));
      } else {
        const grpA = inclusionGroupIds[index % inclusionGroupIds.length];
        const grpB = inclusionGroupIds[(index + 5) % inclusionGroupIds.length];
        list.push(assignment(`sa-${polId}-grpA`, 'required', groupTarget(grpA, flt, 'include')));
        list.push(assignment(`sa-${polId}-grpB`, 'required', groupTarget(grpB)));
        if (index % 2 === 0) {
          list.push(assignment(`sa-${polId}-excl`, 'required', exclusionGroupTarget(excl)));
        }
      }

      assignments[polId] = list;
    }
  }

  return assignments;
}

export const stressAssignmentsByOwnerId: Record<string, GraphObject[]> = buildStressAssignments();

export const stressSignIns: GraphSignIn[] = buildStressSignIns();

function buildStressSignIns(): GraphSignIn[] {
  const scenarios: Array<{
    id: string;
    createdDateTime: string;
    userIndex: number;
    deviceIndex: number;
    appIndex: number;
    status: 'success' | 'failure' | 'reportOnlySuccess' | 'notApplied';
    errorCode: number;
    city: string;
    state: string;
    country: string;
    ip: string;
    policies: GraphObject[];
  }> = [
    {
      id: 'stress-signin-01',
      createdDateTime: '2026-12-19T18:45:00Z',
      userIndex: 0,
      deviceIndex: 1,
      appIndex: 6,
      status: 'failure',
      errorCode: 53003,
      city: 'Seattle',
      state: 'WA',
      country: 'US',
      ip: '203.0.113.41',
      policies: [
        caPolicy('stress-ca-block-noncompliant-erp', 'CA01 - Require compliant device for Contoso ERP Finance', 'failure', ['compliantDevice', 'block'], []),
        caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'success', ['mfa'], []),
        caPolicy('stress-ca-breakglass-excl', 'CA09 - Block legacy auth (Break Glass excluded)', 'notApplied', [], []),
      ],
    },
    {
      id: 'stress-signin-02',
      createdDateTime: '2026-12-19T17:12:00Z',
      userIndex: 0,
      deviceIndex: 0,
      appIndex: 0,
      status: 'success',
      errorCode: 0,
      city: 'Seattle',
      state: 'WA',
      country: 'US',
      ip: '198.51.100.12',
      policies: [
        caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'success', ['mfa'], []),
        caPolicy('stress-ca-compliant-m365', 'CA03 - Require compliant device for M365 Enterprise', 'success', ['compliantDevice'], []),
      ],
    },
    {
      id: 'stress-signin-03',
      createdDateTime: '2026-12-19T16:04:00Z',
      userIndex: 1,
      deviceIndex: 1,
      appIndex: 2,
      status: 'failure',
      errorCode: 53003,
      city: 'London',
      state: 'LND',
      country: 'GB',
      ip: '203.0.113.88',
      policies: [
        caPolicy('stress-ca-vpn-compliant', 'CA04 - Block noncompliant devices from Global VPN', 'failure', ['block'], []),
      ],
    },
    {
      id: 'stress-signin-04',
      createdDateTime: '2026-12-19T15:30:00Z',
      userIndex: 2,
      deviceIndex: 8,
      appIndex: 6,
      status: 'failure',
      errorCode: 53003,
      city: 'Frankfurt',
      state: 'HE',
      country: 'DE',
      ip: '203.0.113.104',
      policies: [
        caPolicy('stress-ca-sox-trusted-location', 'CA05 - Require trusted corporate IP for SOX Finance apps', 'failure', ['block'], []),
        caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'success', ['mfa'], []),
      ],
    },
    {
      id: 'stress-signin-05',
      createdDateTime: '2026-12-19T14:55:00Z',
      userIndex: 3,
      deviceIndex: 15,
      appIndex: 8,
      status: 'failure',
      errorCode: 53003,
      city: 'Austin',
      state: 'TX',
      country: 'US',
      ip: '203.0.113.117',
      policies: [
        caPolicy('stress-ca-block-byod-dev', 'CA06 - Block unmanaged BYOD access to Engineering repos', 'failure', ['compliantDevice', 'block'], []),
      ],
    },
    {
      id: 'stress-signin-06',
      createdDateTime: '2026-12-19T13:18:00Z',
      userIndex: 5,
      deviceIndex: 22,
      appIndex: 12,
      status: 'failure',
      errorCode: 53003,
      city: 'Tokyo',
      state: '13',
      country: 'JP',
      ip: '203.0.113.152',
      policies: [
        caPolicy('stress-ca-high-risk-block', 'CA07 - Block high-risk sign-ins from unfamiliar IPs', 'failure', ['block'], []),
      ],
    },
    {
      id: 'stress-signin-07',
      createdDateTime: '2026-12-19T12:40:00Z',
      userIndex: 7,
      deviceIndex: 29,
      appIndex: 4,
      status: 'reportOnlySuccess',
      errorCode: 0,
      city: 'New York',
      state: 'NY',
      country: 'US',
      ip: '198.51.100.77',
      policies: [
        caPolicy('stress-ca-report-token-protection', 'CA08 - Report-only Token Protection for Teams', 'reportOnlySuccess', ['mfa'], ['signInFrequency']),
      ],
    },
    {
      id: 'stress-signin-08',
      createdDateTime: '2026-12-19T11:20:00Z',
      userIndex: 58,
      deviceIndex: 58,
      appIndex: 0,
      status: 'notApplied',
      errorCode: 0,
      city: 'Redmond',
      state: 'WA',
      country: 'US',
      ip: '198.51.100.250',
      policies: [
        caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'notApplied', [], []),
        caPolicy('stress-ca-breakglass-excl', 'CA09 - Block legacy auth (Break Glass excluded)', 'notApplied', [], []),
      ],
    },
  ];

  // Add 20 additional deterministic sign-ins across users/devices/apps (including more blocked CA sign-ins)
  for (let i = 0; i < 20; i += 1) {
    const userIndex = (i * 2 + 4) % 56;
    const deviceIndex = (i * 3 + 1) % 88;
    const appIndex = (i * 2) % 20;
    const isBlocked = i % 3 === 0;
    const isReportOnly = i % 3 === 1 && i % 2 === 0;
    const status = isBlocked ? 'failure' : isReportOnly ? 'reportOnlySuccess' : 'success';
    const hour = pad2(23 - (i % 18));
    const day = i < 10 ? '18' : '17';

    scenarios.push({
      id: `stress-signin-${pad2(i + 9)}`,
      createdDateTime: `2026-12-${day}T${hour}:15:00Z`,
      userIndex,
      deviceIndex,
      appIndex,
      status,
      errorCode: isBlocked ? 53003 : 0,
      city: i % 3 === 0 ? 'Dublin' : i % 3 === 1 ? 'Chicago' : 'Singapore',
      state: i % 3 === 0 ? 'D' : i % 3 === 1 ? 'IL' : 'SG',
      country: i % 3 === 0 ? 'IE' : i % 3 === 1 ? 'US' : 'SG',
      ip: isBlocked ? `203.0.113.${20 + i}` : `198.51.100.${30 + i}`,
      policies: isBlocked
        ? [
            caPolicy(
              `stress-ca-block-${pad2(i + 1)}`,
              `CA${pad2(i + 10)} - Require compliant endpoint for ${String(stressMobileApps[appIndex].displayName)}`,
              'failure',
              ['compliantDevice', 'block'],
              [],
            ),
            caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'success', ['mfa'], []),
          ]
        : isReportOnly
          ? [
              caPolicy(
                `stress-ca-ro-${pad2(i + 1)}`,
                `CA${pad2(i + 30)} - Report-only device filter check`,
                'reportOnlySuccess',
                ['mfa'],
                ['signInFrequency'],
              ),
            ]
          : [
              caPolicy('stress-ca-mfa-all-users', 'CA02 - Require phishing-resistant MFA for All Users', 'success', ['mfa'], []),
            ],
    });
  }

  return scenarios.map((item) => {
    const userObj = stressUsers[item.userIndex];
    const deviceObj = stressManagedDevices[item.deviceIndex];
    const appObj = stressMobileApps[item.appIndex];
    const appName = String(appObj.displayName);

    return {
      id: item.id,
      appDisplayName: appName,
      appId: `${String(appObj.id)}-resource`,
      appliedConditionalAccessPolicies: item.policies,
      clientAppUsed: 'Browser',
      conditionalAccessStatus: item.status,
      correlationId: `${item.id}-correlation`,
      createdDateTime: item.createdDateTime,
      deviceDetail: {
        browser: 'Edge',
        deviceId: deviceObj.azureADDeviceId,
        displayName: deviceObj.deviceName,
        isCompliant: deviceObj.complianceState === 'compliant',
        isManaged: true,
        operatingSystem: deviceObj.operatingSystem,
        trustType: 'Azure AD joined',
      },
      ipAddress: item.ip,
      isInteractive: true,
      location: { city: item.city, countryOrRegion: item.country, state: item.state },
      resourceDisplayName: appName,
      resourceId: `${String(appObj.id)}-resource`,
      riskDetail: item.status === 'failure' ? 'unfamiliarFeatures' : 'none',
      riskEventTypes_v2: item.status === 'failure' ? ['unfamiliarFeatures'] : [],
      riskLevelAggregated: item.status === 'failure' ? 'medium' : 'none',
      riskLevelDuringSignIn: item.status === 'failure' ? 'medium' : 'none',
      riskState: item.status === 'failure' ? 'atRisk' : 'none',
      status: {
        additionalDetails: item.errorCode === 0 ? 'MFA satisfied' : 'Access blocked by Conditional Access',
        errorCode: item.errorCode,
        failureReason:
          item.errorCode === 0
            ? undefined
            : 'Access has been blocked due to Conditional Access policies.',
      },
      userDisplayName: userObj.displayName,
      userId: userObj.id,
      userPrincipalName: userObj.userPrincipalName,
    };
  });
}

export function stressUserPhotoDataUrl(userId: string): string {
  const userObject = stressUsers.find((candidate) => candidate.id === userId);
  const name = String(userObject?.displayName ?? 'Stress User');
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const hue = Math.abs([...userId].reduce((total, char) => total + char.charCodeAt(0), 0)) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="hsl(${hue} 70% 30%)"/><text x="48" y="58" text-anchor="middle" font-size="34" font-family="Segoe UI,Arial" font-weight="700" fill="white">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function directoryRole(id: string, displayName: string, description: string, roleTemplateId: string): GraphObject {
  return { id, displayName, description, roleTemplateId };
}

function filter(id: string, displayName: string, platform: string, rule: string): GraphObject {
  return { id, displayName, platform, rule };
}

function directoryObject(object: GraphObject, type: 'directoryRole' | 'group' | 'user'): GraphObject {
  return {
    ...object,
    '@odata.type': `#microsoft.graph.${type}`,
  };
}

function requireObject(items: GraphObject[], id: string): GraphObject {
  const object = items.find((candidate) => candidate.id === id);
  if (!object) {
    throw new Error(`Stress tenant object ${id} was not found.`);
  }
  return object;
}

function assignment(id: string, intent: string, target: GraphObject): GraphObject {
  return { id, intent, source: 'direct', target };
}

function allDevicesTarget(filterId?: string, filterType?: string): GraphObject {
  return {
    '@odata.type': '#microsoft.graph.allDevicesAssignmentTarget',
    ...(filterId ? { deviceAndAppManagementAssignmentFilterId: filterId, deviceAndAppManagementAssignmentFilterType: filterType } : {}),
  };
}

function allUsersTarget(filterId?: string, filterType?: string): GraphObject {
  return {
    '@odata.type': '#microsoft.graph.allLicensedUsersAssignmentTarget',
    ...(filterId ? { deviceAndAppManagementAssignmentFilterId: filterId, deviceAndAppManagementAssignmentFilterType: filterType } : {}),
  };
}

function groupTarget(groupId: string, filterId?: string, filterType?: string): GraphObject {
  return {
    '@odata.type': '#microsoft.graph.groupAssignmentTarget',
    ...(filterId ? { deviceAndAppManagementAssignmentFilterId: filterId, deviceAndAppManagementAssignmentFilterType: filterType } : {}),
    groupId,
  };
}

function exclusionGroupTarget(groupId: string): GraphObject {
  return {
    '@odata.type': '#microsoft.graph.exclusionGroupAssignmentTarget',
    groupId,
  };
}

function caPolicy(
  id: string,
  displayName: string,
  result: string,
  enforcedGrantControls: string[],
  enforcedSessionControls: string[],
): GraphObject {
  return { id, displayName, enforcedGrantControls, enforcedSessionControls, result };
}
