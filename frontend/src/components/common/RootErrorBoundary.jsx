import React from 'react';

/**
 * Root-level React ErrorBoundary for Yatra AI Web.
 * Catches synchronous descendant render/lifecycle errors and offers safe recovery
 * without exposing stack traces/secrets or clearing auth tokens or guest drafts.
 */
export default class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      retryKey: 0,
      recoveryAttempts: 0,
    };
    this.handleRecover = this.handleRecover.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    // Log only non-sensitive error summary; avoid stack/token exposure in rendered UI.
    console.error(
      '[Yatra AI Web UI Error]',
      error?.name || 'RenderError',
      error?.message || 'Unexpected display error'
    );
  }

  handleRecover() {
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
      recoveryAttempts: prev.recoveryAttempts + 1,
    }));
    if (typeof this.props.onRecover === 'function') {
      try {
        this.props.onRecover();
      } catch {
        // ignore recovery callback errors
      }
    }
  }

  render() {
    if (!this.state.hasError) {
      return (
        <React.Fragment key={this.state.retryKey}>
          {this.props.children}
        </React.Fragment>
      );
    }

    const repeatedFailure = this.state.recoveryAttempts >= 2;
    return (
      <div
        role="alert"
        data-testid="web-root-error-fallback"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#F7F1EB',
          padding: '24px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            width: '100%',
            background: '#FFFCF9',
            border: '1.5px solid #A3826C',
            borderRadius: '16px',
            padding: '28px 24px',
            boxShadow: '0 10px 30px rgba(84, 21, 45, 0.08)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              display: 'inline-block',
              padding: '4px 12px',
              borderRadius: '999px',
              background: '#F0E3E7',
              color: '#54152D',
              fontSize: '0.75rem',
              fontWeight: 700,
              marginBottom: '12px',
            }}
          >
            Yatra AI
          </div>
          <h1
            style={{
              margin: '0 0 10px',
              fontSize: '1.25rem',
              fontWeight: 800,
              color: '#54152D',
            }}
          >
            Something went wrong displaying this screen
          </h1>
          <p
            style={{
              margin: '0 0 18px',
              fontSize: '0.92rem',
              lineHeight: 1.55,
              color: '#30272A',
            }}
          >
            An unexpected display error occurred. Your account session and saved travel drafts remain intact.
          </p>
          {repeatedFailure ? (
            <p
              style={{
                margin: '0 0 16px',
                fontSize: '0.84rem',
                color: '#796D69',
              }}
            >
              If this view continues failing after retry, please refresh the page or return to another section.
            </p>
          ) : null}
          <button
            type="button"
            data-testid="web-root-error-retry"
            onClick={this.handleRecover}
            style={{
              background: '#54152D',
              color: '#FFFCF9',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 22px',
              fontSize: '0.92rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }
}

