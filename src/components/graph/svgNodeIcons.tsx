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
import type { TenantNode } from '../../models/tenantGraph';
import { metadataText } from '../../utils/graphUtils';

export function SvgNodeIcon({
  node,
  size,
}: {
  node: Pick<TenantNode, 'metadata' | 'subtitle' | 'type'>;
  size: number;
}) {
  const half = size / 2;
  const props = {
    'aria-hidden': true as const,
    className: 'gr-node-icon',
    height: size,
    strokeWidth: 1.85,
    width: size,
    x: -half,
    y: -half,
  };

  if (node.type === 'device') {
    const os = (metadataText(node, 'os') ?? node.subtitle ?? '').toLowerCase();
    if (os.includes('ios') || os.includes('ipad') || os.includes('android') || os.includes('iphone')) {
      return <Smartphone {...props} />;
    }
    if (os.includes('mac')) {
      return <Laptop {...props} />;
    }
    return <Monitor {...props} />;
  }

  switch (node.type) {
    case 'app':
      return <AppWindow {...props} />;
    case 'appAssignment':
      return <GitBranch {...props} />;
    case 'assignmentFilter':
      return <Filter {...props} />;
    case 'cloudApp':
      return <Cloud {...props} />;
    case 'compliancePolicy':
      return <FileCheck2 {...props} />;
    case 'conditionalAccessPolicy':
      return <ShieldAlert {...props} />;
    case 'deviceConfigurationProfile':
      return <Settings {...props} />;
    case 'directoryRole':
      return <ShieldCheck {...props} />;
    case 'enrollmentProfile':
      return <ClipboardCheck {...props} />;
    case 'group':
      return <Users {...props} />;
    case 'networkLocation':
      return <MapPin {...props} />;
    case 'scopeTag':
      return <Tag {...props} />;
    case 'settingsCatalogPolicy':
      return <SlidersHorizontal {...props} />;
    case 'signInEvent':
      return <Activity {...props} />;
    case 'user':
      return <User {...props} />;
    default:
      return <Monitor {...props} />;
  }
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
