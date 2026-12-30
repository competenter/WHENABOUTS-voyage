import { Component, type ReactNode } from 'react';
import { KEY } from '../persistence/storage';
import { Mark } from './Icon';

export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  /** The saved text as stored, so that nothing is lost if the app cannot show it. */
  download = () => {
    const url = URL.createObjectURL(new Blob([localStorage.getItem(KEY) ?? ''], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whenabouts-recovery.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <main className="crash">
        <h1 className="wordmark">
          <Mark />
          <span>Whenabouts</span>
        </h1>
        <p role="alert" className="error">Something went wrong: {this.state.message}</p>
        <p>Your case is still saved in this browser. Download a copy, then reload.</p>
        <p className="row">
          <button type="button" onClick={this.download}>
            Download saved data
          </button>
          <button type="button" className="primary" onClick={() => location.reload()}>
            Reload
          </button>
        </p>
      </main>
    );
  }
}
