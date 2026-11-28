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

for (const locale of ["en", "zh-CN"]) {
  const menuLanguage = readJson(`public/locales/${locale}/common.json`).menu
    ?.language;
  const preferredLanguage = readJson(
    `public/locales/${locale}/views/settings.json`,
  ).review?.preferredLanguage;

  if (!menuLanguage) {
    errors.push(
      `public/locales/${locale}/common.json is missing menu.language`,
    );
  }
  if (!preferredLanguage) {
    errors.push(
      `public/locales/${locale}/views/settings.json is missing review.preferredLanguage`,
    );
  }
  if (!menuLanguage || !preferredLanguage) continue;

  for (const { code, menuKey, name } of languages) {
    if (!(menuKey in menuLanguage)) {
      errors.push(
        `${locale}: menu.language is missing key "${menuKey}" (language "${code}")`,
      );
    }
    if (!(name in preferredLanguage)) {
      errors.push(
        `${locale}: review.preferredLanguage is missing label "${name}" (language "${code}")`,
      );
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`i18n:check-languages: ${error}`);
  process.exit(1);
}

console.log(
  `i18n:check-languages: ${languages.length} languages aligned (codes, menu keys, labels)`,
);
