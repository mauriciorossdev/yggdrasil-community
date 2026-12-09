// The rules a package of the catalog has to meet. They mirror the ones the Yggdrasil app applies when it exports and
// installs a complemento (packages/app-desktop/src/main/complementoPackage.ts): the app checks again on the user's
// computer, but this is the gate for what enters the catalog. If you change a rule here, change it there too.

import { createHash } from "node:crypto";

export const ID_RE = /^[a-z0-9][a-z0-9-_]{0,63}$/;
export const MAX_FILES = 100;
export const MAX_BYTES = 5 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** What the catalog does not accept: reading or writing project files, running commands, calling any gateway method. */
const BLOCKED_PERMISSION_RE = /^(fs(:write)?|panes|gateway:)/;

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

const START = String.raw`(?<![A-Za-z0-9_])`;
const SECRET_SHAPES = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Anthropic key", new RegExp(START + "sk-ant-[A-Za-z0-9_-]{16,}")],
  ["API key", new RegExp(START + "sk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}")],
  ["GitHub token", new RegExp(START + "(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})")],
  ["AWS key", new RegExp(START + "AKIA[0-9A-Z]{16}")],
  ["Slack token", new RegExp(START + "xox[abp]-[A-Za-z0-9-]{10,}")],
  ["Google key", new RegExp(START + "AIza[0-9A-Za-z_-]{30,}")],
  ["npm token", new RegExp(START + "npm_[A-Za-z0-9]{36}")],
  ["key in a variable", /\b(?:api[_-]?key|secret|token|password|passwd)\w*["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i],
  ["password in an address", /[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'\\]+:[^\s@/"'\\[\]]{6,}@/i],
];
const PLACEHOLDER = /your|example|change[-_]?me|placeholder|replace|xxx|\.\.\.|<[^>]+>|\$\{/i;
const PERSONAL_SHAPES = [
  ["a path of the author's computer", /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+\/|[A-Za-z]:\\+Users\\+[A-Za-z0-9._-]+/],
  ["a private network address", /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/],
  ["a private host", /\b[A-Za-z0-9-]+(?:\.local|\.lan|\.internal|\.ts\.net|\.up\.railway\.app)\b/],
];

/** The text of a file, or null when it is binary. */
export function asText(buffer) {
  if (buffer.includes(0)) return null;
  const text = buffer.toString("utf8");
  return Buffer.from(text, "utf8").equals(buffer) ? text : null;
}

/** Where a text file mentions a key, a path of someone's computer or a private address. */
export function scanText(path, text) {
  const found = [];
  text.split("\n").forEach((line, i) => {
    for (const [label, re] of SECRET_SHAPES) {
      const m = re.exec(line);
      if (m && !PLACEHOLDER.test(m[0])) found.push({ path, line: i + 1, label });
    }
    for (const [label, re] of PERSONAL_SHAPES) if (re.test(line)) found.push({ path, line: i + 1, label });
  });
  return found;
}

/** The permissions a line of code needs, by its ygg.* calls. */
function permissionsUsedIn(line) {
  const found = [];
  if (/ygg\.fs\.(list|read)\s*\(/.test(line) || line.includes("fs.changed")) found.push("fs");
  if (/ygg\.fs\.(write|mkdir)\s*\(/.test(line)) found.push("fs:write");
  if (/ygg\.panes\.\w+\s*\(/.test(line)) found.push("panes");
  for (const m of line.matchAll(/ygg\.gateway\.call\(\s*["'`]([A-Za-z0-9_.-]+)["'`]/g)) found.push(`gateway:${m[1]}`);
  return found;
}

/**
 * Parses and validates the text of a package.
 * @returns {{ pkg: object, files: Array<{path: string, buffer: Buffer}> }}
 */
export function parsePackage(text) {
  const bad = (why) => new Error(`not a valid package: ${why}`);
  if (text.length > Math.ceil(MAX_BYTES * 1.4) + 64 * 1024) throw bad("too big");
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw bad("not JSON");
  }
  if (!raw || typeof raw !== "object" || raw.format !== "ygg-package") throw bad("format must be ygg-package");
  if (raw.version !== 1) throw bad("unsupported version");
  if (raw.kind !== "complemento") throw bad("only complementos are accepted for now");
  if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) throw bad("invalid id");
  if (!Array.isArray(raw.files) || raw.files.length === 0 || raw.files.length > MAX_FILES) throw bad("invalid list of files");

  const seen = new Set();
  let total = 0;
  const files = raw.files.map((f) => {
    const path = String(f?.path ?? "");
    const data = String(f?.data ?? "");
    const segments = path.split("/");
    const unsafe =
      !path || path.startsWith("/") || path.includes("\\") || path.includes("\0") || /^[A-Za-z]:/.test(path) ||
      segments.some((s) => s === "" || s === "." || s === ".." || s.startsWith(".") || s === "node_modules");
    if (unsafe || seen.has(path.toLowerCase())) throw bad(`invalid path (${path})`);
    seen.add(path.toLowerCase());
    if (!BASE64.test(data)) throw bad(`invalid content (${path})`);
    const buffer = Buffer.from(data, "base64");
    total += buffer.length;
    if (total > MAX_BYTES) throw bad("too big");
    if (sha256(buffer) !== f?.sha256) throw bad(`${path} does not match its hash`);
    return { path, buffer };
  });
  return { pkg: raw, files };
}

/**
 * What stops a package from entering the catalog, and what only deserves a warning in its review.
 * @returns {{ problems: string[], warnings: string[], permissions: string[], views: string[], manifest: object|null }}
 */
export function checkPackage({ pkg, files }) {
  const problems = [];
  const warnings = [];
  const manifestFile = files.find((f) => f.path === "manifest.json");
  let manifest = null;
  try {
    manifest = JSON.parse(manifestFile?.buffer.toString("utf8") ?? "");
  } catch {
    return { problems: ["manifest.json is missing or is not JSON"], warnings, permissions: [], views: [], manifest };
  }
  if (manifest.id !== pkg.id) problems.push("the manifest id does not match the package id");
  if (!manifest.name || typeof manifest.name !== "string") problems.push("the manifest has no name");
  const views = Array.isArray(manifest.views) ? manifest.views.filter((v) => typeof v === "string") : [];
  if (views.length === 0) problems.push("the manifest has no views");
  const entry = typeof manifest.entry === "string" && manifest.entry ? manifest.entry : "index.html";
  if (!files.some((f) => f.path === entry)) problems.push(`the entry file ${entry} is missing`);

  const declared = Array.isArray(manifest.permissions) ? manifest.permissions.filter((p) => typeof p === "string") : [];
  const used = new Set(declared);
  for (const f of files) {
    if (!/\.(m?js|html?)$/i.test(f.path)) continue;
    const text = asText(f.buffer);
    if (text === null) continue;
    for (const line of text.split("\n")) for (const p of permissionsUsedIn(line)) used.add(p);
    if (/ygg\.net\.fetch\s*\(/.test(text)) used.add("net");
  }
  const blocked = [...used].filter((p) => BLOCKED_PERMISSION_RE.test(p));
  if (blocked.length > 0) problems.push(`uses permissions the catalog does not accept: ${blocked.join(", ")}`);
  const nets = declared.filter((p) => p === "net" || p.startsWith("net:"));
  if (nets.length > 0) warnings.push(`connects to: ${nets.map((n) => n.replace(/^net:?/, "") || "any address").join(", ")}`);
  if (used.has("microphone")) warnings.push("can use the microphone");
  if (Array.isArray(manifest.tools) && manifest.tools.length > 0) warnings.push("offers tools to the agents of the terminal");

  for (const f of files) {
    const text = asText(f.buffer);
    if (text === null) continue;
    for (const found of scanText(f.path, text)) problems.push(`${found.path}:${found.line} mentions ${found.label}`);
  }
  return { problems, warnings, permissions: declared, views, manifest };
}

/** The meta.json that sits next to a package. */
export function checkMeta(meta, id) {
  const problems = [];
  if (!meta || typeof meta !== "object") return ["meta.json is missing or is not JSON"];
  if (typeof meta.author !== "string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(meta.author)) problems.push("meta.json needs `author`: your GitHub user name");
  if (meta.license !== "MIT") problems.push("meta.json `license` must be \"MIT\"");
  if (meta.tags !== undefined && (!Array.isArray(meta.tags) || meta.tags.length > 8 || meta.tags.some((t) => typeof t !== "string" || !/^[a-z0-9-]{1,24}$/.test(t)))) {
    problems.push("meta.json `tags` is a list of at most 8 words in lowercase letters, digits and hyphens");
  }
  if (meta.id !== undefined && meta.id !== id) problems.push("meta.json `id` does not match the folder");
  return problems;
}
