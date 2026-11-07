import { computed, List, signal, Text, token, View, type ListRef } from "nsh";
import { Inspector } from "3mf-inspector/native";
import {
  ActionButton,
  hint,
  Badge,
  HighlightText,
  matchesAll,
  matchParts,
  searchTerms,
  Tag,
  TextField,
  ToggleButton,
} from "./controls";
import { Swatch } from "./common";
import searchIcon from "./icons/search.svg";
import type { Report, Setting, Summary } from "./types";

// The columns' widths, shared by the header and the rows so they line up.
const keyColumn = "w-80";
const changedColumn = "w-40";

/** A file's color, as a list of filament colors holds it. */
const isColor = (v: string) => /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);

/** One item of a list value (a filament's or an extruder's): its label (a number, unless the
 * list names its items), then the value, after a swatch when it is a color; an empty one says so.
 * In a comparison, an item that `differs` from the other file's at its place is outlined. */
function Item(props: { label: string; value: string; query: string; differs?: boolean }) {
  return (
    // At most the column wide: a long item wraps inside it, to four lines as a plain value.
    <View
      class="max-w-full flex-row items-start gap-1.5 rounded bg-muted px-1.5 py-0.5 border"
      style={{ borderColor: props.differs ? token("warning") : "transparent" }}
    >
      <Text class="text-xs leading-5 text-muted-foreground tabular-nums">{props.label}</Text>
      <If when={isColor(props.value)}>
        <View class="h-5 justify-center">
          <Swatch color={props.value} />
        </View>
      </If>
      <If when={props.value} else={<Text class="text-sm text-muted-foreground">—</Text>}>
        <HighlightText
          class="text-sm font-mono text-foreground"
          style={{ flexShrink: 1, numberOfLines: 4 }}
          text={props.value}
          query={props.query}
        />
      </If>
    </View>
  );
}

/** The setting whose items list, as "a;b;c", the keys that differ from the system presets. */
const diffsKey = "different_settings_to_system";

/** `different_settings_to_system`: for each of the process, the filaments and the printer,
 * the keys that differ from its system preset: text to select, and an icon on hover that
 * searches for the key (a press on the text would take the double-click that selects it). */
function ChangedKeys(props: { groups: string[]; labels: string[]; query: string; onPick: (key: string) => void }) {
  const keys = (group: string) => group.split(";").map((k) => k.trim()).filter(Boolean);
  return (
    <View class="gap-1.5">
      <Each of={props.groups} key="index">
        {(group, i) => (
          <View class="flex-row items-start gap-2">
            <Text class="w-20 text-xs leading-6 text-muted-foreground">{props.labels[i()]}</Text>
            <View class="flex-1 flex-row flex-wrap gap-1">
              <If when={keys(group()).length > 0} else={<Text class="text-sm leading-6 text-muted-foreground">—</Text>}>
                <Each of={keys(group())}>
                  {(key) => (
                    <Tag
                      label={key()}
                      query={props.query}
                      action={{ icon: searchIcon, label: `Show ${key()}`, onPress: () => props.onPick(key()) }}
                    />
                  )}
                </Each>
              </If>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** A setting's key on one line, cut in the middle when long: the whole key in a tooltip on its
 * view, the text selectable as any other (a double click selects it). */
function KeyCell(props: { settingKey: string; query: string; class: string }) {
  return (
    <View class={props.class} tooltip={hint(props.settingKey)}>
      <HighlightText
        class="text-sm font-mono text-muted-foreground"
        style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}
        text={props.settingKey}
        query={props.query}
      />
    </View>
  );
}

/** How many lines of a multi-line value (G-code) show until it is expanded. */
const collapsedLines = 4;

/** A value that is not a list. A multi-line one shows its first lines, each on its own
 * (a clamp would join the hidden lines into the last one), until it is expanded. */
function Value(props: { value: string; query: string; expanded: boolean; onToggle: () => void }) {
  const lines = () => props.value.split("\n");
  const text = "text-sm font-mono text-foreground";
  // What the search matches in the lines a collapsed value hides, for the button to say.
  const hidden = () =>
    matchParts(lines().slice(collapsedLines).join("\n"), props.query).filter((p) => p.match).length;
  const showAll = () => {
    const more = hidden() ? ` · ${hidden()} more ${hidden() === 1 ? "match" : "matches"}` : "";
    return `Show all ${lines().length} lines${more}`;
  };
  return (
    <If
      when={lines().length > collapsedLines}
      else={<HighlightText class={text} style={{ numberOfLines: 4 }} text={props.value} query={props.query} />}
    >
      <View class="items-start gap-1">
        <If
          when={props.expanded}
          else={
            <View class="self-stretch">
              <Each of={lines().slice(0, collapsedLines)} key="index">
                {(line) => <HighlightText class={text} style={{ numberOfLines: 1 }} text={line() || " "} query={props.query} />}
              </Each>
            </View>
          }
        >
          <HighlightText class={text} text={props.value} query={props.query} />
        </If>
        <ActionButton
          variant="ghost"
          size="sm"
          label={props.expanded ? "Show fewer lines" : showAll()}
          onPress={props.onToggle}
        />
      </View>
    </If>
  );
}

/** How a setting compares between this file and another. */
export type CompareStatus = "same" | "changed" | "onlyHere" | "onlyThere";

export interface CompareRow {
  key: string;
  here: Setting | null;
  there: Setting | null;
  status: CompareStatus;
}

/** The settings of two files side by side, by key (in key order, numbers by value): each says
 * whether it is the same in both, differs, or is in one of them only. */
export function compareSettings(here: Setting[], there: Setting[]): CompareRow[] {
  const theirs = new Map(there.map((s) => [s.key, s]));
  const keys = [...new Set([...here.map((s) => s.key), ...there.map((s) => s.key)])].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const ours = new Map(here.map((s) => [s.key, s]));
  return keys.map((key) => {
    const [a, b] = [ours.get(key) ?? null, theirs.get(key) ?? null];
    const status: CompareStatus = !a ? "onlyThere" : !b ? "onlyHere" : a.value === b.value ? "same" : "changed";
    return { key, here: a, there: b, status };
  });
}

/** One side of a compared setting: its value as the browse view shows it, the list items that
 * differ from the other side's at their place outlined; where the file has no such key, it says
 * so in that file's column. */
function CompareValue(props: {
  setting: Setting | null;
  other: Setting | null;
  query: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const otherItem = (i: number) => props.other?.items?.[i] ?? (i === 0 ? props.other?.value : undefined);
  return (
    <View class="flex-1">
      <If when={props.setting} else={<Text class="text-sm text-muted-foreground italic">Not in this file</Text>}>
        {(s) => (
          <If
            when={s().items}
            else={
              // Outlined as a list's items are when it differs; the room kept either way, so
              // values line up whether they differ or not.
              <View
                class="self-start max-w-full rounded border px-1.5 py-0.5"
                style={{ borderColor: props.other && props.other.value !== s().value ? token("warning") : "transparent" }}
              >
                {/* An empty value says so, not to look like a key the file lacks. */}
                <If when={s().value !== ""} else={<Text class="text-sm text-muted-foreground italic">Empty</Text>}>
                  <Value value={s().value} query={props.query} expanded={props.expanded} onToggle={props.onToggle} />
                </If>
              </View>
            }
          >
            {(items) => (
              <View class="flex-row flex-wrap gap-1.5">
                <Each of={items()} key="index">
                  {(item, i) => (
                    <Item
                      label={s().itemLabels?.[i()] ?? String(i() + 1)}
                      value={item()}
                      query={props.query}
                      differs={props.other != null && otherItem(i()) !== item()}
                    />
                  )}
                </Each>
              </View>
            )}
          </If>
        )}
      </If>
    </View>
  );
}

/** This file's settings beside another's: by default only those that differ, searchable as the
 * browse view is. */
export function SettingsCompare(props: {
  here: Setting[];
  /** This file's name, which the comparison names its column by. */
  hereName: string;
  there: { name: string; settings: Setting[] };
  onClose: () => void;
}) {
  const query = signal("");
  const differencesOnly = signal(true);
  const expanded = signal<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    expanded.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const rows = computed(() => compareSettings(props.here, props.there.settings));
  const differences = computed(() => rows().filter((r) => r.status !== "same").length);
  const visible = computed(() => {
    const terms = searchTerms(query());
    return rows().filter(
      (r) =>
        (!differencesOnly() || r.status !== "same") &&
        matchesAll(terms, r.key, r.here?.value ?? "", r.there?.value ?? ""),
    );
  });
  const title = "text-xs font-medium text-muted-foreground";
  return (
    <View class="flex-1">
      {/* Which file is which, said once in words, then by the columns' titles. */}
      <View class="flex-row items-center gap-3 px-5 pt-3">
        <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
          Comparing settings of <Text class="font-semibold">{props.hereName}</Text> with{" "}
          <Text class="font-semibold">{props.there.name}</Text>
        </Text>
        <ActionButton label="Stop comparing" size="sm" onPress={props.onClose} />
      </View>
      <View class="flex-row items-center gap-3 px-5 py-3 border-b border-border">
        <TextField
          testID="compare-search"
          placeholder="Search by key or either value; words in any order"
          value={query()}
          onChange={(q) => query.set(q)}
        />
        <ToggleButton
          size="md"
          label={`Differences only (${differences()})`}
          selected={differencesOnly()}
          onPress={() => differencesOnly.update((v) => !v)}
        />
        <Text class="text-xs text-muted-foreground">{visible().length} shown</Text>
      </View>
      <View class="flex-row gap-4 px-5 py-1.5 border-b border-border">
        <Text class={`w-64 ${title}`}>Key</Text>
        <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
          {props.hereName} <Text class="font-normal">(this file)</Text>
        </Text>
        <Text class={`flex-1 ${title}`} style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
          {props.there.name}
        </Text>
      </View>
      <List
        testID="compare"
        each={visible()}
        keyExtractor={(r) => r.key}
        class="flex-1"
        empty={
          <Text class="p-5 text-muted-foreground">
            {differences() === 0 ? "The two files have the same settings." : "No setting matches."}
          </Text>
        }
      >
        {(r) => (
          <View class="flex-row gap-4 px-5 py-2 border-b border-border items-start">
            <KeyCell class="w-64" settingKey={r().key} query={query()} />
            <CompareValue
              setting={r().here}
              other={r().there}
              query={query()}
              expanded={expanded().has(`here:${r().key}`)}
              onToggle={() => toggle(`here:${r().key}`)}
            />
            <CompareValue
              setting={r().there}
              other={r().here}
              query={query()}
              expanded={expanded().has(`there:${r().key}`)}
              onToggle={() => toggle(`there:${r().key}`)}
            />
          </View>
        )}
      </List>
    </View>
  );
}

/** Why a file shows no settings: none saved, or another slicer's, which are not read. */
function noSettings(summary: Summary): string {
  if (summary.orcaFamily) return "This file has no project settings.";
  const by = summary.application || "This file's application";
  return `${by} keeps its settings in its own format, which is not read. Its files are in the Files tab.`;
}

export function Settings(props: { settings: Setting[]; summary: Summary; fileName: string }) {
  // Another file whose settings this one's are compared with, while it is.
  const other = signal<{ name: string; settings: Setting[] } | null>(null);
  const compareError = signal<string | null>(null);
  async function compareWith() {
    compareError.set(null);
    try {
      const path = await Inspector.pick();
      if (!path) return;
      const report = JSON.parse(await Inspector.open(path)) as Report;
      other.set({ name: report.fileName, settings: report.settings });
    } catch (e) {
      compareError.set(e instanceof Error ? e.message : String(e));
    }
  }
  const query = signal("");
  const onlyChanged = signal(false);
  // By key: list cells are reused for other settings.
  const expanded = signal<ReadonlySet<string>>(new Set());
  // The rows of the two lists: every setting the search matches, and those of them that
  // differ from the system presets.
  const matching = computed(() => {
    const terms = searchTerms(query());
    return props.settings.filter((s) => matchesAll(terms, s.key, s.value));
  });
  const changed = computed(() => matching().filter((s) => s.changedIn.length > 0));
  const visible = () => (onlyChanged() ? changed() : matching());
  const changedCount = computed(() => props.settings.filter((s) => s.changedIn.length > 0).length);
  // One list each, the hidden one kept: switching shows the other where it was left, with
  // no scrolling (one list given new rows would start again from its top).
  let allList: ListRef | undefined;
  let changedList: ListRef | undefined;
  const toggle = (key: string) => {
    const collapsing = expanded().has(key);
    expanded.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
    // Collapsing a long value leaves the list scrolled past it: bring its row back to the
    // top, once the row has its collapsed height.
    if (collapsing) {
      const list = onlyChanged() ? changedList : allList;
      const index = visible().findIndex((s) => s.key === key);
      if (index >= 0) requestAnimationFrame(() => list?.scrollToIndex({ index, animated: false }));
    }
  };
  const row = (s: () => Setting) => (
    <SettingRow
      setting={s()}
      query={query()}
      expanded={expanded().has(s().key)}
      onToggle={() => toggle(s().key)}
      onPick={(key) => query.set(key)}
    />
  );
  const empty = <Text class="p-5 text-muted-foreground">No setting matches.</Text>;

  return (
    <If
      when={other()}
      else={
    <View class="flex-1">
      <View class="flex-row items-center gap-3 px-5 py-3 border-b border-border">
        <TextField
          testID="search"
          placeholder={`Search ${props.settings.length} settings by key or value; words in any order`}
          value={query()}
          onChange={(q) => query.set(q)}
        />
        <ToggleButton
          size="md"
          label={`Changed from system (${changedCount()})`}
          selected={onlyChanged()}
          onPress={() => onlyChanged.update((v) => !v)}
        />
        <Text class="text-xs text-muted-foreground">{visible().length} shown</Text>
        <ActionButton label="Compare with…" onPress={compareWith} />
      </View>
      <If when={compareError()}>
        {(msg) => <Text class="text-destructive px-5 pt-2 text-sm">Cannot compare: {msg()}</Text>}
      </If>
      <If when={props.settings.length > 0} else={<Text class="p-5 text-muted-foreground">{noSettings(props.summary)}</Text>}>
        <View class="flex-row gap-4 px-5 py-1.5 border-b border-border">
          <Text class={`${keyColumn} text-xs font-medium text-muted-foreground`}>Key</Text>
          <Text class="flex-1 text-xs font-medium text-muted-foreground">Value</Text>
          <Text class={`${changedColumn} text-end text-xs font-medium text-muted-foreground`}>Changed in</Text>
        </View>
        {/* Both lists keep their size and place: one made `hidden` would lay its rows out
            again at no width, and come back somewhere else. */}
        <View class="flex-1">
        <List
          ref={(l) => (allList = l)}
          testID="settings"
          each={matching()}
          keyExtractor={(s) => s.key}
          class={`absolute inset-0 ${onlyChanged() ? "invisible" : ""}`}
          empty={empty}
        >
          {row}
        </List>
        <List
          ref={(l) => (changedList = l)}
          testID="settings-changed"
          each={changed()}
          keyExtractor={(s) => s.key}
          class={`absolute inset-0 ${onlyChanged() ? "" : "invisible"}`}
          empty={empty}
        >
          {row}
        </List>
        </View>
      </If>
    </View>
      }
    >
      {(o) => (
        <SettingsCompare here={props.settings} hereName={props.fileName} there={o()} onClose={() => other.set(null)} />
      )}
    </If>
  );
}

/** One setting: its key, its value (a list's items, the changed keys by source, or text),
 * and where it differs from the system presets. */
function SettingRow(props: {
  setting: Setting;
  query: string;
  expanded: boolean;
  onToggle: () => void;
  onPick: (key: string) => void;
}) {
  const s = () => props.setting;
  return (
    <View class="flex-row gap-4 px-5 py-2 border-b border-border items-start">
      <KeyCell class={keyColumn} settingKey={s().key} query={props.query} />
      <View class="flex-1">
        <If
          when={s().items}
          else={<Value value={s().value} query={props.query} expanded={props.expanded} onToggle={props.onToggle} />}
        >
          {(items) => (
            <If
              when={s().key === diffsKey ? s().itemLabels : null}
              else={
                <View class="flex-row flex-wrap gap-1.5">
                  <Each of={items()} key="index">
                    {(item, i) => <Item label={s().itemLabels?.[i()] ?? String(i() + 1)} value={item()} query={props.query} />}
                  </Each>
                </View>
              }
            >
              {(labels) => <ChangedKeys groups={items()} labels={labels()} query={props.query} onPick={props.onPick} />}
            </If>
          )}
        </If>
      </View>
      <View class={`${changedColumn} flex-row flex-wrap justify-end gap-1`}>
        <Each of={s().changedIn}>{(c) => <Badge label={c()} tone="info" />}</Each>
      </View>
    </View>
  );
}
