import { Image, resource, Text, token, View } from "nsh";
import { Inspector } from "3mf-inspector/native";
import { t } from "./i18n";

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
  return t().common.duration(h, m, Math.round(seconds % 60));
}

export function subtypeName(subtype: string): string {
  return t().common.subtypes[subtype] ?? subtype;
}

/** A filament color swatch: the color is the file's data, not the theme's. Its ring is the
 * text's color, faint, so black shows on a dark background and white on a light one. */
export function Swatch(props: { color: string }) {
  return (
    <View class="size-4 rounded-full border border-foreground/25" style={{ backgroundColor: props.color || "transparent" }} />
  );
}

/** A label and a value on one row; a label that is a key of the file (`isKey`) shows as one,
 * untranslated. */
export function Field(props: { label: string; value: string; isKey?: boolean }) {
  return (
    <View class="flex-row items-baseline gap-3 py-1">
      <Text class={`w-40 text-muted-foreground ${props.isKey ? "text-xs font-mono" : "text-sm"}`}>
        {props.label}
      </Text>
      <Text class="text-foreground text-sm flex-1">
        {props.value || "—"}
      </Text>
    </View>
  );
}

/** A section's title, in sentence case as the guides want English UI. */
export function SectionTitle(props: { title: string }) {
  return (
    <Text role="header" class="text-sm font-semibold text-foreground">
      {props.title}
    </Text>
  );
}

/** A plate's image of the archive, loaded natively as a data: URL: a square as wide as its place,
 * on a light ground in either appearance, as a slicer shows it (a black model stays visible). A
 * style, not `bg-thumbnail`: `nsh test`'s class check knows only nsh's own tokens. */
export function Thumbnail(props: { path: string; entry: string }) {
  const src = resource(
    () => props.entry,
    (entry) => Inspector.image(props.path, entry),
  );
  return (
    <View
      class="w-full aspect-square rounded-md items-center justify-center overflow-hidden"
      style={{ backgroundColor: token("thumbnail") }}
    >
      <If when={src()} else={<Text class="text-xs text-muted-foreground">{src.error() ? t().common.noImage : "…"}</Text>}>
        {(s) => <Image src={s()} class="size-full object-contain" />}
      </If>
    </View>
  );
}
