/** Native history and source editing. Only the system browser runs an artifact. */
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createSendKeys } from "../../shared/sendKey";
import type { ApiClient } from "../api/client";
import { errText, useT } from "../i18n";
import {
  artifactHistory, artifactsForBot, dataDraft, editSource, previewUrl, readProject, replacement, validToken,
  type Artifact, type DataRecord, type DataScope, type History, type Page, type Project,
} from "../lib/artifacts";
import { clockTime, dayLabel } from "../lib/format";
import { useStore } from "../state/store";
import { radius, useTheme } from "../theme";
import { Button, Card, Empty, ErrorNote, Field, Loading, Row, text } from "./ui";
import { ConfirmDialog } from "./ConfirmDialog";

type Target = { item: Artifact; botId: string; thread?: number };

export function ArtifactLauncher(props: Target) {
  const t = useT();
  const client = useStore(s => s.client);
  const owner = useStore(s => s.user?.id);
  const [opened, setOpened] = useState<{ client: ApiClient; owner: string } | null>(null);
  return (
    <Card style={{ padding: 0, alignSelf: "stretch" }}>
      <Row icon="file" title={props.item.title} subtitle={t("artifact.open")} onPress={() => { if (client && owner) setOpened({ client, owner }); }} />
      {opened && opened.client === client && opened.owner === owner && <ArtifactSheet {...props} {...opened} close={() => setOpened(null)} />}
    </Card>
  );
}

export function ArtifactLibrary({ botId }: { botId: string }) {
  const t = useT();
  const client = useStore(s => s.client);
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<Artifact[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setItems(null);
    setError("");
    if (expanded && client) {
      void client.get<{ pages: Page[] }>("/pages").then(({ pages }) => {
        if (active) setItems(artifactsForBot(pages, botId));
      }).catch(e => { if (active) setError(errText(e)); });
    }
    return () => { active = false; };
  }, [botId, client, expanded]);
  return (
    <>
      <Card style={{ padding: 0 }}>
        <Row icon="folder" title={t("artifact.library")} onPress={() => setExpanded(!expanded)} />
      </Card>
      {expanded && (error ? <ErrorNote>{error}</ErrorNote> : !items ? <Loading /> : !items.length
        ? <Empty icon="folder" text={t("library.emptyFolder")} />
        : items.map(item => <ArtifactLauncher key={item.token} item={item} botId={botId} />))}
    </>
  );
}

type Draft = { source: Project; project: Project; path: string; checked: boolean };

function ArtifactSheet({ botId, item, thread, client, owner, close }: Target & { client: ApiClient; owner: string; close: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const [keys] = useState(() => createSendKeys());
  const [history, setHistory] = useState<ReturnType<typeof artifactHistory> | null>(null);
  const [selected, setSelected] = useState(0);
  const [request, setRequest] = useState("");
  const [record, setRecord] = useState<ReturnType<typeof dataDraft> | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ title: string; message: string; danger: boolean; proceed: () => void } | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  const active = () => mounted.current && useStore.getState().client === client && useStore.getState().user?.id === owner;
  const token = history?.token ?? item.token;
  const title = history?.title ?? item.title;
  const version = history?.versions[selected];
  const latest = history?.versions[0];
  const projectPath = "/pages/" + token + "/react-project";

  async function run(action: () => Promise<void>) {
    if (lock.current || !active()) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) {
      if (!active()) return;
      const status = (e as { status?: number })?.status;
      if (status === 401 || status === 403 || status === 404) { setRecord(null); setDraft(null); setHistory(null); }
      setError(status === 409 ? t(record ? "artifact.conflict" : "artifact.reload") : errText(e));
    }
    finally { lock.current = false; if (active()) setBusy(false); }
  }

  async function read() {
    if (!validToken(token)) throw new Error("Invalid artifact");
    const result = await client.get<History>("/pages/" + token + "/versions");
    return artifactHistory(result, botId, token);
  }

  async function reload() {
    const data = await read();
    if (active()) { setHistory(data); setSelected(0); }
  }

  useEffect(() => {
    mounted.current = true;
    void run(reload);
    return () => { mounted.current = false; };
  }, []); // Mounted for a single artifact and account. Refresh explicitly to preserve the selected revision.

  function confirm(message: string, proceed: () => void) {
    setPending({ title, message, danger: false, proceed });
  }
  function dismiss() {
    if (lock.current) return;
    const back = () => { if (record || draft) { setRecord(null); setDraft(null); setError(""); } else close(); };
    if (record ? record.text !== record.source : draft ? draft.project !== draft.source : request.trim()) confirm(t("artifact.discard"), back);
    else back();
  }

  async function preview() {
    if (!version) return;
    const fresh = await read(); // Signed links expire, and the page may have been rotated.
    const snapshot = fresh.versions.find(v => v.id === version.id);
    if (!snapshot) { setError(t("artifact.reload")); return; }
    if (active()) await WebBrowser.openBrowserAsync(previewUrl(client.origin, fresh.token, snapshot));
  }

  async function restore() {
    if (!version || version.current || !latest) return;
    const fresh = await read();
    if (!active()) return;
    if (fresh.versions[0].id !== latest.id || fresh.token !== token) { setError(t("artifact.reload")); return; }
    await client.post("/pages/" + token + "/versions/" + version.id + "/restore", { expectedVersionId: latest.id });
    setHistory(null);
    await reload();
  }

  async function revise() {
    if (!version?.current || !request.trim()) return;
    const text = request.trim();
    const target = { artifact: token, artifactVersion: version.id, thread };
    await useStore.getState().send(botId, text, [], keys.keyFor(JSON.stringify([botId, target, text])), target);
    keys.done();
    if (active()) { close(); setPending({ title, message: t("artifact.sent"), danger: false, proceed: () => setPending(null) }); }
  }

  async function data(scope: DataScope, change?: { revision: number; value: unknown }) {
    if (!version?.current || !active()) return;
    const path = "/pages/" + token + "/data/" + scope + "?version=" + version.id;
    const row = change ? await client.put<DataRecord>(path, change) : await client.get<DataRecord>(path);
    if (active()) setRecord(dataDraft(scope, row, change ? change.revision + 1 : undefined));
  }

  function saveData() {
    if (!record) return;
    const change = replacement(record.text);
    if (!change) { setError(t("artifact.invalid")); return; }
    confirm(t(record.scope === "shared" ? "artifact.confirmShared" : "artifact.confirmPersonal"),
      () => void run(() => data(record.scope, { revision: record.revision, value: change.value })));
  }

  async function edit() {
    if (!version?.current) return;
    const result = await client.get<{ project: Project; versionId: number }>(projectPath + "?version=" + version.id);
    const project = readProject(result, version.id);
    if (active()) setDraft({ source: project, project, path: project.entry, checked: false });
  }

  async function compile(save: boolean) {
    if (!draft || !version?.current) return;
    const body = { project: draft.project, expectedVersionId: version.id };
    if (save) {
      await client.put(projectPath, body);
      if (!active()) return;
      setDraft(null);
      setHistory(null);
      await reload();
    } else {
      const result = await client.post<{ compiled: boolean; saved: boolean; versionId: number }>(projectPath + "/check", body);
      if (!result.compiled || result.saved !== false || result.versionId !== version.id) throw new Error("Invalid check");
      if (active()) setDraft({ ...draft, checked: true });
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.scrim, justifyContent: "flex-end" }}>
        <View style={{ maxHeight: "90%", padding: 16, paddingBottom: 12 + insets.bottom, gap: 12, backgroundColor: c.surface,
          borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text accessibilityRole="header" numberOfLines={2} style={[text.h2, { color: c.text, flex: 1 }]}>{title}</Text>
            <Button small disabled={busy} variant="plain" label={t(draft || record ? "common.back" : "common.close")} onPress={dismiss} />
          </View>
          <ErrorNote>{error}</ErrorNote>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
            {record ? (
              <>
                <Text style={{ color: c.text2 }}>{t(record.scope === "personal" ? "artifact.personal" : "artifact.shared")} · r{record.revision}</Text>
                <Field label={t("artifact.json")} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false}
                  autoComplete="off" importantForAutofill="no" editable={!busy} maxLength={65537} style={{ height: 220, textAlignVertical: "top" }}
                  value={record.text} onChangeText={value => { setError(""); setRecord({ ...record, text: value }); }} />
                <Button label={t("artifact.replace")} disabled={busy || !record.text.trim() || record.source === record.text} onPress={saveData} />
                <Button label={t("notify.prefs.reload")} icon="refresh" variant="ghost" disabled={busy} onPress={() => {
                  const refresh = () => void run(() => data(record.scope));
                  if (record.text !== record.source) confirm(t("artifact.discard"), refresh);
                  else refresh();
                }} />
              </>
            ) : draft ? (
              <>
                <ScrollView horizontal contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                  {draft.project.files.map(file => <Button small key={file.path} label={file.path} disabled={busy}
                    variant={draft.path === file.path ? "primary" : "ghost"} onPress={() => setDraft({ ...draft, path: file.path })} />)}
                </ScrollView>
                <Field label={draft.path} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false} editable={!busy}
                  maxLength={100000} style={{ height: 240, textAlignVertical: "top" }}
                  value={draft.project.files.find(f => f.path === draft.path)?.content}
                  onChangeText={content => setDraft({ ...draft, checked: false, project: editSource(draft.project, draft.path, content) })} />
                <Button label={t(draft.checked ? "artifact.checked" : "artifact.check")} disabled={busy || draft.checked}
                  variant="ghost" onPress={() => void run(() => compile(false))} />
                <Button label={t("artifact.save")} disabled={busy || draft.source === draft.project}
                  onPress={() => confirm(t("artifact.confirm"), () => void run(() => compile(true)))} />
              </>
            ) : (
              <>
                {history && version && (
                  <>
                    <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                      {history.versions.map((v, i) => <Button key={v.id} label={t("settings.version", { v: v.n })}
                        small disabled={busy} variant={i === selected ? "primary" : "ghost"} onPress={() => { setError(""); setSelected(i); }} />)}
                    </ScrollView>
                    <Text style={{ color: c.text2 }}>{dayLabel(version.createdAt, t.locale)} · {clockTime(version.createdAt)}</Text>
                    <Button icon="eye" label={t("artifact.preview")} disabled={busy} onPress={() => void run(preview)} />
                    <Text style={{ color: c.text3 }}>{t("artifact.hint")}</Text>
                    {version.current ? (
                      <>
                        <Button variant="ghost" label={t("artifact.personal")} disabled={busy} onPress={() => void run(() => data("personal"))} />
                        <Button variant="ghost" label={t("artifact.shared")} disabled={busy} onPress={() => void run(() => data("shared"))} />
                        {history.react && <Button icon="file" variant="ghost" label={t("artifact.code")} disabled={busy} onPress={() => void run(edit)} />}
                        <Field multiline label={t("artifact.request")} value={request} onChangeText={setRequest} editable={!busy} maxLength={4000} />
                        <Button icon="send" label={t("composer.send")} disabled={busy || !request.trim()} onPress={() => void run(revise)} />
                      </>
                    ) : (
                      <Button variant="ghost" label={t("artifact.restore")} disabled={busy}
                        onPress={() => confirm(t("artifact.confirm"), () => void run(restore))} />
                    )}
                  </>
                )}
                <Button small variant="ghost" icon="refresh" label={t("notify.prefs.reload")} disabled={busy} onPress={() => void run(reload)} />
                {history && <Button small variant="plain" icon="external" label={t("card.openWeb")} disabled={busy}
                  onPress={() => void run(async () => { await WebBrowser.openBrowserAsync(client.origin + "/?artifact=" + token); })} />}
              </>
            )}
            {busy && <Loading />}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      {pending && <ConfirmDialog title={pending.title} body={pending.message} confirmStyle={pending.danger ? "danger" : "primary"} visible onConfirm={pending.proceed} onClose={() => setPending(null)} />}
    </Modal>
  );
}
