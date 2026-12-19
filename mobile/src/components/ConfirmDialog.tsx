import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useT } from "../i18n";
import { radius, useTheme } from "../theme";
import { Button } from "./ui";

interface ConfirmDialogProps {
  title: string;
  body: string;
  confirmLabel?: string;
  confirmStyle?: "danger" | "primary";
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
  visible: boolean;
  onClose: () => void;
}

/** A sheet confirm dialog (never a native Alert). Escape cancels; the destructive action needs the confirm press. */
export function ConfirmDialog({ title, body, confirmLabel, confirmStyle = "danger", onConfirm, onCancel, visible, onClose }: ConfirmDialogProps) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  if (!visible) return null;
  const confirm = async () => {
    setBusy(true);
    try { await onConfirm(); onClose(); } catch { /* shown by caller */ } finally { setBusy(false); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[styles.scrim, { backgroundColor: c.scrim }]} onPress={onClose} accessibilityLabel={t("common.cancel")}>
        <Pressable style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}>
            <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">{title}</Text>
            <Text style={[styles.body, { color: c.text2 }]}>{body}</Text>
            <View style={styles.actions}>
              <Button label={confirmLabel ?? t("common.continue")} variant={confirmStyle === "danger" ? "danger" : "primary"} busy={busy} onPress={() => void confirm()} />
              <Button label={t("common.cancel")} variant="ghost" onPress={() => { onCancel?.(); onClose(); }} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  card: { width: "100%", maxWidth: 420, borderRadius: radius.lg, borderWidth: 1, padding: 20 },
  title: { fontSize: 17, fontWeight: "600", marginBottom: 8 },
  body: { fontSize: 14, lineHeight: 20, marginBottom: 16 },
  actions: { gap: 8 },
});
