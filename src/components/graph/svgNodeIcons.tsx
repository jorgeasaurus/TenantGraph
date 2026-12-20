import {
  Activity,
  AppWindow,
  ClipboardCheck,
  Cloud,
  FileCheck2,
  Filter,
  GitBranch,
  Laptop,
  MapPin,
  Monitor,
  Pin,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Tag,
  User,
  Users,
} from 'lucide-react';
import type { ReactElement } from 'react';
import type { TenantNode, TenantNodeType } from '../../models/tenantGraph';
import { metadataText } from '../../utils/graphUtils';

type SvgIconProps = {
  'aria-hidden': true;
  className: string;
  height: number;
  strokeWidth: number;
  width: number;
  x: number;
  y: number;
};

type IconRenderer = (props: SvgIconProps) => ReactElement;

const renderByType: Record<TenantNodeType, IconRenderer> = {
  app: (p) => <AppWindow {...p} />,
  appAssignment: (p) => <GitBranch {...p} />,
  assignmentFilter: (p) => <Filter {...p} />,
  cloudApp: (p) => <Cloud {...p} />,
  compliancePolicy: (p) => <FileCheck2 {...p} />,
  conditionalAccessPolicy: (p) => <ShieldAlert {...p} />,
  device: (p) => <Monitor {...p} />,
  deviceConfigurationProfile: (p) => <Settings {...p} />,
  directoryRole: (p) => <ShieldCheck {...p} />,
  enrollmentProfile: (p) => <ClipboardCheck {...p} />,
  group: (p) => <Users {...p} />,
  networkLocation: (p) => <MapPin {...p} />,
  scopeTag: (p) => <Tag {...p} />,
  settingsCatalogPolicy: (p) => <SlidersHorizontal {...p} />,
  signInEvent: (p) => <Activity {...p} />,
  user: (p) => <User {...p} />,
};

function renderDeviceIcon(node: Pick<TenantNode, 'metadata' | 'subtitle'>, props: SvgIconProps): ReactElement {
  const os = (metadataText(node, 'os') ?? node.subtitle ?? '').toLowerCase();
  if (os.includes('ios') || os.includes('ipad') || os.includes('android') || os.includes('iphone')) {
    return <Smartphone {...props} />;
  }
  if (os.includes('mac')) {
    return <Laptop {...props} />;
  }
  return <Monitor {...props} />;
}

export function SvgNodeIcon({
  node,
  size,
}: {
  node: Pick<TenantNode, 'metadata' | 'subtitle' | 'type'>;
  size: number;
}) {
  const half = size / 2;
  const props: SvgIconProps = {
    'aria-hidden': true,
    className: 'gr-node-icon',
    height: size,
    strokeWidth: 1.85,
    width: size,
    x: -half,
    y: -half,
  };

  if (node.type === 'device') {
    return renderDeviceIcon(node, props);
  }
  return (renderByType[node.type] ?? renderByType.device)(props);
}

export function SvgPinBadge({ r }: { r: number }) {
  return (
    <g
      className="gr-node-pin"
      transform={`translate(${(r * 0.72).toFixed(1)},${(-(r + 2)).toFixed(1)})`}
      aria-hidden="true"
    >
      <circle r={5.5} className="gr-node-pin-bg" />
      <Pin x={-3.5} y={-3.5} width={7} height={7} strokeWidth={2.2} className="gr-node-pin-icon" />
    </g>
  );
}
