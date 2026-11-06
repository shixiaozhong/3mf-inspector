import { Image, resource, Text, View } from "nsh";
import { Inspector } from "3mf-inspector/native";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${Math.round(seconds % 60)}s`;
}

const subtypeNames: Record<string, string> = {
  normal_part: "Part",
  negative_part: "Negative",
  modifier_part: "Modifier",
  support_blocker: "Support blocker",
  support_enforcer: "Support enforcer",
};

export function subtypeName(subtype: string): string {
  return subtypeNames[subtype] ?? subtype;
}

/** The keyboard focus ring of a control; inset where its parent clips (list rows, tabs).
 * An outline: `ring-*` draws nothing on macOS. */
export const focusRing = "focus:outline-2 focus:outline-offset-2 focus:outline-ring";
export const focusRingInset = "focus:outline-2 focus:-outline-offset-2 focus:outline-ring";

/** A badge's colors by meaning, from the theme (`nsh.json`): a status, or a kind of archive entry. */
const badgeTones = {
  muted: { box: "bg-muted", text: "text-foreground" },
  destructive: { box: "bg-destructive/15", text: "text-destructive" },
  warning: { box: "bg-warning/15", text: "text-warning" },
  info: { box: "bg-info/15", text: "text-info" },
  model: { box: "bg-kind-model/15", text: "text-kind-model" },
  image: { box: "bg-kind-image/15", text: "text-kind-image" },
  gcode: { box: "bg-kind-gcode/15", text: "text-kind-gcode" },
  config: { box: "bg-kind-config/15", text: "text-kind-config" },
} as const;

export type BadgeTone = keyof typeof badgeTones;

/** A small rounded label, neutral unless its `tone` means something. */
export function Badge(props: { label: string; tone?: BadgeTone }) {
  const tone = () => badgeTones[props.tone ?? "muted"];
  return (
    <View class={`rounded px-1.5 py-0.5 ${tone().box}`}>
      <Text class={`text-xs ${tone().text}`}>{props.label}</Text>
    </View>
  );
}

/** A filament color swatch. */
export function Swatch(props: { color: string; size?: number }) {
  const size = () => props.size ?? 14;
  return (
    <View
      class="rounded-full border border-border"
      style={{ width: size(), height: size(), backgroundColor: props.color || "transparent" }}
    />
  );
}

/** A label and a value on one row. */
export function Field(props: { label: string; value: string }) {
  return (
    <View class="flex-row gap-3 py-1">
      <Text class="text-sm text-muted-foreground" style={{ width: 130 }}>
        {props.label}
      </Text>
      <Text class="text-foreground text-sm flex-1">
        {props.value || "—"}
      </Text>
    </View>
  );
}

export function SectionTitle(props: { title: string }) {
  return <Text class="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{props.title}</Text>;
}

/** An image of the archive, loaded natively as a data: URL. */
export function Thumbnail(props: { path: string; entry: string; size: number }) {
  const src = resource(
    () => props.entry,
    (entry) => Inspector.image(props.path, entry),
  );
  return (
    <View
      class="rounded-md bg-muted items-center justify-center overflow-hidden"
      style={{ width: props.size, height: props.size }}
    >
      <If when={src()} else={<Text class="text-xs text-muted-foreground">{src.error() ? "No image" : "…"}</Text>}>
        {(s) => <Image src={s()} style={{ width: props.size, height: props.size, objectFit: "contain" }} />}
      </If>
    </View>
  );
}
