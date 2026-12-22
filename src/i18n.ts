import bn from "./locales/bn.json";
import de from "./locales/de.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import hi from "./locales/hi.json";
import it from "./locales/it.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";
import pt from "./locales/pt.json";
import ru from "./locales/ru.json";
import vi from "./locales/vi.json";
import zh from "./locales/zh.json";
import zhTW from "./locales/zh-TW.json";

/** Texts are looked up by their English wording, so English needs no file of its own. */
export type Text = keyof typeof ko;
type Translations = Record<Text, string>;

// The type makes the build fail when a language misses a text.
const LANGUAGES: Record<string, Translations> = { bn, de, es, fr, hi, it, ja, ko, pt, ru, vi, zh, "zh-TW": zhTW };

let current: Translations | undefined;

/** `language` is Obsidian's own setting, such as "ko" or "pt-BR". */
export function setLanguage(language: string): void {
	current = LANGUAGES[language] ?? LANGUAGES[language.split("-")[0]];
}

export function t(text: Text, values: Record<string, string> = {}): string {
	return (current?.[text] ?? text).replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all);
}

/** Site names stay as they are; only our own words for files on the computer are translated. */
export function siteName(parsed: { platform: string; platformLabel: string }): string {
	return parsed.platform === "local" ? t(parsed.platformLabel as Text) : parsed.platformLabel;
}
