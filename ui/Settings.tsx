import { computed, List, signal, Text, View, type ListRef } from "nsh";
import {
  ActionButton,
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
import type { Setting, Summary } from "./types";

// The columns' widths, shared by the header and the rows so they line up.
const keyColumn = "w-80";
const changedColumn = "w-40";

/** A file's color, as a list of filament colors holds it. */
const isColor = (v: string) => /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);

/** One item of a list value (a filament's or an extruder's): its label (a number, unless the
 * list names its items), then the value, after a swatch when it is a color; an empty one says so. */
function Item(props: { label: string; value: string; query: string }) {
  return (
    // At most the column wide: a long item wraps inside it, to four lines as a plain value.
    <View class="max-w-full flex-row items-start gap-1.5 rounded bg-muted px-1.5 py-0.5">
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

/** Why a file shows no settings: none saved, or another slicer's, which are not read. */
function noSettings(summary: Summary): string {
  if (summary.orcaFamily) return "This file has no project settings.";
  const by = summary.application || "This file's application";
  return `${by} keeps its settings in its own format, which is not read. Its files are in the Files tab.`;
}

export function Settings(props: { settings: Setting[]; summary: Summary }) {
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
      </View>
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
      <HighlightText
        class={`${keyColumn} text-sm font-mono text-muted-foreground`}
        style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}
        tooltip={s().key}
        text={s().key}
        query={props.query}
      />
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
