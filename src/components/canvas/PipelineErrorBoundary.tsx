import { Component, type ErrorInfo, type ReactNode } from "react";

type PipelineErrorBoundaryProps = {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error) => void;
};

type PipelineErrorBoundaryState = {
  hasError: boolean;
};

export class PipelineErrorBoundary extends Component<
  PipelineErrorBoundaryProps,
  PipelineErrorBoundaryState
> {
  state: PipelineErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PipelineErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    console.error("Recruiter pipeline panel rendering failed.", error.message);
    this.props.onError?.(error);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return this.props.fallback ?? (
      <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        This panel could not be displayed. Other pipeline data is still available.
      </div>
    );
  }
}