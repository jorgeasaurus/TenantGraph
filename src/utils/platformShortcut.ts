export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? nav.userAgent ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function commandShortcutLabel(): string {
  return isApplePlatform() ? '⌘K' : 'Ctrl+K';
}
