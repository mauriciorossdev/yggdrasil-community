// The rules a theme of the catalog has to meet. A theme is data only: four colors and a corner style, in the file the
// Yggdrasil app exports (packages/app-desktop/src/main/themeLibrary.ts). Unknown fields are refused, so nothing rides
// along with the colors.

import { ID_RE, scanText } from "./package.mjs";

export const MAX_THEME_BYTES = 16 * 1024;
const COLORS = ["bg", "surface", "text", "accent"];
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const onlyKeys = (object, allowed) => Object.keys(object).filter((key) => !allowed.includes(key));

/**
 * @returns {{ problems: string[], theme: object|null }} `theme` is the parsed file when there are no problems.
 */
export function checkTheme(text, id) {
  const fail = (...problems) => ({ problems, theme: null });
  if (text.length > MAX_THEME_BYTES) return fail("theme.json is too big");
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return fail("theme.json is not JSON");
  }
  if (!file || typeof file !== "object" || file.kind !== "theme" || file.formatVersion !== 1) return fail("theme.json is not a theme file");

  const problems = [];
  const extra = onlyKeys(file, ["kind", "formatVersion", "id", "name", "version", "theme"]);
  if (extra.length > 0) problems.push(`theme.json has fields a theme does not have: ${extra.join(", ")}`);
  if (typeof file.id !== "string" || !ID_RE.test(file.id) || file.id !== id) problems.push("theme.json `id` does not match the folder");
  if (typeof file.name !== "string" || !file.name.trim() || file.name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(file.name)) {
    problems.push("theme.json needs a `name` of at most 60 characters");
  }
  if (!VERSION_RE.test(file.version ?? "")) problems.push("theme.json `version` must be like 1.0.0");

  const colors = file.theme && typeof file.theme === "object" ? file.theme : {};
  const unknown = onlyKeys(colors, [...COLORS, "paneCorners"]);
  if (unknown.length > 0) problems.push(`theme has fields a theme does not have: ${unknown.join(", ")}`);
  const bad = COLORS.filter((key) => !/^#[0-9a-f]{6}$/.test(colors[key] ?? ""));
  if (bad.length > 0) problems.push(`these colors must be #rrggbb in lowercase: ${bad.join(", ")}`);
  if (!["rounded", "square"].includes(colors.paneCorners)) problems.push("`paneCorners` must be rounded or square");
  if (bad.length === 0) {
    for (const surface of ["bg", "surface"]) {
      if (contrast(colors.text, colors[surface]) < 3) problems.push(`the text cannot be read on \`${surface}\``);
    }
  }
  for (const found of scanText("theme.json", text)) problems.push(`${found.path}:${found.line} mentions ${found.label}`);
  return { problems, theme: problems.length === 0 ? file : null };
}

/** The extra field a theme's meta.json needs: the file the app exports has no description. */
export function checkThemeMeta(meta) {
  const description = meta?.description;
  if (typeof description !== "string" || !description.trim() || description.length > 200) {
    return ["meta.json needs a `description` of at most 200 characters"];
  }
  return scanText("meta.json", description).map((found) => `${found.path} mentions ${found.label}`);
}
