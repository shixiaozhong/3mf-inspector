import { computed, List, signal, Text, View } from "nsh";
import { Badge, HighlightText, TextField, ToggleButton } from "./controls";
import type { Setting, Summary } from "./types";

/** Why a file shows no settings: none saved, or another slicer's, which are not read. */
function noSettings(summary: Summary): string {
  if (summary.orcaFamily) return "This file has no project settings.";
  const by = summary.application || "This file's application";
  return `${by} keeps its settings in its own format, which is not read. Its files are in the Files tab.`;
}

export function Settings(props: { settings: Setting[]; summary: Summary }) {
  const query = signal("");
  const onlyChanged = signal(false);
  const changedCount = computed(() => props.settings.filter((s) => s.changedIn.length > 0).length);
  const visible = computed(() => {
    const q = query().trim().toLowerCase();
    return props.settings.filter(
      (s) =>
        (!onlyChanged() || s.changedIn.length > 0) &&
        (!q || s.key.toLowerCase().includes(q) || s.value.toLowerCase().includes(q)),
    );
  });

  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-3 px-5 py-3 border-b border-border">
        <TextField
          testID="search"
          placeholder={`Search ${props.settings.length} settings by key or value`}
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
        <List
          each={visible()}
          keyExtractor={(s) => s.key}
          class="flex-1"
          empty={<Text class="p-5 text-muted-foreground">No setting matches.</Text>}
        >
          {(s) => (
            <View class="flex-row gap-3 px-5 py-1.5 border-b border-border items-start">
              <HighlightText class="w-72 text-foreground text-sm font-mono" text={s().key} query={query()} />
              <HighlightText class="text-foreground text-sm font-mono flex-1" style={{ numberOfLines: 4 }} text={s().value} query={query()} />
              <View class="w-40 flex-row justify-end gap-1">
                <Each of={s().changedIn}>{(c) => <Badge label={c()} tone="info" />}</Each>
              </View>
            </View>
          )}
        </List>
      </If>
    </View>
  );
}
