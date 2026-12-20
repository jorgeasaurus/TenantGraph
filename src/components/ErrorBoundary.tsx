import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AppFallbackScreen } from './AppFallbackScreen';

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  error: Error | null;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Tenant Graph render error:', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <AppFallbackScreen
          title="Something went wrong"
          message={
            this.state.error.message ||
            'An unexpected rendering error occurred. Reload the workspace or explore the sample tenant.'
          }
        />
      );
    }

    return this.props.children;
  }
}
