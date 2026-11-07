// The Overview while comparing: how many plates, objects and settings differ, each leading to
// its tab; then the Overview's facts of both files side by side, those that differ outlined.
import { Scroll, Text, token, View } from "nsh";
import { Swatch, SectionTitle } from "./common";
import { ActionButton } from "./controls";
import type { OverviewRow, OverviewSection, ProjectDiff } from "./compare";

const labelColumn = "w-48";
const title = "text-xs font-medium text-muted-foreground";
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The objects' differences in words: "1 differs · 2 only in this file"; "None" when none. */
export function objectsInWords(o: ProjectDiff["objects"]): string {
  const parts = [
    o.changed > 0 ? `${o.changed} ${o.changed === 1 ? "differs" : "differ"}` : "",
    o.moved > 0 ? `${o.moved} on another plate` : "",
    o.onlyHere > 0 ? `${o.onlyHere} only in this file` : "",
    o.onlyThere > 0 ? `${o.onlyThere} only in the other` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "None differ";
}

/** One side's value, outlined when it differs from the other's; the room kept either way so
 * values line up. */
function Value(props: { value: string; color?: string; differs: boolean }) {
  return (
    <View class="flex-1 flex-row">
      <View
        class="flex-row items-center gap-2 max-w-full rounded border px-1.5 py-0.5"
        style={{ borderColor: props.differs ? token("warning") : "transparent" }}
      >
        <If when={props.color}>{(c) => <Swatch color={c()} />}</If>
        <Text class="shrink text-sm text-foreground">{props.value}</Text>
      </View>
    </View>
  );
}

function Row(props: { row: OverviewRow }) {
  const r = () => props.row;
  const differs = () => r().here !== r().there;
  return (
    <View class="flex-row items-center gap-4 py-0.5">
      <Text
        class={`${labelColumn} ${r().key ? "text-xs font-mono" : "text-sm"} text-muted-foreground`}
        style={{ numberOfLines: 1 }}
      >
        {r().label}
      </Text>
      <Value value={r().here} color={r().hereColor} differs={differs()} />
      <Value value={r().there} color={r().thereColor} differs={differs()} />
    </View>
  );
}

/** A count of differences and the tab that shows them. */
function Summary(props: { label: string; value: string; onShow: () => void }) {
  return (
    <View class="flex-row items-center gap-4 py-0.5">
      <Text class={`${labelColumn} text-sm text-muted-foreground`}>{props.label}</Text>
      <Text class="flex-1 text-sm text-foreground">{props.value}</Text>
      <ActionButton label={`Show ${props.label.toLowerCase()}`} variant="ghost" size="sm" onPress={props.onShow} />
    </View>
  );
}

export function OverviewCompare(props: {
  diff: ProjectDiff;
  sections: OverviewSection[];
  hereName: string;
  thereName: string;
  onShowObjects: () => void;
  onShowSettings: () => void;
}) {
  const d = () => props.diff;
  return (
    <Scroll class="flex-1" contentClass="p-5 gap-6">
      <View class="gap-1">
        <SectionTitle title="Differences" />
        <Summary
          label="Plates"
          value={d().platesDiffering > 0 ? `${count(d().platesDiffering, "plate")} differ` : "None differ"}
          onShow={props.onShowObjects}
        />
        <Summary label="Objects" value={objectsInWords(d().objects)} onShow={props.onShowObjects} />
        <Summary
          label="Settings"
          value={d().settings > 0 ? `${count(d().settings, "setting")} differ` : "None differ"}
          onShow={props.onShowSettings}
        />
      </View>

      <View class="gap-1">
        <View class="flex-row gap-4 pb-1 border-b border-border">
          <Text class={`${labelColumn} ${title}`} />
          <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
            {props.hereName} <Text class="font-normal">(this file)</Text>
          </Text>
          <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
            {props.thereName}
          </Text>
        </View>
        <Each of={props.sections} key={(s) => s.title}>
          {(s) => (
            <View class="gap-0.5 pt-4">
              <SectionTitle title={s().title} />
              <Each of={s().rows} key={(r) => r.label}>
                {(r) => <Row row={r()} />}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </Scroll>
  );
}
