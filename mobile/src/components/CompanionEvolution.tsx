import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { DIMENSIONS, type Coaching, type Evolution } from "../../../server/src/clientshared/evolution";
import type { ApiClient } from "../api/client";
import type { Bot } from "../api/types";
import { errText, useT } from "../i18n";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { Icon } from "./Icon";
import { Button, Card, ErrorNote, Loading, Row, SectionTitle, tap } from "./ui";

type Companion = Pick<Bot, "id" | "access" | "kind" | "name">;

/** Private, loaded only when opened. Drop both the snapshot and draft on account or bot change. */
export function CompanionEvolution({ bot }: { bot: Companion }) {
  const client = useStore(s => s.client);
  const user = useStore(s => s.user);
  if (!client || !user || bot.access || bot.kind !== "agent") return null;
  return <Profile key={JSON.stringify([client.origin, user.id, bot.id])} bot={bot} client={client} />;
}

function Choice({ label, detail, selected, disabled, choose }: {
  label: string; detail?: string; selected: boolean; disabled: boolean; choose: () => void;
}) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityHint={detail}
      accessibilityState={{ checked: selected, disabled }} disabled={disabled}
      onPress={() => { tap(); choose(); }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 12,
        minHeight: 48, backgroundColor: selected ? c.infoSoft : pressed ? c.surface2 : c.surface })}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: c.text, fontSize: 15, fontWeight: selected ? "700" : "500" }}>{label}</Text>
        {detail && <Text style={{ color: c.text2, fontSize: 13, lineHeight: 19 }}>{detail}</Text>}
      </View>
      {selected && <Icon name="check" color={c.info} size={20} />}
    </Pressable>
  );
}

function Profile({ bot, client }: { bot: Companion; client: ApiClient }) {
  const t = useT();
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Evolution>();
  const [draft, setDraft] = useState<Coaching>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function request(change?: Coaching) {
    if (pending.current || (change && stale)) return;
    pending.current = true;
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const path = `/bots/${encodeURIComponent(bot.id)}/evolution`;
      const result = change
        ? await client.patch<Evolution>(path, { revision: change.revision, focus: change.focus, version: change.version })
        : await client.get<Evolution>(path + "?view=profile");
      setData(result);
      setDraft(result.profile);
      setStale(false);
      setSaved(!!change);
    } catch (e) {
      if ((e as { status?: number })?.status === 409) setStale(true);
      else setError(errText(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const dirty = draft && data && (draft.focus !== data.profile.focus || draft.version !== data.profile.version);
  const locked = busy || stale;
  const note = { color: c.text2, fontSize: 14, lineHeight: 20 };
  return (
    <View style={{ marginTop: 14 }}>
      <Card style={{ padding: 0 }}>
        <Row icon="chart" title={t("agentp.section.evolution")} subtitle={t("evolution.owner", { name: bot.name })}
          right={<Icon name={open ? "up" : "down"} color={c.text3} size={20} />}
          onPress={() => { if (!open && !dirty) void request(); setOpen(!open); }} />
      </Card>
      {open && <>
        {!data && busy && <Loading />}
        {data && draft && <>
          {(["current", "previous"] as const).map(key => {
            const period = data[key];
            return <View key={key}>
              <SectionTitle>{t(key === "current" ? "evolution.stats" : "evolution.previous")}</SectionTitle>
              <Text style={note}>{period.total ? t("evolution.results", { done: period.completed, total: period.total, approved: period.reviewed }) : t("evolution.nodata")}</Text>
              {period.averageSeconds !== null && <Text style={note}>{t("evolution.mean", { seconds: period.averageSeconds })}</Text>}
            </View>;
          })}
          <SectionTitle>{t("evolution.dimension")}</SectionTitle>
          <Text style={note}>{t("evolution.indicators")}</Text>
          <SectionTitle>{t("evolution.focus")}</SectionTitle>
          <Card style={{ padding: 0 }}>
            <View accessibilityRole="radiogroup" accessibilityLabel={t("evolution.focus")}>
              {[null, ...DIMENSIONS].map(focus => <Choice key={focus ?? "default"} label={t(`evolution.${focus ?? "default"}`)}
                detail={focus ? t(`evolution.detail.${focus}`, { n: data.counts[focus] }) : undefined}
                selected={draft.focus === focus} disabled={locked} choose={() => { setSaved(false); setDraft({ ...draft, focus }); }} />)}
            </View>
          </Card>
          <SectionTitle>{t("evolution.version")}</SectionTitle>
          <Card style={{ padding: 0 }}>
            <View accessibilityRole="radiogroup" accessibilityLabel={t("evolution.version")}>
              {([1, 2] as const).map(version => <Choice key={version} label={t(version === 1 ? "evolution.base" : "evolution.context")}
                selected={draft.version === version} disabled={locked} choose={() => { setSaved(false); setDraft({ ...draft, version }); }} />)}
            </View>
          </Card>
          <Text style={[note, { marginVertical: 10 }]}>{t("evolution.private")}</Text>
          <Button label={t(saved ? "common.saved" : "common.save")} disabled={!dirty || locked} busy={busy && !!dirty} onPress={() => void request(draft)} />
        </>}
        <ErrorNote>{stale ? t("evolution.conflict") : error}</ErrorNote>
        <Button label={t("evolution.reload")} icon="refresh" variant="plain" disabled={busy} onPress={() => void request()} />
        {data && <>
          <Text style={note}>{t("evolution.confirmed", { n: data.confirmed })}</Text>
          {(["learned", "shared", "habits", "approvals"] as const).map((field, index) => data[field].length ? <View key={field}>
            <SectionTitle>{t((["evolution.skills", "evolution.shared", "evolution.habits", "evolution.wait"] as const)[index])}</SectionTitle>
            {data[field].map((line, i) => <Text style={note} key={i}>• {line}</Text>)}
          </View> : null)}
          <SectionTitle>{t("evolution.timeline")}</SectionTitle>
          {!data.milestones.length && <Text style={note}>{t("evolution.empty")}</Text>}
          {data.milestones.map(({ at, kind }, i) => <Text style={note} key={i}>
            {new Date(at).toLocaleDateString(t.locale)} · {t(`evolution.event.${kind}`)}
          </Text>)}
        </>}
      </>}
    </View>
  );
}
