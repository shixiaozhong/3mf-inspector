// The interface's language: the system's (nsh's `locale()`), or English or Chinese whatever the
// system's. Every visible string comes from `t()`, read where it shows (in JSX or a computed), so a
// change of language redraws it. The app keeps the choice across launches (App.tsx).
import { locale, signal } from "nsh";
import { en, zh, type Messages } from "./messages";
import type { Issue } from "./types";

export type Language = "en" | "zh";
export type LanguageChoice = "system" | Language;
export const isLanguageChoice = (v: string | null): v is LanguageChoice => v === "system" || v === "en" || v === "zh";

const choice = signal<LanguageChoice>("system");

/** What the user chose: the system's language, or one of the app's. */
export const languageChoice = () => choice();
export const setLanguageChoice = (value: LanguageChoice) => choice.set(value);

/** The language the interface shows: Chinese for any Chinese locale (`zh`, `zh-Hans-CN`,
 * `zh-TW`…), else English. */
export function language(): Language {
  const c = choice();
  if (c !== "system") return c;
  return locale().toLowerCase().startsWith("zh") ? "zh" : "en";
}

/** The interface's strings in its language. */
export const t = (): Messages => (language() === "zh" ? zh : en);

/** An issue in the interface's language, by its code; the parser's English sentence for a code
 * the interface does not know. */
export function issueText(issue: Issue): string {
  const say = t().issues[issue.code as keyof Messages["issues"]];
  return say ? say(issue.params ?? {}) : issue.message;
}
