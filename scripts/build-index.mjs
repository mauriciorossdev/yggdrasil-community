#!/usr/bin/env node
// Writes index.json from the folders under complementos/ and temas/. The app and the website read that file.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkPackage, parsePackage, sha256 } from "../lib/package.mjs";
import { checkTheme } from "../lib/theme.mjs";

const root = join(import.meta.dirname, "..");
const folder = join(root, "complementos");
const git = (...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

const items = [];
for (const id of (existsSync(folder) ? readdirSync(folder) : []).sort()) {
  const packagePath = join(folder, id, "package.yggpkg.json");
  if (id.startsWith(".") || !existsSync(packagePath)) continue;
  const text = readFileSync(packagePath);
  const parsed = parsePackage(text.toString("utf8"));
  const { permissions, views, warnings } = checkPackage(parsed);
  const meta = JSON.parse(readFileSync(join(folder, id, "meta.json"), "utf8"));
  items.push({
    id,
    kind: "complemento",
    name: parsed.pkg.name,
    version: parsed.pkg.packageVersion,
    description: parsed.pkg.description,
    author: meta.author,
    license: meta.license,
    tags: meta.tags ?? [],
    views,
    permissions,
    warnings,
    path: `complementos/${id}/package.yggpkg.json`,
    sha256: sha256(text),
    size: text.length,
    // The last commit that touched it: the app downloads this exact version, never a moving branch.
    commit: git("log", "-1", "--format=%H", "--", `complementos/${id}`),
    updatedAt: git("log", "-1", "--format=%cI", "--", `complementos/${id}`),
  });
}
const themes = join(root, "temas");
for (const id of (existsSync(themes) ? readdirSync(themes) : []).sort()) {
  const themePath = join(themes, id, "theme.json");
  if (id.startsWith(".") || !existsSync(themePath)) continue;
  const text = readFileSync(themePath);
  const { theme } = checkTheme(text.toString("utf8"), id);
  if (!theme) continue;
  const meta = JSON.parse(readFileSync(join(themes, id, "meta.json"), "utf8"));
  items.push({
    id,
    kind: "theme",
    name: theme.name,
    version: theme.version,
    description: meta.description,
    author: meta.author,
    license: meta.license,
    tags: meta.tags ?? [],
    // The colors travel in the index so a list can show them without downloading each theme.
    theme: theme.theme,
    path: `temas/${id}/theme.json`,
    sha256: sha256(text),
    size: text.length,
    commit: git("log", "-1", "--format=%H", "--", `temas/${id}`),
    updatedAt: git("log", "-1", "--format=%cI", "--", `temas/${id}`),
  });
}
writeFileSync(join(root, "index.json"), `${JSON.stringify({ version: 1, items }, null, 1)}\n`);
console.log(`index.json: ${items.length} item(s)`);
