import React from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';

/**
 * Root-level React ErrorBoundary for Yatra AI Android.
 * Uses strictly React Native primitives (no browser-only APIs) and preserves
 * authentication tokens, guest sessions, and locally saved travel drafts.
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
    console.error(
      '[Yatra AI Android UI Error]',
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
        // ignore recovery hook errors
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
      <SafeAreaView style={styles.backdrop} testID="android-root-error-fallback">
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Yatra AI</Text>
          </View>
          <Text style={styles.title}>Something went wrong displaying this screen</Text>
          <Text style={styles.body}>
            An unexpected display error occurred. Your account session and saved travel drafts remain intact.
          </Text>
          {repeatedFailure ? (
            <Text style={styles.hint}>
              If this issue persists after retrying, please close and reopen the app cleanly.
            </Text>
          ) : null}
          <TouchableOpacity
            testID="android-root-error-retry"
            onPress={this.handleRecover}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Try Again"
            style={styles.button}
          >
            <Text style={styles.buttonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#F7F1EB',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFCF9',
    borderWidth: 1.5,
    borderColor: '#A3826C',
    borderRadius: 16,
    paddingHorizontal: 22,
    paddingVertical: 26,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: '#F0E3E7',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 12,
  },
  badgeText: {
    color: '#54152D',
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: '#54152D',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 10,
  },
  body: {
    color: '#30272A',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 16,
  },
  hint: {
    color: '#796D69',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 14,
  },
  button: {
    backgroundColor: '#54152D',
    borderRadius: 10,
    paddingHorizontal: 22,
    paddingVertical: 11,
  },
  buttonText: {
    color: '#FFFCF9',
    fontSize: 14.5,
    fontWeight: '700',
  },
});

