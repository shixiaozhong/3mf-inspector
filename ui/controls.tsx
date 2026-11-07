// The app's styled controls: nsh/base's behavior with the app's look, from the
// theme's tokens (nsh.json) and Tailwind's scale. Pages compose these rather
// than styling base components themselves.
import { Image, Text, token, View, type ImageAsset, type InputRef, type TextStyle } from "nsh";
import { Button, Input, Tab, Toggle, ToggleGroup, Tooltip } from "nsh/base";
import closeIcon from "./icons/close.svg";
import { t } from "./i18n";

/* Controls are `select-none`: the window's texts are selectable, and a click on a
 * control's label must press it, not start a text selection. */

/** A tooltip saying `text`, for an element's `tooltip`: a small bubble in the theme's popover
 * colors. nsh shows a plain string or text as it is, with no ground of its own, which reads as no
 * tooltip at all; nothing without a text. */
export function hint(text: string | null | undefined) {
  if (!text) return undefined;
  return (
    <Tooltip class="rounded-md border border-border bg-popover px-2 py-1 shadow-md">
      <Text class="text-xs text-popover-foreground">{text}</Text>
    </Tooltip>
  );
}

/** The keyboard focus outline of a control; inset where its parent clips (list rows, tabs).
 * An outline: `ring-*` draws nothing on macOS. */
export const focusRing = "focus:outline-2 focus:outline-offset-2 focus:outline-ring";
export const focusRingInset = "focus:outline-2 focus:-outline-offset-2 focus:outline-ring";

/** How much an action stands out: `primary` only for a decision area's default commit. */
export type ActionVariant = "default" | "primary" | "ghost";

const actionVariants = {
  default: { box: "border border-border hover:bg-muted active:bg-muted", text: "text-foreground" },
  primary: { box: "bg-primary active:opacity-80", text: "text-primary-foreground" },
  ghost: { box: "hover:bg-muted active:bg-muted", text: "text-muted-foreground" },
} as const;

const actionSizes = {
  sm: { box: "px-2 py-1", text: "text-xs" },
  md: { box: "px-3 py-1.5", text: "text-sm" },
  lg: { box: "px-4 py-2", text: "text-base font-medium" },
} as const;

/** A button with a label. */
export function ActionButton(props: {
  label: string;
  onPress: () => void;
  variant?: ActionVariant;
  size?: keyof typeof actionSizes;
  disabled?: boolean;
  tooltip?: string;
}) {
  const variant = () => actionVariants[props.variant ?? "default"];
  const size = () => actionSizes[props.size ?? "md"];
  return (
    <Button
      onPress={props.onPress}
      disabled={props.disabled}
      tooltip={hint(props.tooltip)}
      class={`rounded-md items-center justify-center select-none disabled:opacity-40 ${variant().box} ${size().box} ${focusRing}`}
    >
      <Text class={`${variant().text} ${size().text}`}>{props.label}</Text>
    </Button>
  );
}

/** A button showing only an icon of `ui/icons`: `label` is what screen readers say and its
 * tooltip, followed there by its `shortcut` (`keymap.label("mod+g")`) when it has one. With
 * `reveal` it shows only while its `group` is hovered or it has the keyboard focus, keeping its
 * place meanwhile so nothing moves. */
export function IconButton(props: {
  icon: ImageAsset;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  shortcut?: string;
  reveal?: boolean;
}) {
  return (
    <Button
      onPress={props.onPress}
      disabled={props.disabled}
      tooltip={hint(props.shortcut ? `${props.label} (${props.shortcut})` : props.label)}
      accessibilityLabel={props.label}
      class={`rounded p-1 hover:bg-muted active:bg-muted disabled:opacity-30 ${props.reveal ? "opacity-0 group-hover:opacity-100 focus:opacity-100" : ""} ${focusRing}`}
    >
      <Image src={props.icon} class="size-4" style={{ tintColor: token("foreground") }} />
    </Button>
  );
}

/** A button with an icon of `ui/icons` and a short `value` beside it, saying what is chosen (a
 * language): it opens the choices. `label` is what it chooses, its tooltip and what screen readers
 * say. Bordered and as tall as a `SegmentedControl`, which it sits beside. */
export function ChoiceButton(props: { icon: ImageAsset; label: string; value: string; onPress: () => void }) {
  return (
    <Button
      onPress={props.onPress}
      tooltip={hint(props.label)}
      accessibilityLabel={props.label}
      class={`flex-row items-center gap-1.5 rounded-md border border-border px-2 py-1.5 select-none hover:bg-muted active:bg-muted ${focusRing}`}
    >
      <Image src={props.icon} class="size-4" style={{ tintColor: token("foreground") }} />
      <Text class="text-xs text-foreground">{props.value}</Text>
    </Button>
  );
}

/** A button that stays pressed while `selected`: a filter or an option of a search.
 * `sm` is a compact option inside a bar (`Aa`), `md` a standalone filter. */
export function ToggleButton(props: {
  label: string;
  selected: boolean;
  onPress: () => void;
  size?: "sm" | "md";
  /** What screen readers say and the tooltip, when `label` is a symbol. */
  description?: string;
}) {
  const md = () => props.size === "md";
  return (
    <Button
      selected={props.selected}
      onPress={props.onPress}
      tooltip={hint(props.description)}
      accessibilityLabel={props.description}
      class={`group rounded-md select-none selected:bg-primary ${md() ? "border border-border px-3 py-1.5" : "px-1.5 py-0.5 hover:bg-muted"} ${focusRing}`}
    >
      <Text class={`group-selected:text-primary-foreground ${md() ? "text-sm text-foreground" : "text-xs font-mono text-muted-foreground"}`}>
        {props.label}
      </Text>
    </Button>
  );
}

/** A one-line text field; while it has text, a button at its end clears it and keeps the focus. */
export function TextField(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  testID?: string;
  ref?: (input: InputRef) => void;
  /** Return reports `onSubmit` and keeps the focus (a search); without it, it leaves the field. */
  onSubmit?: () => void;
}) {
  let input: InputRef | undefined;
  return (
    <View class="flex-1 justify-center">
      <Input
        ref={(r) => {
          input = r;
          props.ref?.(r);
        }}
        testID={props.testID}
        // The end padding keeps long text clear of the clear button.
        class={`rounded-md border border-input ps-3 pe-8 py-1.5 text-sm text-foreground placeholder:text-muted-foreground ${focusRing}`}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.value)}
        submitBehavior={props.onSubmit ? "submit" : undefined}
        onSubmit={() => props.onSubmit?.()}
      />
      <If when={props.value}>
        <View class="absolute inset-y-0 end-1.5 justify-center">
          <IconButton
            icon={closeIcon}
            label={t().common.clear}
            onPress={() => {
              props.onChange("");
              input?.focus();
            }}
          />
        </View>
      </If>
    </View>
  );
}

/** One tab of a page's tab bar (in `Tabs`): underlined while selected. */
export function PageTab(props: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Tab
      selected={props.selected}
      onPress={props.onPress}
      class={`group px-3 py-2 select-none border-b-2 border-transparent selected:border-primary ${focusRingInset}`}
    >
      <Text class="text-sm text-muted-foreground group-selected:text-foreground">{props.label}</Text>
    </Tab>
  );
}

/** A small label, as a badge looks, whose text selects as any other (a setting's key), with
 * what a search matches highlighted; an `action` adds its icon at the end, shown on hover. */
export function Tag(props: {
  label: string;
  query: string;
  action?: { icon: ImageAsset; label: string; onPress: () => void };
}) {
  return (
    <View class={`group flex-row items-center gap-0.5 rounded bg-muted ps-1.5 py-0.5 ${props.action ? "pe-0.5" : "pe-1.5"}`}>
      <HighlightText class="text-sm font-mono text-foreground" text={props.label} query={props.query} />
      <If when={props.action}>
        {(a) => <IconButton icon={a().icon} label={a().label} onPress={a().onPress} reveal />}
      </If>
    </View>
  );
}

/** One choice of a few, side by side as a joined row (an appearance, a view), each an icon of
 * `ui/icons` whose `label` is its tooltip and what screen readers say: the app keeps the value;
 * the arrow keys move between the choices, Space and Return choose. */
export function SegmentedControl<T extends string>(props: {
  options: readonly { value: T; label: string; icon: ImageAsset }[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}) {
  return (
    <ToggleGroup testID={props.testID} class="flex-row rounded-md border border-border overflow-hidden">
      <Each of={props.options}>
        {(o) => (
          <Toggle
            pressed={props.value === o().value}
            onChange={() => props.onChange(o().value)}
            accessibilityLabel={o().label}
            tooltip={hint(o().label)}
            class={`px-2 py-1.5 select-none hover:bg-muted aria-pressed:bg-muted ${focusRingInset}`}
          >
            <Image
              src={o().icon}
              class="size-4"
              style={{ tintColor: token(props.value === o().value ? "foreground" : "muted-foreground") }}
            />
          </Toggle>
        )}
      </Each>
    </ToggleGroup>
  );
}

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

/** The words of a search, lowercase: it matches what contains every one, in any order. */
export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether `texts` (a key and its value) together contain every term of `terms`. */
export function matchesAll(terms: string[], ...texts: string[]): boolean {
  const lower = texts.map((t) => t.toLowerCase());
  return terms.every((term) => lower.some((t) => t.includes(term)));
}

/** `text` cut where it contains a word of `query` (`searchTerms`): the pieces in order,
 * each marked whether it is a match; overlapping matches make one. No query, one piece. */
export function matchParts(text: string, query: string): { text: string; match: boolean }[] {
  const terms = searchTerms(query);
  const lower = text.toLowerCase();
  // A letter whose lowercase has another length would shift every index after it.
  if (terms.length === 0 || lower.length !== text.length) return [{ text, match: false }];
  const ranges: [number, number][] = [];
  for (const term of terms) {
    for (let i = lower.indexOf(term); i !== -1; i = lower.indexOf(term, i + term.length)) {
      ranges.push([i, i + term.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: { text: string; match: boolean }[] = [];
  let at = 0;
  for (const [from, to] of ranges) {
    if (to <= at) continue; // inside the match before
    if (from > at) parts.push({ text: text.slice(at, from), match: false });
    const last = parts[parts.length - 1];
    if (from < at && last?.match) last.text += text.slice(at, to);
    else parts.push({ text: text.slice(from, to), match: true });
    at = to;
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at), match: false });
  return parts;
}

/** A text with the places it matches `query` (a search's) on the theme's highlight. */
export function HighlightText(props: { text: string; query: string; class?: string; style?: TextStyle; tooltip?: string }) {
  return (
    <Text class={props.class} style={props.style} tooltip={hint(props.tooltip)}>
      <Each of={matchParts(props.text, props.query)}>
        {(p) => (
          // A style, not `bg-highlight`: `nsh test`'s class check knows only nsh's own tokens.
          <Text style={p().match ? { backgroundColor: token("highlight") } : undefined}>{p().text}</Text>
        )}
      </Each>
    </Text>
  );
}
