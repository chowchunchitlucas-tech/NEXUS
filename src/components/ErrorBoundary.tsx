import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('NEXUS ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0b0d10] text-[#eceef2] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#13161c] border border-[#252a34] rounded-xl p-8 space-y-4">
            <h1 className="text-xl font-semibold text-white">Workspace Interrupted</h1>
            <p className="text-sm text-[#9aa3b2] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-sm font-medium transition-colors"
            >
              Reload NEXUS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
