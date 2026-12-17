/**
 * Store rules in Settings (docs/STORES.md): « Supprimer mon compte » for every kind of account (Apple 5.1.1(v), Google
 * Play account deletion; server/src/accountdeletion.ts) and « Personnes bloquées » (Apple 1.2; server/src/moderation.ts).
 */
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errText, useT } from "../i18n";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { Button, Card, ErrorNote, Field, Loading, Row } from "./ui";

/**
 * An account with a password confirms with it; one made with Google or an e-mail link (no password) types its own
 * address again (GET /api/account/deletion says which; an older server always asks the password).
 */
export function DeleteAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const [proof, setProof] = useState("");
  const [needsPassword, setNeedsPassword] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setProof(""); setError(null);
    useStore.getState().call<{ needsPassword: boolean }>("GET", "/account/deletion")
      .then((r) => { if (active) setNeedsPassword(r.needsPassword !== false); }, () => { if (active) setNeedsPassword(true); });
    return () => { active = false; };
  }, [open]);
  const go = async () => {
    setBusy(true);
    setError(null);
    try { await useStore.getState().deleteAccount(needsPassword ? { password: proof } : { confirm: proof.trim() }); onClose(); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.scrim, justifyContent: "center", padding: 20 }}>
        <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 14 }}>
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 19, fontWeight: "700" }}>{t("account.delete")}</Text>
          <Text style={{ color: c.text2, fontSize: 15, lineHeight: 21 }}>{t("account.deleteHint")}</Text>
          {needsPassword
            ? <Field label={t("account.deletePassword")} value={proof} onChangeText={setProof} secureTextEntry autoComplete="current-password" />
            : <Field label={t("account.deleteEmail")} value={proof} onChangeText={setProof} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" />}
          <ErrorNote>{error}</ErrorNote>
          <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end" }}>
            <Button variant="ghost" label={t("common.cancel")} onPress={onClose} disabled={busy} />
            <Button variant="danger" label={t("account.deleteConfirm")} busy={busy} disabled={!proof.trim()} onPress={go} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface Blocked { userId: string; name: string; createdAt: number }

/** The people this account blocked in shared chats, each with « Débloquer ». */
export function BlockedPeopleSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<Blocked[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setList(null); setError(null);
    useStore.getState().call<{ blocks: Blocked[] }>("GET", "/blocks")
      .then((r) => { if (active) setList(r.blocks); }, (e) => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, [open]);
  const unblock = async (id: string) => {
    setBusy(id); setError(null);
    try {
      const r = await useStore.getState().call<{ blocks: Blocked[] }>("DELETE", `/blocks/${encodeURIComponent(id)}`);
      setList(r.blocks);
      useStore.getState().setBlocked(r.blocks.map((b) => b.userId));
    } catch (e) { setError(errText(e)); } finally { setBusy(null); }
  };
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: "700", flex: 1 }}>{t("block.list")}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12} style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: c.info, fontSize: 16, fontWeight: "600" }}>{t("common.close")}</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24, gap: 10 }}>
          <Text style={{ color: c.text2, fontSize: 14, lineHeight: 20 }}>{t("block.listHint")}</Text>
          {!list ? (error ? null : <Loading />) : list.length === 0 ? <Text style={{ color: c.text3 }}>{t("block.none")}</Text> : (
            <Card style={{ padding: 0 }}>
              {list.map((b) => <Row key={b.userId} icon="user" title={b.name || t("block.someone")}
                right={<Button small variant="ghost" label={t("block.unblock")} accessibilityLabel={t("block.unblockFor", { name: b.name || t("block.someone") })} busy={busy === b.userId} disabled={!!busy} onPress={() => void unblock(b.userId)} />} />)}
            </Card>
          )}
          <ErrorNote>{error}</ErrorNote>
        </ScrollView>
      </View>
    </Modal>
  );
}
