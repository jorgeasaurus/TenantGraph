export type SampleGuideStep = {
  body: string;
  id: string;
  scrollBlock?: ScrollLogicalPosition;
  target?: string;
  title: string;
};

export const sampleGuideSteps = [
  {
    id: 'orientation',
    scrollBlock: 'center',
    target: '[data-guide="graph-canvas"]',
    title: 'Explore the interactive SVG canvas',
    body: 'Pan the background and scroll to zoom. Drag any node to pin it in place, double-click a node to expand its neighborhood, click +N aggregate pills to reveal more neighbors, or press F to fit.',
  },
  {
    id: 'search',
    scrollBlock: 'center',
    target: '[data-guide="toolbar-search"]',
    title: 'Press ⌘K / Ctrl+K (or /) for the Command Omnibox',
    body: 'Search Macrodata, Kier, Severed Floor, or Mark. Use `path:` to trace connections, `#` for filters, or `>` for commands.',
  },
  {
    id: 'filters',
    scrollBlock: 'center',
    target: '[data-guide="object-types"]',
    title: 'Filter by object family or quick lens',
    body: 'Open the Filters drawer or type `#` in the omnibox to isolate people, devices, groups, apps, policies, or guardrails.',
  },
  {
    id: 'relationships',
    scrollBlock: 'center',
    target: '[data-guide="relationships"]',
    title: 'Control relationship noise',
    body: 'Toggle relationship families on and off to isolate assignments, group membership, sign-ins, and Conditional Access decisions.',
  },
  {
    id: 'details',
    scrollBlock: 'center',
    target: '[data-guide="details"]',
    title: 'Inspect and expand in one contextual drawer',
    body: 'Selecting an object opens the unified inspector with Overview, Links, Path, and Sign-ins tabs — press E to expand or C to copy evidence.',
  },
  {
    id: 'path',
    scrollBlock: 'center',
    target: '[data-guide="path-finder"]',
    title: 'Explain why something applies',
    body: 'Use the Path tab (press P) or `A -> B` in the omnibox to trace step-by-step connections without losing your place.',
  },
  {
    id: 'signins',
    scrollBlock: 'center',
    target: '[data-guide="signins"]',
    title: 'Investigate Conditional Access sign-ins',
    body: 'Open the Sign-ins tab (press S) to inspect blocked policies and project events onto the graph while keeping your event list intact.',
  },
  {
    id: 'return',
    scrollBlock: 'center',
    target: '[data-guide="guide-button"], [data-guide="account-menu"]',
    title: 'Reopen this walkthrough anytime (Esc to close)',
    body: 'The sample tenant runs on local example data. Reopen this tour from the ? button or account menu, and exit sample mode when you are ready to connect a live tenant.',
  },
] as const satisfies readonly SampleGuideStep[];

export function walkthroughStepsForMode(isSampleTenant: boolean): readonly SampleGuideStep[] {
  if (isSampleTenant) {
    return sampleGuideSteps;
  }

  return sampleGuideSteps.map((step) => {
    if (step.id === 'search') {
      return {
        ...step,
        body: 'Search any user, device, group, app, or policy in your tenant. Use `path:` to trace connections, `#` for filters, or `>` for commands.',
      };
    }
    if (step.id === 'return') {
      return {
        ...step,
        body: 'This walkthrough appears automatically only on your first sign-in. Reopen it anytime from the ? button in the top bar or the account menu on mobile.',
      };
    }
    return step;
  });
}
