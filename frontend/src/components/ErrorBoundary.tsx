import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  onReset?: () => void;
  resetLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Keep recovery UI self-contained without exposing sensitive user text in console logs.
  }

  handleRecover = () => {
    this.props.onReset?.();
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          className="br-panel p-6 space-y-4"
          style={{ borderColor: "var(--color-missing-border)" }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              size={20}
              strokeWidth={1.75}
              className="shrink-0 mt-0.5"
              style={{ color: "var(--color-missing-ink)" }}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h2 className="text-base font-semibold" style={{ color: "var(--color-ink)" }}>
                {this.props.title ?? "Unable to display this section"}
              </h2>
              <p className="text-sm" style={{ color: "var(--color-ink-secondary)" }}>
                {this.state.message}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs whitespace-nowrap"
              onClick={this.handleRecover}
            >
              <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{this.props.resetLabel ?? "Reset View & Retry"}</span>
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}
