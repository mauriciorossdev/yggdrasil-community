#!/usr/bin/env node
// Checks every folder under complementos/. In a pull request it also checks who is changing what:
//   BASE_REF=origin/main PR_AUTHOR=<github user> MAINTAINERS=a,b node scripts/validate.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkMeta, checkPackage, ID_RE, parsePackage } from "../lib/package.mjs";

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

const changed = new Set();
if (baseRef) {
  for (const line of git("diff", "--name-only", `${baseRef}...HEAD`, "--", "complementos").split("\n")) {
    const id = line.split("/")[1];
    if (id) changed.add(id);
  }
}

const errors = [];
const fail = (id, message) => errors.push(`${id}: ${message}`);

for (const id of existsSync(folder) ? readdirSync(folder) : []) {
  if (id.startsWith(".")) continue;
  const dir = join(folder, id);
  if (!ID_RE.test(id)) {
    fail(id, "the folder name is not a valid id (lowercase letters, digits, hyphens)");
    continue;
  }
  for (const name of ["package.yggpkg.json", "meta.json", "README.md"]) if (!existsSync(join(dir, name))) fail(id, `${name} is missing`);
  if (!existsSync(join(dir, "package.yggpkg.json")) || !existsSync(join(dir, "meta.json"))) continue;

  let meta;
  try {
    meta = readJson(join(dir, "meta.json"));
  } catch {
    meta = null;
  }
  for (const problem of checkMeta(meta, id)) fail(id, problem);

  let parsed;
  try {
    parsed = parsePackage(readFileSync(join(dir, "package.yggpkg.json"), "utf8"));
  } catch (err) {
    fail(id, err.message);
    continue;
  }
  if (parsed.pkg.id !== id) fail(id, "the package id does not match the folder name");
  for (const problem of checkPackage(parsed).problems) fail(id, problem);

  if (baseRef && changed.has(id)) {
    const before = baseFile(`complementos/${id}/meta.json`);
    if (before !== null) {
      // An existing complemento is changed by its author or by a maintainer, never by someone else.
      let owner = "";
      try {
        owner = String(JSON.parse(before).author ?? "").toLowerCase();
      } catch {}
      if (prAuthor && prAuthor !== owner && !maintainers.includes(prAuthor)) fail(id, `it belongs to ${owner}; only they or a maintainer can change it`);
      if (String(meta?.author ?? "").toLowerCase() !== owner && !maintainers.includes(prAuthor)) fail(id, "the author of an existing complemento cannot change");
      const oldPackage = baseFile(`complementos/${id}/package.yggpkg.json`);
      if (oldPackage !== null) {
        const oldVersion = JSON.parse(oldPackage).packageVersion;
        const unchanged = oldPackage === readFileSync(join(dir, "package.yggpkg.json"), "utf8");
        if (!unchanged && oldVersion === parsed.pkg.packageVersion) fail(id, `the package changed but its version is still ${oldVersion}; raise it`);
      }
    } else if (prAuthor && String(meta?.author ?? "").toLowerCase() !== prAuthor && !maintainers.includes(prAuthor)) {
      fail(id, `meta.json author is ${meta?.author}, but the pull request is from ${prAuthor}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`The catalog has ${errors.length} problem(s):\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
console.log("The catalog is valid.");
