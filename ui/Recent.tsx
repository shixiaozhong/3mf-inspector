// The projects opened lately, newest first, kept across launches in the app's storage: listed
// on the start screen, and in the menus (`recentMenu`) once a project is open.
import { Scroll, Storage, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Menu, type MenuItem } from "nsh/desktop";
import { ActionButton, focusRingInset, IconButton } from "./controls";
import closeIcon from "./icons/close.svg";
import { t } from "./i18n";

/** How many recent files are kept. */
export const recentLimit = 10;
const key = "recent";

/** `list` with `path` first, once, cut to `recentLimit`. */
export function withRecent(list: readonly string[], path: string): string[] {
  return [path, ...list.filter((p) => p !== path)].slice(0, recentLimit);
}

/** The recent files saved: none when nothing (or something unreadable) is. */
export async function loadRecent(): Promise<string[]> {
  try {
    const saved: unknown = JSON.parse((await Storage.getItem(key)) ?? "[]");
    return Array.isArray(saved) ? saved.filter((p): p is string => typeof p === "string").slice(0, recentLimit) : [];
  } catch {
    return [];
  }
}

/** Saves `list` as the recent files. */
export function saveRecent(list: readonly string[]) {
  Storage.setItem(key, JSON.stringify(list)).catch(() => {});
}

/** A path's file name and the folder it is in, `~` for the home folder `home`. Either separator
 * (`/`, or Windows' `\`); a drive's top folder keeps its separator (`C:\`), as `/` does. */
export function splitPath(path: string, home?: string): { name: string; folder: string } {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  let folder = cut > 0 ? path.slice(0, cut) : path.slice(0, cut + 1);
  if (/^[A-Za-z]:$/.test(folder)) folder += path[cut];
  const under = (sep: string) => folder.startsWith(`${home}${sep}`);
  if (home && (folder === home || under("/") || under("\\"))) folder = `~${folder.slice(home.length)}`;
  return { name: path.slice(cut + 1), folder };
}

/** What the recent files do, for the list and the menus. */
export interface RecentActions {
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  onClear: () => void;
}

/** The recent files as menu items, each choosing `onSelect` with its path: by its name, with its
 * folder when another has the same name; those not found dimmed. */
function recentItems(paths: readonly string[], missing: readonly string[], onSelect: (path: string) => void, home?: string): MenuItem[] {
  const parts = paths.map((p) => splitPath(p, home));
  return paths.map((path, i) => {
    const { name, folder } = parts[i];
    const shared = parts.some((other, j) => j !== i && other.name === name);
    return { label: shared ? `${name} — ${folder}` : name, disabled: missing.includes(path), onSelect: () => onSelect(path) };
  });
}

/** The recent files as a menu (File › Open Recent, the header's menus), a dimmed line when there
 * are none; then, given its label, the item that empties the list: File › Open Recent's Clear Menu
 * (macOS's term there), the Open button's Clear Recent. The menus to compare with have none: the
 * list is the opening's too. */
export function recentMenu(
  paths: readonly string[],
  missing: readonly string[],
  actions: RecentActions,
  home?: string,
  clear?: string,
): MenuItem[] {
  return [
    ...(paths.length > 0 ? recentItems(paths, missing, actions.onOpen, home) : [{ label: t().recent.none, disabled: true }]),
    clear != null && { type: "separator" },
    clear != null && { label: clear, disabled: paths.length === 0, onSelect: actions.onClear },
  ].filter((item): item is MenuItem => Boolean(item));
}

/** A recent file's context menu: open it, compare it with another recent file or one chosen
 * (`against` null), or remove it from the list. */
export function recentFileMenu(
  path: string,
  paths: readonly string[],
  missing: readonly string[],
  actions: RecentActions & { onCompare: (path: string, against: string | null) => void },
  home?: string,
): MenuItem[] {
  const gone = missing.includes(path);
  const others = paths.filter((p) => p !== path);
  return [
    { label: t().recent.open, disabled: gone, onSelect: () => actions.onOpen(path) },
    {
      label: t().recent.compareWith,
      disabled: gone,
      submenu: [
        ...recentItems(others, missing, (against) => actions.onCompare(path, against), home),
        others.length > 0 && { type: "separator" },
        { label: t().recent.otherFile, onSelect: () => actions.onCompare(path, null) },
      ],
    },
    { type: "separator" },
    { label: t().recent.remove, onSelect: () => actions.onRemove(path) },
  ];
}

type RecentFilesProps = RecentActions & {
  onCompare: (path: string, against: string | null) => void;
  paths: readonly string[];
  missing: readonly string[];
  home?: string;
};

/** The start screen's recent files, scrolled below a fixed heading. */
export function RecentFiles(props: RecentFilesProps) {
  return (
    <View testID="recent" class="flex-1 rounded-xl border border-border bg-card">
      <View class="flex-row items-center justify-between px-4 pt-3 pb-2">
        <Text class="text-base font-semibold text-card-foreground">{t().recent.title}</Text>
        <ActionButton label={t().recent.clear} variant="ghost" size="sm" onPress={props.onClear} />
      </View>
      <Scroll
        testID="recent-scroll"
        class="max-h-52"
        contentClass="gap-0.5 ps-2 pe-4 pb-2"
        scrollbar={{
          mode: "always",
          vertical: {
            class: "absolute inset-y-0 end-0 w-4 px-1 py-1.5",
            thumbClass: "rounded-full bg-muted-foreground/50 hover:bg-muted-foreground/70",
            accessibilityLabel: t().recent.title,
          },
        }}
      >
        <Each of={props.paths} key={(p) => p}>
          {(path) => {
            const parts = () => splitPath(path(), props.home);
            const missing = () => props.missing.includes(path());
            return (
              <View
                class="group flex-row items-center gap-1 rounded-md pe-1 hover:bg-muted"
                onContextMenu={(e) => Menu.popup(recentFileMenu(path(), props.paths, props.missing, props, props.home), e.pagePosition)}
              >
                <Button
                  onPress={() => props.onOpen(path())}
                  accessibilityLabel={parts().name}
                  class={`min-w-0 flex-1 gap-0.5 rounded-md px-2 py-1.5 select-none ${focusRingInset}`}
                >
                  <Text class={`text-sm ${missing() ? "text-muted-foreground" : "text-foreground"}`} style={{ numberOfLines: 1 }}>
                    {parts().name}
                  </Text>
                  <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
                    {missing() ? t().recent.notFound(parts().folder) : parts().folder}
                  </Text>
                </Button>
                <IconButton icon={closeIcon} label={t().recent.remove} onPress={() => props.onRemove(path())} reveal />
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}
