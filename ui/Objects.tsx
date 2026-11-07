import { Scroll, signal, Text, View } from "nsh";
import { Collapsible } from "nsh/base";
import { formatCount, subtypeName } from "./common";
import { Badge, focusRingInset } from "./controls";
import type { Kv, Obj, Part } from "./types";

function KvList(props: { items: Kv[] }) {
  return (
    <View class="gap-0.5">
      <Each of={props.items}>
        {(kv) => (
          <View class="flex-row gap-2">
            <Text class="text-xs font-mono text-muted-foreground">{kv().key}</Text>
            <Text class="text-foreground text-xs font-mono flex-1">= {kv().value}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function PartRow(props: { part: Part }) {
  const p = () => props.part;
  return (
    <View class="gap-1 py-2 border-t border-border">
      <View class="flex-row items-center gap-2">
        <Badge label={subtypeName(p().subtype)} tone={p().subtype === "normal_part" ? "muted" : "info"} />
        <Text class="text-foreground text-sm flex-1">{p().name || `Part ${p().id}`}</Text>
        <Text class="text-xs text-muted-foreground">{formatCount(p().faceCount)} faces</Text>
      </View>
      <If when={p().repairs.length > 0}>
        <View class="flex-row gap-1 flex-wrap">
          <Each of={p().repairs}>{(r) => <Badge label={`${r().key}: ${r().value}`} tone="warning" />}</Each>
        </View>
      </If>
      <If when={p().overrides.length > 0}>
        <KvList items={p().overrides} />
      </If>
    </View>
  );
}

function ObjectCard(props: { object: Obj }) {
  const o = () => props.object;
  const open = signal(false);
  const changed = () => o().overrides.length + o().parts.reduce((n, p) => n + p.overrides.length, 0);
  return (
    <View class="rounded-lg border border-border bg-card">
      <Collapsible
        open={open()}
        reveal
        content={
          <View class="px-4 pb-3 gap-2">
            <If when={o().overrides.length > 0}>
              <View class="gap-1">
                <Text class="text-xs font-semibold text-muted-foreground">Object settings</Text>
                <KvList items={o().overrides} />
              </View>
            </If>
            <Each of={o().parts}>{(p) => <PartRow part={p()} />}</Each>
            <If when={o().parts.length === 0 && o().overrides.length === 0}>
              <Text class="text-sm text-muted-foreground">No parts or settings recorded for this object.</Text>
            </If>
          </View>
        }
      >
        <View
          role="button"
          accessibilityState={{ expanded: open() }}
          onPress={() => open.update((v) => !v)}
          class={`flex-row items-center gap-3 px-4 py-3 rounded-lg select-none ${focusRingInset}`}
        >
          <Text class="w-3 text-muted-foreground">{open() ? "▾" : "▸"}</Text>
          <Text class="text-foreground font-medium flex-1" style={{ numberOfLines: 1 }}>{o().name}</Text>
          <If when={changed() > 0}>
            <Badge label={`${changed()} overrides`} tone="info" />
          </If>
          <If when={o().extruder}>
            <Badge label={`Filament ${o().extruder}`} />
          </If>
          <Text class="text-xs text-muted-foreground">
            {o().parts.length} parts · {formatCount(o().faceCount)} faces
            {o().plates.length ? ` · plate ${o().plates.join(", ")}` : " · not on a plate"}
          </Text>
        </View>
      </Collapsible>
    </View>
  );
}

export function Objects(props: { objects: Obj[] }) {
  return (
    <Scroll class="flex-1" contentClass="p-5 gap-2">
      <If when={props.objects.length > 0} else={<Text class="text-muted-foreground">No objects.</Text>}>
        <Each of={props.objects}>{(o) => <ObjectCard object={o()} />}</Each>
      </If>
    </Scroll>
  );
}
