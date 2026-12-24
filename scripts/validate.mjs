#!/usr/bin/env node
// Checks every folder under complementos/ and temas/. In a pull request it also checks who is changing what:
//   BASE_REF=origin/main PR_AUTHOR=<github user> MAINTAINERS=a,b node scripts/validate.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkMeta, checkPackage, ID_RE, parsePackage } from "../lib/package.mjs";
import { checkTheme, checkThemeMeta } from "../lib/theme.mjs";

const root = join(import.meta.dirname, "..");
const folder = join(root, "complementos");
const baseRef = process.env.BASE_REF;
const prAuthor = (process.env.PR_AUTHOR ?? "").toLowerCase();
const maintainers = (process.env.MAINTAINERS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const baseFile = (path) => {
  try {
    return git("show", `${baseRef}:${path}`);
  } catch {
    return null;
  }
};

const errors = [];

// The two kinds of item: what their folder holds, and where each one says its version.
const KINDS = [
  {
    folder: "complementos",
    file: "package.yggpkg.json",
    required: ["package.yggpkg.json", "meta.json", "README.md"],
    versionKey: "packageVersion",
    check(text, id) {
      let parsed;
      try {
        parsed = parsePackage(text);
      } catch (err) {
        return [err.message];
      }
      const problems = parsed.pkg.id === id ? [] : ["the package id does not match the folder name"];
      return [...problems, ...checkPackage(parsed).problems];
    },
  },
  {
    folder: "temas",
    file: "theme.json",
    required: ["theme.json", "meta.json"],
    versionKey: "version",
    check: (text, id) => checkTheme(text, id).problems,
    checkMeta: checkThemeMeta,
  },
];

for (const kind of KINDS) {
  const folder = join(root, kind.folder);
  const changed = new Set();
  if (baseRef) {
    for (const line of git("diff", "--name-only", `${baseRef}...HEAD`, "--", kind.folder).split("\n")) {
      const id = line.split("/")[1];
      if (id) changed.add(id);
    }
  }

  for (const id of existsSync(folder) ? readdirSync(folder) : []) {
    if (id.startsWith(".")) continue;
    const dir = join(folder, id);
    const fail = (message) => errors.push(`${kind.folder}/${id}: ${message}`);
    if (!ID_RE.test(id)) {
      fail("the folder name is not a valid id (lowercase letters, digits, hyphens)");
      continue;
    }
    for (const name of kind.required) if (!existsSync(join(dir, name))) fail(`${name} is missing`);
    if (!existsSync(join(dir, kind.file)) || !existsSync(join(dir, "meta.json"))) continue;

    let meta;
    try {
      meta = readJson(join(dir, "meta.json"));
    } catch {
      meta = null;
    }
    for (const problem of checkMeta(meta, id)) fail(problem);
    for (const problem of kind.checkMeta?.(meta) ?? []) fail(problem);

    const text = readFileSync(join(dir, kind.file), "utf8");
    const problems = kind.check(text, id);
    for (const problem of problems) fail(problem);

    if (problems.length === 0 && baseRef && changed.has(id)) {
      const before = baseFile(`${kind.folder}/${id}/meta.json`);
      if (before !== null) {
        // An existing item is changed by its author or by a maintainer, never by someone else.
        let owner = "";
        try {
          owner = String(JSON.parse(before).author ?? "").toLowerCase();
        } catch {}
        if (prAuthor && prAuthor !== owner && !maintainers.includes(prAuthor)) fail(`it belongs to ${owner}; only they or a maintainer can change it`);
        if (String(meta?.author ?? "").toLowerCase() !== owner && !maintainers.includes(prAuthor)) fail("the author of an existing item cannot change");
        const old = baseFile(`${kind.folder}/${id}/${kind.file}`);
        if (old !== null) {
          const oldVersion = JSON.parse(old)[kind.versionKey];
          if (old !== text && oldVersion === JSON.parse(text)[kind.versionKey]) fail(`${kind.file} changed but its version is still ${oldVersion}; raise it`);
        }
      } else if (prAuthor && String(meta?.author ?? "").toLowerCase() !== prAuthor && !maintainers.includes(prAuthor)) {
        fail(`meta.json author is ${meta?.author}, but the pull request is from ${prAuthor}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`The catalog has ${errors.length} problem(s):\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
console.log("The catalog is valid.");
