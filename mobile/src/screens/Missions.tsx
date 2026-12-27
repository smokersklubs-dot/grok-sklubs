import { useNavigation } from "@react-navigation/native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CreationDetail, CreationVersion, MissionDetail, MissionStatus, MissionSummary } from "../../../server/src/missiontypes";
import { Icon } from "../components/Icon";
import { Loading, text, tap } from "../components/ui";
import { useT } from "../i18n";
import { nativeWorkReader, obsoleteWorkRead, workScope, type WorkScope } from "../lib/nativeWork";
import { readingInsets } from "../readingInsets";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { workWords, missionStateLabel } from "../lib/nativeWorkWords";

type Place = { kind: "list" } | { kind: "mission"; id: string } | { kind: "creation"; id: string; missionId: string } | { kind: "version"; id: string; creationId: string; missionId: string };
type Result = { kind: "list"; items: MissionSummary[] } | { kind: "mission"; item: MissionDetail } | { kind: "creation"; item: CreationDetail } | { kind: "version"; item: CreationVersion };
const HOME: Place = { kind: "list" };

export function MissionsScreen() {
  const { c } = useTheme();
  const t = useT();
  const words = workWords(t.locale);
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const layout = readingInsets(useWindowDimensions().width, insets, 860);
  const client = useStore(s => s.client);
  const origin = useStore(s => s.origin);
  const owner = useStore(s => s.user?.id);
  const boot = useStore(s => s.boot);
  const scope = useMemo(() => workScope({ client, origin, user: owner ? { id: owner } : null, boot }), [client, origin, owner, boot]);
  const [selection, setSelection] = useState<{ scope: WorkScope | null; place: Place }>({ scope, place: HOME });
  const place = selection.scope === scope ? selection.place : HOME;
  const [revision, setRevision] = useState(0);
  const [answer, setAnswer] = useState<{ scope: WorkScope; place: Place; revision: number; result?: Result; error?: true } | null>(null);
  const result = answer && answer.scope === scope && answer.place === place ? answer.result : undefined;
  const failed = answer && answer.scope === scope && answer.place === place && answer.revision === revision && answer.error;
  const pending = scope !== null && (!answer || answer.scope !== scope || answer.place !== place || answer.revision !== revision);
  const go = (next: Place) => { tap(); setSelection({ scope, place: next }); };
  useEffect(() => {
    if (!scope) return;
    let active = true;
    const reader = nativeWorkReader(scope, useStore.getState);
    const load = async (): Promise<Result> => {
      switch (place.kind) {
        case "list": return { kind: "list", items: await reader.missions() };
        case "mission": return { kind: "mission", item: await reader.mission(place.id) };
        case "creation": return { kind: "creation", item: await reader.creation(place.id) };
        case "version": return { kind: "version", item: await reader.version(place.creationId, place.id) };
      }
    };
    void load().then(value => { if (active) setAnswer({ scope, place, revision, result: value }); }, error => {
      if (active && !obsoleteWorkRead(error)) setAnswer({ scope, place, revision, error: true });
    });
    return () => { active = false; };
  }, [scope, place, revision]);

  const back = () => {
    switch (place.kind) {
      case "list": nav.goBack(); break;
      case "mission": go(HOME); break;
      case "creation": go({ kind: "mission", id: place.missionId }); break;
      case "version": go({ kind: "creation", id: place.creationId, missionId: place.missionId }); break;
    }
  };
  const title = result?.kind === "mission" || result?.kind === "creation" ? result.item.title : result?.kind === "version" ? words.version + " " + result.item.n : words.missions;
  const label = (state: MissionStatus) => missionStateLabel(t.locale, state);
  const row = (key: string, title: string, detail: string, press?: () => void) => {
    const content = <View style={{ flex: 1, gap: 5 }}><Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{title}</Text>{detail ? <Text style={{ color: c.text2, fontSize: 14 }}>{detail}</Text> : null}</View>;
    const box = { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 14 };
    return press ? <Pressable key={key} accessibilityRole="button" onPress={press} style={({ pressed }) => [box, { backgroundColor: pressed ? c.surface2 : c.surface, flexDirection: "row", alignItems: "center", gap: 8 }]}>{content}<Icon name="chevron" color={c.text2} /></Pressable>
      : <View key={key} style={box}>{content}</View>;
  };
  return <View style={{ ...layout, flex: 1, backgroundColor: c.bg }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16, paddingTop: insets.top + 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("common.back")} hitSlop={10} onPress={back}><Icon name="back" color={c.text} /></Pressable>
      <Text accessibilityRole="header" style={[text.h1, { color: c.text, flex: 1 }]}>{title}</Text>
    </View>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 24 }}
      refreshControl={<RefreshControl refreshing={pending && !!result} onRefresh={() => setRevision(n => n + 1)} colors={[c.brand]} tintColor={c.text2} />}>
      {!scope || failed ? row("error", words.unavailable, words.retry, () => setRevision(n => n + 1)) : null}
      {pending && !result ? <Loading /> : null}
      {result?.kind === "list" ? (result.items.length ? result.items.map(m => row(m.id, m.title,
        label(m.state) + (m.progress !== null ? " · " + m.progress + "%" : ""), () => go({ kind: "mission", id: m.id }))) : row("empty", words.empty, "")) : null}
      {result?.kind === "mission" ? <>
        {row("summary", label(result.item.state) + (result.item.progress !== null ? " · " + result.item.progress + "%" : ""), [result.item.goal, result.item.progressNote].filter(Boolean).join("\n"))}
        {result.item.decisions?.map(d => row("decision-" + d.approvalId, d.title, ""))}
        {result.item.promises?.map(p => row("promise-" + p.id, (p.kept ? "✓ " : "○ ") + p.text, p.kept ? p.proof?.label ?? "" : ""))}
        <Text style={[text.h2, { color: c.text }]}>{words.creations}</Text>
        {result.item.creations.map(cr => row(cr.id, cr.title, cr.versionCount + " " + words.versions, () => go({ kind: "creation", id: cr.id, missionId: result.item.id })))}
      </> : null}
      {result?.kind === "creation" && place.kind === "creation" ? <>
        <Text style={[text.h2, { color: c.text }]}>{words.versions}</Text>
        {result.item.versions.map(v => row(v.id, words.version + " " + v.n, v.summary, () => go({ kind: "version", id: v.id, creationId: result.item.id, missionId: place.missionId })))}
      </> : null}
      {result?.kind === "version" ? <>
        {row("version", words.version + " " + result.item.n, result.item.summary)}
        {result.item.files.map((file, i) => row(String(i), file.name, file.available === false ? words.unavailable : ""))}
      </> : null}
    </ScrollView>
  </View>;
}
