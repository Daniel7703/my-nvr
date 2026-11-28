#!/usr/bin/env node
// Verifies that the supported language list, the language switcher keys, the
// settings labels, and the static English names stay in sync.
//
// Usage: npm run i18n:check-languages

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(relativePath) {
  const path = join(webRoot, relativePath);
  return JSON.parse(readFileSync(path, "utf8"));
}

function supportedCodes() {
  const source = readFileSync(join(webRoot, "src/lib/const.ts"), "utf8");
  const match = source.match(/supportedLanguageKeys\s*=\s*\[([\s\S]*?)\]/);
  if (!match) {
    throw new Error("Could not find supportedLanguageKeys in src/lib/const.ts");
  }
  return [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
}

const languages = readJson("src/lib/preferredLanguages.json");
const codes = supportedCodes();
const errors = [];
const fallbackLanguages = [];

const mappedCodes = languages.map((language) => language.code);
const missingMappings = codes.filter((code) => !mappedCodes.includes(code));
const extraMappings = mappedCodes.filter((code) => !codes.includes(code));

for (const code of missingMappings) {
  errors.push(`Missing preferredLanguages.json entry for "${code}"`);
}
for (const code of extraMappings) {
  errors.push(
    `preferredLanguages.json lists "${code}", which is not in supportedLanguageKeys`,
  );
}

function isLabel(value) {
  return typeof value === "string" && value.trim().length > 0;
}

// Every supported language must provide its own menu labels. A missing key
// silently falls back to English, mixing languages in the switcher.
for (const code of codes) {
  const path = `public/locales/${code}/common.json`;
  const menuLanguage = readJson(path).menu?.language;

  if (!menuLanguage) {
    errors.push(`${path} is missing menu.language`);
    continue;
  }

  for (const language of languages) {
    if (!isLabel(menuLanguage[language.menuKey])) {
      errors.push(
        `${path}: menu.language is missing key "${language.menuKey}" (language "${language.code}")`,
      );
    }
  }

  // The settings page may fall back to English names, but the fallback has to
  // be reported instead of silently passing.
  if (code !== "en" && code !== "zh-CN") {
    const preferredLanguage = readJson(
      `public/locales/${code}/views/settings.json`,
    ).review?.preferredLanguage;

    if (!preferredLanguage) {
      fallbackLanguages.push(`${code} (missing review.preferredLanguage)`);
      continue;
    }

    const missing = languages
      .filter((language) => !isLabel(preferredLanguage[language.name]))
      .map((language) => language.name);

    if (missing.length > 0) {
      fallbackLanguages.push(`${code} (${missing.length}/${languages.length})`);
    }
  }
}

// The full set of settings labels is only required for the two curated
// locales; other languages keep the English fallback on purpose.
for (const locale of ["en", "zh-CN"]) {
  const path = `public/locales/${locale}/views/settings.json`;
  const preferredLanguage = readJson(path).review?.preferredLanguage;

  if (!preferredLanguage) {
    errors.push(`${path} is missing review.preferredLanguage`);
    continue;
  }

  for (const { name, code } of languages) {
    if (!isLabel(preferredLanguage[name])) {
      errors.push(
        `${path}: review.preferredLanguage is missing label "${name}" (language "${code}")`,
      );
    }
  }
}

// The switcher must resolve keys through the shared mapping instead of
// keeping a second, drifting table inside the component.
const switcherPath = "src/components/menu/GeneralSettings.tsx";
const switcherSource = readFileSync(join(webRoot, switcherPath), "utf8");

if (!switcherSource.includes("getLanguageMenuKey")) {
  errors.push(`${switcherPath} must use getLanguageMenuKey from languageUtil`);
}
if (switcherSource.includes("specialKeyMap")) {
  errors.push(`${switcherPath} must not define a local specialKeyMap`);
}

if (errors.length > 0) {
  for (const error of errors) console.error(`i18n:check-languages: ${error}`);
  process.exit(1);
}

const fallbackNote =
  fallbackLanguages.length > 0
    ? `; ${fallbackLanguages.length} languages use the English review.preferredLanguage fallback: ${fallbackLanguages.join(", ")}`
    : "";

console.log(
  `i18n:check-languages: ${languages.length} languages aligned (codes, menu keys, labels)${fallbackNote}`,
);
