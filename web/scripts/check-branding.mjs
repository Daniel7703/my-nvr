#!/usr/bin/env node

/**
 * Audit user-visible branding.
 *
 * Locale files are parsed so internal translation keys are ignored. Static
 * entries are scanned as a whole, while UI components only match string
 * literals and JSX text so identifiers such as FrigateConfig are preserved.
 */

import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localeRoot = join(webRoot, "public", "locales");
const oldBrand = /\bFrigate\b/;

const staticFiles = [
  "index.html",
  "login.html",
  "public/phone-camera.html",
  "public/phone-camera.js",
  "site.webmanifest",
];

const uiFiles = [
  "src/components/ErrorBoundaries.tsx",
  "src/components/config-form/sections/BaseSection.tsx",
  "src/components/menu/GeneralSettings.tsx",
  "src/components/overlay/LogInfoDialog.tsx",
  "src/components/overlay/dialog/FrigatePlusDialog.tsx",
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(entryPath)));
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      files.push(entryPath);
    }
  }
  return files;
}

function collectJsonStrings(value, path, found) {
  if (typeof value === "string") {
    if (oldBrand.test(value)) {
      found.push({ path, value });
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectJsonStrings(item, `${path}[${index}]`, found),
    );
    return;
  }

  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectJsonStrings(child, `${path}.${key}`, found);
    }
  }
}

function findVisibleBrands(line) {
  const matches = [];
  const stringLiteral = /(['"`])([^'"`\n]*\bFrigate\b[^'"`\n]*)\1/g;
  const jsxText = />([^<>\n]*\bFrigate\b[^<>\n]*)</g;

  for (const pattern of [stringLiteral, jsxText]) {
    for (const match of line.matchAll(pattern)) {
      matches.push(match[0].trim());
    }
  }

  return matches;
}

function findWholeTextBrands(line) {
  return oldBrand.test(line) ? [line.trim()] : [];
}

function formatMatches(file, text, matcher) {
  const failures = [];
  text.split("\n").forEach((line, index) => {
    for (const match of matcher(line)) {
      failures.push(`${relative(webRoot, file)}:${index + 1}: ${match}`);
    }
  });
  return failures;
}

const failures = [];

for (const file of await walk(localeRoot)) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    failures.push(
      `${relative(webRoot, file)}: invalid JSON (${error.message})`,
    );
    continue;
  }

  const found = [];
  collectJsonStrings(parsed, "$", found);
  for (const entry of found) {
    failures.push(`${relative(webRoot, file)}: ${entry.path}: ${entry.value}`);
  }
}

for (const file of staticFiles) {
  const path = join(webRoot, file);
  failures.push(
    ...formatMatches(path, await readFile(path, "utf8"), findWholeTextBrands),
  );
}

for (const file of uiFiles) {
  const path = join(webRoot, file);
  failures.push(
    ...formatMatches(path, await readFile(path, "utf8"), findVisibleBrands),
  );
}

if (failures.length > 0) {
  console.error("Old brand found in user-visible text:");
  for (const failure of failures) {
    console.error(`  ${failure}`);
  }
  process.exit(1);
}

console.log("Branding check passed: no old brand in user-visible text.");
