import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Bot } from "../api/types";
import type { ModelOption } from "../../../server/src/shared";
import { errText, useT } from "../i18n";
import { useStore } from "../state/store";
import { useTheme } from "../theme";

type Field = "model" | "effort";
const levels = ["", "auto", "low", "medium", "high", "xhigh"] as const;
const label = (ref: string) => ref.slice(ref.indexOf(":") + 1);

/** Uses the same owner-only, generation-scoped endpoint as the web composer. */
function useChoice(bot: Bot, field: Field) {
  const client = useStore(s => s.client);
  const endpoint = `/bots/${encodeURIComponent(bot.id)}/conversations`;
  const [value, setValue] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const mounted = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    setReady(false);
    setFailed(false);
    if (!client) return;
    let live = true;
    client.get<{ conversations: { generation: number; model: string; effort: string }[] }>(endpoint)
      .then(r => {
        if (!live) return;
        setValue(r.conversations.find(c => c.generation === bot.generation)?.[field] ?? "");
        setReady(true);
      }, () => { if (live) setFailed(true); });
    return () => { live = false; mounted.current = false; };
  }, [client, endpoint, bot.generation, field, attempt]);
  async function pick(next: string) {
    if (!client || !ready || lock.current || next === value) return;
    lock.current = true;
    setBusy(true);
    try {
      await client.patch(`${endpoint}/${bot.generation}`, { [field]: next });
      if (mounted.current) setValue(next);
    } catch (e) { if (mounted.current) Alert.alert("", errText(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return { value, ready, busy, failed, retry: () => retry(n => n + 1), pick };
}

export function ConversationModelControl({ bot }: { bot: Bot }) {
  const t = useT();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const choice = useChoice(bot, "model");
  const client = useStore(s => s.client);
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!open || !client) return;
    let active = true;
    setModels(null); setError("");
    client.get<{ models: ModelOption[] }>(`/models?bot=${encodeURIComponent(bot.id)}`)
      .then(r => { if (active) setModels(r.models.filter(m => !m.ref.startsWith("demo:"))); },
        e => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, [open, client, bot.id, attempt]);
  const current = choice.value === "auto" ? t("power.auto") : label(choice.value || bot.model) || t("power.default");
  return <View style={{ paddingHorizontal: 12, borderBottomWidth: 1, borderColor: c.border }}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("power.model")} disabled={!choice.ready || choice.busy}
      onPress={() => { setQuery(""); setOpen(true); }} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text numberOfLines={1} style={{ color: c.text, flex: 1, fontWeight: "600" }}>{t("power.model")} · {choice.ready ? current : t("common.loading")}</Text>
      {choice.busy ? <ActivityIndicator /> : <Text style={{ color: c.text3, fontSize: 16 }}>⌄</Text>}
    </Pressable>
    {choice.failed && <Pressable onPress={choice.retry}><Text style={{ color: c.danger, padding: 8 }}>{t("common.tryAgain")}</Text></Pressable>}
    <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 10, paddingBottom: insets.bottom, paddingHorizontal: 16 }}>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: c.text, fontSize: 16 }}>{t("common.cancel")}</Text></Pressable>
        <Text style={{ color: c.text, fontSize: 22, fontWeight: "700" }}>{t("power.model")}</Text>
        <TextInput value={query} onChangeText={setQuery} placeholder={t("power.search")} placeholderTextColor={c.text3} style={{ color: c.text, borderColor: c.border, borderWidth: 1, borderRadius: 10, marginVertical: 10, padding: 12 }} />
        <ScrollView keyboardShouldPersistTaps="handled">
          {!query && <Pressable onPress={() => { setOpen(false); void choice.pick(""); }} style={{ minHeight: 48, justifyContent: "center" }} accessibilityState={{ selected: !choice.value }}><Text style={{ color: c.text }}>{t("power.default")} · {label(bot.model)}</Text></Pressable>}
          {!query && <Pressable accessibilityRole="button" accessibilityState={{ selected: choice.value === "auto" }} onPress={() => { setOpen(false); void choice.pick("auto"); }} style={{ minHeight: 48, justifyContent: "center" }}><Text style={{ color: c.text }}>{t("power.auto")}</Text></Pressable>}
          {error ? <Pressable onPress={() => retry(n => n + 1)}><Text style={{ color: c.danger }}>{error} · {t("common.tryAgain")}</Text></Pressable> : models === null ? <ActivityIndicator /> : models
            .filter(m => `${m.model} ${m.provider}`.toLowerCase().includes(query.trim().toLowerCase()))
            .map(m => <Pressable key={m.ref} disabled={!!m.unavailable} accessibilityRole="button" accessibilityState={{ selected: choice.value === m.ref, disabled: !!m.unavailable }}
              onPress={() => { setOpen(false); void choice.pick(m.ref); }} style={{ minHeight: 52, justifyContent: "center", borderBottomWidth: 1, borderColor: c.border, opacity: m.unavailable ? 0.45 : 1 }}>
              <Text style={{ color: choice.value === m.ref ? c.brand : c.text, fontWeight: "600" }}>{m.model}</Text><Text style={{ color: c.text3, fontSize: 12 }}>{m.provider}{m.note ? ` · ${m.note}` : ""}</Text>
            </Pressable>)}
        </ScrollView>
      </View>
    </Modal>
  </View>;
}

export function ConversationPowerControl({ bot }: { bot: Bot }) {
  const t = useT();
  const { c } = useTheme();
  const choice = useChoice(bot, "effort");
  return <View style={{ paddingHorizontal: 12, paddingVertical: 5, gap: 4 }}>
    <Text style={{ color: c.text2, fontSize: 12 }}>{t("power.title")}{choice.busy ? ` · ${t("power.saving")}` : ""}</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 3 }}>
      {levels.map(level => {
        const selected = choice.ready && choice.value === level;
        return <Pressable key={level} accessibilityRole="button" accessibilityState={{ selected, disabled: !choice.ready || choice.busy }}
          disabled={!choice.ready || choice.busy} onPress={() => void choice.pick(level)}
          style={{ flexGrow: 1, flexBasis: "30%", minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 2, borderRadius: 8, backgroundColor: selected ? c.brand : c.surface2 }}>
          <Text style={{ color: selected ? c.brandFg : c.text2, fontSize: 11, textAlign: "center" }}>{t(level ? `power.${level}` : "power.default")}</Text>
        </Pressable>;
      })}
    </View>
    {choice.failed && <Pressable onPress={choice.retry}><Text style={{ color: c.danger }}>{t("common.tryAgain")}</Text></Pressable>}
  </View>;
}
