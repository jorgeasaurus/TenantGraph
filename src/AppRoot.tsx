import type { ReactNode } from 'react';
import { VercelAnalytics } from './analytics/VercelAnalytics';
import { ErrorBoundary } from './components/ErrorBoundary';

export function AppRoot({ children }: { children: ReactNode }): ReactNode {
  return (
    <>
      <ErrorBoundary>{children}</ErrorBoundary>
      <VercelAnalytics />
    </>
  );
}
