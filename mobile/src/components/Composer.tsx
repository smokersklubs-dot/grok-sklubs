/**
 * The message box: text, photos (library or camera) and files, uploaded as soon as they are picked
 * (POST /bots/:id/uploads, then sent by path with the message), and Stop while the bot works.
 * https://docs.expo.dev/versions/v58.0.0/sdk/imagepicker/ · https://docs.expo.dev/versions/v58.0.0/sdk/document-picker/
 */
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Attachment, Bot, Live } from "../api/types";
import { errText, useT } from "../i18n";
import { File, FileMode } from "expo-file-system";
import { useStore } from "../state/store";
import { radius, useTheme } from "../theme";
import { Icon } from "./Icon";
import { tap } from "./ui";
import { ChatSources } from "./ChatSources";
import { QueuedNotes } from "./QueuedNotes";
import { mentionAt, replaceMention } from "../../../server/src/clientshared/chatmentions";
import { MAX_MESSAGE_CHARS, messageLength } from "../../../server/src/clientshared/messagelimit"; // the one message limit, same as the server's
import { sendKeysFor } from "../../shared/sendKey";
import { isOfflineError } from "../lib/offlineDrafts";
import { offline } from "../lib/offlineStorage";
import { draftWithQuote, useQuote } from "./ChatPlus";
import { useNativeDictation } from "../voice/useNativeDictation";
import { appendDictationText } from "../voice/dictation";

export const MAX_UPLOAD_BYTES = 1_000_000_000;
export const MAX_ATTACHMENTS = 10;

interface Upload { id: string; name: string; mime: string; uri: string; percent?: number; status: "uploading" | "ready" | "error"; attachment: Attachment | null }
interface Picked { uri: string; name: string; mime: string; size: number | null }

export function Composer({ bot, live }: { bot: Bot; live: Live | undefined }) {
  const { c } = useTheme();
  const t = useT();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(-1);
  const dictation = useNativeDictation(bot, (piece,lang)=>setText(cur=>appendDictationText(cur,piece,lang)), message=>Alert.alert("",message));
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const running = !!live?.running;
  const canTalk = !bot.access || bot.access.canTalk;
  const canAttach = bot.kind === "agent" && !bot.access;
  const mention = canAttach ? mentionAt(text, caret) : null;
  // L184 « citation »: a quoted message (ChatPlus.tsx quoteMessage) lands at the top of the draft, the cursor in the box.
  const quoted = useQuote((s) => s.pending[bot.id]);
  useEffect(() => {
    if (quoted === undefined) return;
    const q = useQuote.getState().take(bot.id);
    if (q) { setText((cur) => draftWithQuote(q, cur)); input.current?.focus(); }
  }, [quoted, bot.id]);
  // Platform item 10 (lib/offlineDrafts.ts): the draft is kept on the phone; messages written offline go out on their own.
  const [waiting, setWaiting] = useState(0);
  const loaded = useRef(false);
  useEffect(() => {
    loaded.current = false;
    void offline.draft(bot.id).then((d) => { if (d) setText((cur) => cur || d); loaded.current = true; });
    void offline.pending(bot.id).then((p) => setWaiting(p.length));
  }, [bot.id]);
  useEffect(() => { if (!loaded.current) return; const h = setTimeout(() => void offline.setDraft(bot.id, text), 400); return () => clearTimeout(h); }, [text, bot.id]);
  useEffect(() => {
    if (!waiting) return;
    const flush = () => void offline.flush(bot.id, (m) => useStore.getState().send(bot.id, m.text, [], m.key)).then((r) => {
      setWaiting(r.left);
      for (const f of r.failed) Alert.alert(t("offline.refused"), `${f.error}\n\n${f.text.slice(0, 300)}`);
      if (r.failed.length || !r.left) void offline.draft(bot.id).then((d) => { if (d) setText((cur) => cur || d); });
    });
    flush();
    const id = setInterval(flush, 15_000);
    return () => clearInterval(id);
  }, [waiting, bot.id]);

  const upload = async (files: Picked[]) => {
    const room = MAX_ATTACHMENTS - uploads.length;
    if (files.length > room) Alert.alert("", t("composer.tooMany"));
    for (const f of files.slice(0, Math.max(0, room))) {
      if (f.size !== null && f.size > MAX_UPLOAD_BYTES) { Alert.alert("", t("composer.tooBig", { name: f.name })); continue; }
      const id = `${Date.now()}-${Math.random()}`;
      setUploads((u) => [...u, { id, name: f.name, mime: f.mime, uri: f.uri, status: "uploading", attachment: null }]);
      try {
        const file = new File(f.uri);
        if (file.size > MAX_UPLOAD_BYTES) throw new Error(t("composer.tooBig", { name: f.name }));
        const client = useStore.getState().client!;
        const path = `/bots/${encodeURIComponent(bot.id)}/uploads`;
        const r = file.size > 25_000_000
          ? await client.uploadLargeFile<{ attachment: Attachment }>(path, f.name, { size: file.size, open: () => file.open(FileMode.ReadOnly) }, percent => setUploads(list => list.map(item => item.id === id ? { ...item, percent } : item)))
          : await client.upload<{ attachment: Attachment }>(path, { name: f.name, type: f.mime, bytes: await file.bytes() });
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, status: "ready", attachment: r.attachment } : x)));
      } catch (e) {
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, status: "error" } : x)));
        Alert.alert(t("composer.uploadFailed"), errText(e));
      }
    }
  };

  const pickPhotos = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: MAX_ATTACHMENTS, quality: 0.85 });
    if (!r.canceled) await upload(r.assets.map((a) => ({ uri: a.uri, name: a.fileName || `photo-${Date.now()}.jpg`, mime: a.mimeType || "image/jpeg", size: a.fileSize ?? null })));
  };
  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const r = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (!r.canceled) await upload(r.assets.map((a) => ({ uri: a.uri, name: a.fileName || `photo-${Date.now()}.jpg`, mime: a.mimeType || "image/jpeg", size: a.fileSize ?? null })));
  };
  const pickFiles = async () => {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (!r.canceled) await upload(r.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType || "application/octet-stream", size: a.size ?? null })));
  };
  const [sheet, setSheet] = useState(false);
  const attach = () => { tap(); setSheet(true); };
  const choose = (fn: () => Promise<void>) => { setSheet(false); setTimeout(() => void fn().catch((e) => Alert.alert("", errText(e))), 250); };

  const busyUploads = uploads.some((u) => u.status === "uploading");
  const ready = uploads.filter((u) => u.status === "ready" && u.attachment).map((u) => u.attachment!);
  // The message limit (clientshared/messagelimit.ts): counted trimmed, like the server; attachments never count.
  const length = messageLength(text);
  const fmtCount = (n: number) => n.toLocaleString();
  const tooLongText = t("composer.tooLong", { n: fmtCount(length.chars), max: fmtCount(MAX_MESSAGE_CHARS) });
  const canSend = dictation.state === "idle" && !sending && !busyUploads && !length.over && (text.trim().length > 0 || ready.length > 0);

  const send = async () => {
    if (!canSend) { if (length.over) Alert.alert("", tooLongText); else if (busyUploads) Alert.alert("", t("composer.waitUploads")); return; }
    tap();
    const body = text.trim();
    setSending(true);
    try {
      // One key per message, the same again if this send is retried after a lost reply: never two messages.
      const keys = sendKeysFor(bot.id);
      await useStore.getState().send(bot.id, body, ready, keys.keyFor(JSON.stringify([body, ready.map((a) => a.path)])));
      keys.done();
      setText(""); void offline.setDraft(bot.id, "");
      setUploads([]);
    } catch (e) {
      // No network (and only words): kept with its send key, sent by itself when the network is back (never twice).
      if (isOfflineError(e) && !ready.length && body) {
        const keys = sendKeysFor(bot.id);
        await offline.queue({ botId: bot.id, text: body, key: keys.keyFor(JSON.stringify([body, []])) });
        keys.done();
        setText(""); void offline.setDraft(bot.id, "");
        setWaiting((n) => n + 1);
      } else Alert.alert("", errText(e));
    } finally {
      setSending(false);
    }
  };

  const stop = async () => {
    tap();
    setStopping(true);
    try { await useStore.getState().stop(bot.id, live?.tasks?.length ? live.thread ?? 0 : undefined); } catch (e) { Alert.alert("", errText(e)); } finally { setStopping(false); }
  };

  if (!canTalk) return <Text style={[styles.readOnly, { color: c.text3, borderColor: c.border }]}>{t("chat.readOnly")}</Text>;
  const showStop = running && !text.trim() && !ready.length;

  return (
    <View style={[styles.wrap, { backgroundColor: c.bg }]}>
      <Modal visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)}>
        <Pressable style={{ flex: 1, backgroundColor: c.scrim, justifyContent: "flex-end" }} onPress={() => setSheet(false)} accessibilityLabel={t("common.cancel")}>
          <ScrollView style={[styles.sheet, { backgroundColor: c.surface, maxHeight: height - insets.top }]}
            contentContainerStyle={{ paddingBottom: insets.bottom + 12 }} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={{ color: c.text2, fontWeight: "700", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 6, marginLeft: 8 }}>{t("composer.attach")}</Text>
            {([["image", t("composer.photo"), pickPhotos], ["camera", t("composer.camera"), takePhoto], ["file", t("composer.file"), pickFiles]] as const).map(([icon, label, fn]) => (
              <Pressable key={icon} accessibilityRole="button" onPress={() => choose(fn)} style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: c.surface2 }]}>
                <Icon name={icon} size={22} color={c.text} />
                <Text style={{ color: c.text, fontSize: 16 }}>{label}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => setSheet(false)} style={({ pressed }) => [styles.sheetRow, { justifyContent: "center" }, pressed && { backgroundColor: c.surface2 }]}>
              <Text style={{ color: c.text2, fontSize: 16, fontWeight: "600" }}>{t("common.cancel")}</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Modal>
      {uploads.length ? (
        <ScrollView horizontal contentContainerStyle={styles.uploads} keyboardShouldPersistTaps="handled">
          {uploads.map((u) => (
            <View key={u.id} style={[styles.upload, { backgroundColor: c.surface, borderColor: u.status === "error" ? c.danger : c.border }]}>
              {u.mime.startsWith("image/") ? <Image source={{ uri: u.uri }} style={styles.uploadThumb} /> : <Icon name="file" size={18} color={c.text2} />}
              <Text numberOfLines={1} style={{ color: c.text, maxWidth: 110, fontSize: 13 }}>{u.name}</Text>
              {u.status === "uploading" && u.percent !== undefined ? <Text style={{ color: c.text2 }}>{u.percent}%</Text> : u.status === "uploading" ? <ActivityIndicator size="small" color={c.text2} /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel={t("composer.removeFile", { name: u.name })} hitSlop={10} onPress={() => setUploads((x) => x.filter((y) => y.id !== u.id))}>
                <Icon name="close" size={16} color={c.text3} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {live?.queued ? <Text style={{ color: c.text3, fontSize: 12, marginLeft: 16, marginBottom: 4 }}>{t.n("composer.queued", live.queued)}</Text> : null}
      {live?.queued ? <QueuedNotes botId={bot.id} queued={live.queued} /> : null}
      {waiting ? <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 4 }} accessibilityRole="text"><Icon name="clock" size={14} color={c.warn} /><Text style={{ color: c.text2, fontSize: 13, flex: 1 }}>{t("offline.waiting", { n: waiting })}</Text></View> : null}
      {mention && <ChatSources botId={bot.id} query={mention.query} insert={value => {
        const next = replaceMention(text, mention, value);
        setText(next.text); setCaret(next.caret);
        requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelection(next.caret, next.caret); });
      }} />}
      {length.showCounter ? <Text accessibilityRole="text" style={{ color: length.over ? c.danger : c.text3, fontSize: 12, textAlign: "right", paddingHorizontal: 14, paddingBottom: 4, fontWeight: length.over ? "600" : "400" }}>{length.over ? tooLongText : t("composer.charCount", { n: fmtCount(length.chars), max: fmtCount(MAX_MESSAGE_CHARS) })}</Text> : null}
      <View style={[styles.box, { backgroundColor: c.surface, borderColor: length.over ? c.danger : c.border }]}>
        {canAttach ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("composer.attach")} onPress={attach} style={styles.iconBtn} hitSlop={6}>
            <Icon name="plus" size={22} color={c.text2} />
          </Pressable>
        ) : <View style={{ width: 8 }} />}
        <TextInput
          ref={input}
          value={text}
          onSelectionChange={e => { const { start, end } = e.nativeEvent.selection; setCaret(start === end ? start : -1); }}
          onChangeText={setText}
          placeholder={t("composer.placeholder", { name: bot.name })}
          placeholderTextColor={c.text3}
          multiline
          accessibilityLabel={t("composer.placeholder", { name: bot.name })}
          style={[styles.input, { color: c.text, maxHeight: Math.max(44, Math.min(140, height * 0.21)) }]}
        />
        {dictation.available && canTalk ? <>
          <Pressable accessibilityRole="button"
            accessibilityLabel={t(dictation.state === "idle" ? "composer.dictation" : "composer.dictationStop")}
            accessibilityState={{ disabled: dictation.busy || dictation.state === "transcribing" || dictation.state === "starting" }}
            disabled={dictation.busy || sending || dictation.state === "transcribing" || dictation.state === "starting"}
            onPress={dictation.state === "recording" ? dictation.stop : dictation.start} style={styles.iconBtn}>
            {dictation.state === "starting" || dictation.state === "transcribing" ? <ActivityIndicator size="small" color={c.text2}/> :
              <Icon name={dictation.state === "recording" ? "stop" : "mic"} size={20} color={dictation.state === "recording" ? c.danger : c.text2}/>}
          </Pressable>
          {dictation.state !== "idle" ? <Pressable accessibilityRole="button" accessibilityLabel={t("common.cancel")}
            onPress={dictation.cancel} style={styles.iconBtn}><Icon name="close" size={18} color={c.text2}/></Pressable> : null}
        </> : null}
        {showStop ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("composer.stop")} onPress={stop} disabled={stopping} style={[styles.send, { backgroundColor: c.danger }]}>
            {stopping ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="stop" size={18} color="#fff" />}
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={t("composer.send")} accessibilityState={{ disabled: !canSend }} onPress={send} style={[styles.send, { backgroundColor: canSend ? c.ink : c.surface3 }]}>
            {sending ? <ActivityIndicator size="small" color={c.inkFg} /> : <Icon name="send" size={20} color={canSend ? c.inkFg : c.text3} strokeWidth={2.4} />}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 8 },
  box: { flexDirection: "row", alignItems: "flex-end", borderWidth: 1, borderRadius: 24, paddingHorizontal: 4, paddingVertical: 4, minHeight: 48 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, fontSize: 16, minHeight: 44, paddingTop: 10, paddingBottom: 10, paddingHorizontal: 6 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  uploads: { gap: 8, paddingHorizontal: 4, paddingBottom: 8 },
  upload: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 8, paddingVertical: 6 },
  uploadThumb: { width: 28, height: 28, borderRadius: 6 },
  sheet: { width: "100%", maxWidth: 560, alignSelf: "center", flexGrow: 0, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 12, gap: 2 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 12, borderRadius: radius.md },
  readOnly: { textAlign: "center", padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
});
