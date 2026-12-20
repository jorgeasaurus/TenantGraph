import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuickStartBar } from './QuickStartBar';

describe('QuickStartBar', () => {
  it('renders all 3 quick-start scenarios and dismiss button when visible', () => {
    const html = renderToStaticMarkup(
      <QuickStartBar visible onDismiss={() => undefined} onRunScenario={() => undefined} />,
    );

    expect(html).toContain('Audit Broad Assignments');
    expect(html).toContain('Investigate Blocked CA Sign-In');
    expect(html).toContain('Trace Policy Path');
    expect(html).toContain('Dismiss quick-start scenarios');
  });

  it('renders nothing when dismissed', () => {
    const html = renderToStaticMarkup(
      <QuickStartBar visible={false} onDismiss={() => undefined} onRunScenario={() => undefined} />,
    );

    expect(html).toBe('');
  });
});
