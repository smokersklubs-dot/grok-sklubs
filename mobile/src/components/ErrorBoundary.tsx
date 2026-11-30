import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./ui";

/**
 * A display error stays on its screen (sweep reports: « une erreur d'affichage ne vide jamais tout l'écran »): each
 * screen of the app sits in one of these (App.tsx, `screenLayout`), and the whole app in one more. The broken screen
 * shows a short card with « Réessayer » (draws it again); the tabs and the other screens keep working. The error goes to
 * the console only. Our own code (React's documented error boundaries:
 * https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary).
 */
interface Props { children: ReactNode; area?: string }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(`[display:${this.props.area ?? "app"}]`, error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <DisplayError onRetry={() => this.setState({ error: null })} />;
  }
}

export function DisplayError({ onRetry }: { onRetry: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={[styles.wrap, { backgroundColor: c.bg }]}>
      <View style={[styles.card, { backgroundColor: c.dangerSoft }]} accessibilityRole="alert">
        <Text style={[styles.title, { color: c.danger }]}>{t("display.errorTitle")}</Text>
        <Text style={[styles.hint, { color: c.text2 }]}>{t("display.errorHint")}</Text>
        <Button label={t("display.retry")} onPress={onRetry} small variant="ghost" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: 20 },
  card: { borderRadius: 14, padding: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: "700" },
  hint: { fontSize: 14, lineHeight: 20 },
});
