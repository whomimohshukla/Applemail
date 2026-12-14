import { Component, type ErrorInfo, type ReactNode } from "react";
import { LogoMark, Wordmark } from "./Logo.js";

type Props = { children: ReactNode; resetKey?: string };
type State = { error: Error | null };

/**
 * Catches render-time errors in a workspace page so a single bad component
 * never leaves the whole app as a blank screen. Resets automatically when the
 * route changes (via `resetKey`), and offers a hard reload as a last resort.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the details in the console for debugging, out of the UI.
    console.error("Page render failed:", error, info.componentStack);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="app-aurora grid min-h-screen place-items-center px-4 py-12 text-neutral-800">
        <div className="card-dark border-dark w-full max-w-md p-7 text-center">
          <div className="flex items-center justify-center gap-2.5">
            <LogoMark size={34} />
            <Wordmark className="text-[21px] text-neutral-900" />
          </div>
          <h1 className="mt-6 text-xl font-semibold tracking-[-0.02em] text-neutral-900">
            Something went wrong on this page
          </h1>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            Your data is safe. Reload the page to try again, or head back to your workspace.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => window.location.reload()} className="btn-primary btn-sm">
              Reload the page
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = "/workspace";
              }}
              className="btn-ghost btn-sm"
            >
              Back to workspace
            </button>
          </div>
        </div>
      </main>
    );
  }
}
