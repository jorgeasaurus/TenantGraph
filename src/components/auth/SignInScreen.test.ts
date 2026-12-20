import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { signInErrorMessage } from '../../auth/signInErrors';
import { accessRequirementItems, tenantGraphGitHubUrl } from './accessResources';
import { AmbientGridBackground } from './AmbientGridBackground';

describe('signInErrorMessage', () => {
  it('shows a retry-safe message when the popup is canceled', () => {
    expect(signInErrorMessage(new Error('user_cancelled: user closed the popup'))).toBe(
      'Sign-in was canceled. Use Sign In with Microsoft when you are ready.',
    );
  });

  it('keeps popup guidance for other sign-in failures', () => {
    expect(signInErrorMessage(new Error('popup blocked'))).toBe(
      'Sign-in failed. Check popup settings and try again.',
    );
  });
});

describe('landing access resources', () => {
  it('documents live-tenant access requirements and the project repository', () => {
    expect(tenantGraphGitHubUrl).toBe('https://github.com/jorgeasaurus/TenantGraph');
    expect(accessRequirementItems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Microsoft Entra app registration'),
        expect.stringContaining('Microsoft Graph admin consent'),
        expect.stringContaining('Reports Reader or Security Reader'),
        expect.stringContaining('Policy.Read.ConditionalAccess'),
      ]),
    );
  });
});

describe('CSS ambient sign-in backdrop', () => {
  it('renders Vantage-style SVG tenant constellation with aggregate pills, CA rings, and signal flows without WebGL canvas', () => {
    const html = renderToStaticMarkup(createElement(AmbientGridBackground));

    expect(html).toContain('css-ambient-topology');
    expect(html).toContain('ambient-grid-layer');
    expect(html).toContain('ambient-topology-svg');
    expect(html).toContain('ambient-node-hollow');
    expect(html).toContain('+24 Devices');
    expect(html).toContain('+18 Policies');
    expect(html).toContain('ambient-flow');
    expect(html).toContain('ambient-cursor-spotlight');
    expect(html).toContain('ambient-tether-line');
    expect(html).toContain('ambient-click-ripple');
    expect(html).toContain('Entra ID');
    expect(html).not.toContain('<canvas');
  });
});
