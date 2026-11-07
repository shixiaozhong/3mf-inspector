// The Objects tab while comparing: plate by plate, each object of either file beside its
// namesake in the other, in this file's and the other's columns as the settings compare.
import { computed, Scroll, signal, Text, View } from "nsh";
import { Badge, ToggleButton, type BadgeTone } from "./controls";
import { plateName, type Change, type DiffStatus, type ObjectDiff, type PlateDiff } from "./compare";
import { t } from "./i18n";

const nameColumn = "w-72";
const title = "text-xs font-medium text-muted-foreground";

/** How a status shows, on its badge; nothing for the same. */
const statusTone: Record<DiffStatus, BadgeTone | null> = {
  same: null,
  changed: "warning",
  onlyHere: "info",
  onlyThere: "info",
  moved: "warning",
};
export const statusBadge = (status: DiffStatus): { label: string; tone: BadgeTone } | null => {
  const tone = statusTone[status];
  return status === "same" || !tone ? null : { label: t().compare.status[status], tone };
};

function StatusBadge(props: { status: DiffStatus }) {
  return <If when={statusBadge(props.status)}>{(b) => <Badge label={b().label} tone={b().tone} />}</If>;
}

/** A value of one side; where that side has nothing, it says so. */
function Side(props: { value: string | null }) {
  return (
    <If when={props.value != null} else={<Text class="flex-1 text-sm text-muted-foreground italic">{t().common.notInFile}</Text>}>
      <Text class="flex-1 text-sm text-foreground">{props.value}</Text>
    </If>
  );
}

/** The things that differ, each a line under what they belong to: its label, then both values. */
function Changes(props: { changes: Change[] }) {
  return (
    <Each of={props.changes} key={(c) => c.label}>
      {(c) => (
        <View class="flex-row gap-4 px-5 py-1">
          <Text class={`${nameColumn} ps-4 text-sm text-muted-foreground`} style={{ numberOfLines: 1 }}>
            {c().label}
          </Text>
          <Text class="flex-1 text-sm text-foreground font-mono">{c().here}</Text>
          <Text class="flex-1 text-sm text-foreground font-mono">{c().there}</Text>
        </View>
      )}
    </Each>
  );
}

function ObjectRow(props: { object: ObjectDiff }) {
  const o = () => props.object;
  return (
    <View class="border-b border-border py-1">
      <View class="flex-row gap-4 px-5 py-1 items-center">
        <View class={`${nameColumn} flex-row items-center gap-2`}>
          <Text class="shrink text-foreground" style={{ numberOfLines: 1 }}>{o().name}</Text>
          <StatusBadge status={o().status} />
        </View>
        <Side value={o().here} />
        <Side value={o().there} />
      </View>
      <Changes changes={o().changes} />
    </View>
  );
}

/** This file's plates and objects beside the other's: by default only what differs. */
export function ObjectsCompare(props: { plates: PlateDiff[]; hereName: string; thereName: string }) {
  const differencesOnly = signal(true);
  const differing = computed(() => props.plates.filter((p) => p.status !== "same"));
  const visible = computed(() =>
    (differencesOnly() ? differing() : props.plates).map((p) => ({
      ...p,
      objects: differencesOnly() ? p.objects.filter((o) => o.status !== "same") : p.objects,
    })),
  );
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-3 px-5 py-3 border-b border-border">
        <ToggleButton
          size="md"
          label={t().compare.differencesOnlyPlates(differing().filter((p) => p.index != null).length)}
          selected={differencesOnly()}
          onPress={() => differencesOnly.update((v) => !v)}
        />
      </View>
      <View class="flex-row gap-4 px-5 py-1.5 border-b border-border">
        <Text class={`${nameColumn} ${title}`}>{t().compare.plateAndObject}</Text>
        <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
          {props.hereName}
          <Text class="font-normal">{t().common.thisFile}</Text>
        </Text>
        <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
          {props.thereName}
        </Text>
      </View>
      <If
        when={visible().length > 0}
        else={<Text class="p-5 text-muted-foreground">{t().compare.samePlates}</Text>}
      >
        <Scroll testID="objects-compare" class="flex-1" contentClass="pb-5">
          <Each of={visible()} key={(p) => String(p.index)}>
            {(p) => (
              <View>
                <View class="flex-row items-center gap-2 px-5 pt-5 pb-1">
                  <Text role="header" class="text-sm font-semibold text-foreground">
                    {plateName(p().index)}
                  </Text>
                  <StatusBadge status={p().status === "changed" ? "same" : p().status} />
                </View>
                <If when={p().changes.length > 0}>
                  <View class="border-b border-border pb-1">
                    <Changes changes={p().changes} />
                  </View>
                </If>
                <Each of={p().objects} key={(o) => o.key}>
                  {(o) => <ObjectRow object={o()} />}
                </Each>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}
