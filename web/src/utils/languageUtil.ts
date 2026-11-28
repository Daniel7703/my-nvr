import preferredLanguages from "@/lib/preferredLanguages.json";

type PreferredLanguage = (typeof preferredLanguages)[number];

/**
 * Static English names for every supported language, keyed by code. Keeping the
 * names in a single source of truth guarantees the same value is written to
 * `preferred_language` regardless of the browser's ICU data.
 */
const LANGUAGE_BY_CODE: Record<string, PreferredLanguage> = Object.fromEntries(
  preferredLanguages.map((language) => [language.code, language]),
);

/**
 * Language keys that are not used verbatim as translation keys under
 * `menu.language`, mirroring the mapping used by the language switcher.
 */
export const LANGUAGE_MENU_KEY_MAP: Record<string, string> = Object.fromEntries(
  preferredLanguages.map((language) => [language.code, language.menuKey]),
);

export function getLanguageMenuKey(code: string): string {
  return LANGUAGE_MENU_KEY_MAP[code] || code;
}

/**
 * Resolve the English display name for a supported language code. This name is
 * what gets written to `preferred_language`, since the backend interpolates the
 * raw value into the prompt ("Provide your answer in {preferred_language}").
 */
export function getPreferredLanguageName(code: string): string {
  const known = LANGUAGE_BY_CODE[code];
  if (known) return known.name;

  // Unknown codes are not part of the curated list; try the runtime data and
  // fall back to the raw code so the request field is never empty.
  try {
    if (typeof Intl !== "undefined" && "DisplayNames" in Intl) {
      const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
      if (name) return name;
    }
  } catch {
    // Fall through to the raw code when the runtime lacks the language data.
  }

  return code;
}

/**
 * Every language the settings page offers, as the English names stored in
 * `preferred_language`.
 */
export function getSupportedPreferredLanguageNames(): string[] {
  const names: string[] = [];
  for (const { code } of preferredLanguages) {
    const name = getPreferredLanguageName(code);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}
