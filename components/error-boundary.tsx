import { Component, type ErrorInfo, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { C } from "@/lib/circles-theme";
import { SPACE, TYPE } from "@/lib/ui-scales";

type Props = {
  // Supplied as JSX children (createElement's third argument), never as a prop.
  children?: ReactNode;
  /** Called after a crash is captured, for logging or reporting. Never receives PII. */
  onError?: (error: Error, info: ErrorInfo) => void;
  /** Rendered instead of the default fallback. Receives the captured error. */
  fallback?: (state: { error: Error | null; reset: () => void }) => ReactNode;
  /** Distinguishes separate boundaries in logs. */
  name?: string;
};

type State = { error: Error | null };

/**
 * Catches a render or lifecycle crash so one broken screen cannot take down the whole app.
 *
 * React only surfaces these to class components; there is no hook equivalent. Boundaries are
 * deliberately placed at the route tree and around the app shell so a failure inside a screen
 * degrades to a recoverable message while navigation, session and cache state stay intact.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // No user identifiers or payload contents: this is a crash breadcrumb, not telemetry.
    console.error(
      `[ui] ${this.props.name ?? "screen"} crashed:`,
      error?.message ?? "unknown error",
    );
    if (Platform.OS === "web" && typeof window !== "undefined") {
      // Keep the component stack in the browser console where a developer will look for it.
      console.error(info.componentStack);
    }
    this.props.onError?.(error, info);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) {
      return this.props.fallback({ error, reset: this.reset });
    }
    return <DefaultFallback error={error} reset={this.reset} />;
  }
}

export function DefaultFallback({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <View style={styles.root} accessibilityRole="alert">
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>
        This screen didn’t load properly. Your posts, messages and circles are
        safe. Try again, and if it keeps happening, close the app and reopen it.
      </Text>
      <Pressable
        onPress={reset}
        accessibilityRole="button"
        accessibilityLabel="Try loading this screen again"
        style={({ pressed }) => [
          styles.button,
          pressed && styles.buttonPressed,
        ]}
      >
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
      {__DEV__ ? <Text style={styles.detail}>{error.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE[12],
    paddingHorizontal: 32,
    backgroundColor: C.bg,
  },
  title: {
    fontSize: TYPE.title.fontSize,
    fontWeight: "700",
    color: C.ink,
    textAlign: "center",
  },
  body: {
    fontSize: TYPE.body.fontSize,
    lineHeight: TYPE.body.lineHeight,
    color: C.secondary,
    textAlign: "center",
  },
  button: {
    marginTop: 8,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 999,
    backgroundColor: C.coral,
  },
  buttonPressed: { opacity: 0.85 },
  buttonText: { fontSize: 15, fontWeight: "600", color: C.onInk },
  detail: {
    marginTop: 16,
    fontSize: 12,
    color: C.muted,
    textAlign: "center",
  },
});
