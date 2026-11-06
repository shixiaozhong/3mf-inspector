import { computed, List, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Badge, focusRing } from "./common";
import type { Setting } from "./types";

export function Settings(props: { settings: Setting[] }) {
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
        <Input
          testID="search"
          class="flex-1 rounded-md border border-input px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground"
          placeholder={`Search ${props.settings.length} settings by key or value`}
          value={query()}
          onChange={(e) => query.set(e.value)}
        />
        <Button
          selected={onlyChanged()}
          onPress={() => onlyChanged.update((v) => !v)}
          class={`group rounded-md border border-border px-3 py-1.5 selected:bg-primary ${focusRing}`}
        >
          <Text class="text-sm text-foreground group-selected:text-primary-foreground">Changed from system ({changedCount()})</Text>
        </Button>
        <Text class="text-xs text-muted-foreground">{visible().length} shown</Text>
      </View>
      <If when={props.settings.length > 0} else={<Text class="p-5 text-muted-foreground">This file has no project settings.</Text>}>
        <List
          each={visible()}
          keyExtractor={(s) => s.key}
          class="flex-1"
          empty={<Text class="p-5 text-muted-foreground">No setting matches.</Text>}
        >
          {(s) => (
            <View class="flex-row gap-3 px-5 py-1.5 border-b border-border items-start">
              <Text class="text-foreground text-sm font-mono" style={{ width: 300 }}>{s().key}</Text>
              <Text class="text-foreground text-sm font-mono flex-1" style={{ numberOfLines: 4 }}>{s().value}</Text>
              <View class="flex-row gap-1" style={{ width: 160, justifyContent: "flex-end" }}>
                <Each of={s().changedIn}>{(c) => <Badge label={c()} tone="info" />}</Each>
              </View>
            </View>
          )}
        </List>
      </If>
    </View>
  );
}
