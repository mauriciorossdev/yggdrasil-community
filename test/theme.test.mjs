import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTheme, checkThemeMeta } from "../lib/theme.mjs";

const colors = { bg: "#fff0f5", surface: "#ffffff", text: "#4a2a3a", accent: "#d6336c", paneCorners: "rounded" };
const file = (over = {}, theme = {}) =>
  JSON.stringify({ kind: "theme", formatVersion: 1, id: "demo", name: "Demo", version: "1.0.0", theme: { ...colors, ...theme }, ...over });
const problems = (text) => checkTheme(text, "demo").problems;

test("a clean theme passes", () => {
  assert.deepEqual(problems(file()), []);
});

test("refuses anything that is not only a theme", () => {
  assert.ok(problems(file({ script: "x" })).some((p) => p.includes("script")));
  assert.ok(problems(file({}, { css: "url(x)" })).some((p) => p.includes("css")));
  assert.ok(problems(file({}, { bg: "red; }" })).some((p) => p.includes("bg")));
  assert.ok(problems(file({ kind: "complemento" })).length > 0);
  assert.ok(problems(file({ id: "other" })).some((p) => p.includes("folder")));
  assert.ok(problems(file({ version: "1" })).some((p) => p.includes("version")));
});

test("refuses text nobody can read", () => {
  assert.ok(problems(file({}, { text: "#fff0f6" })).some((p) => p.includes("cannot be read")));
});

test("needs a description without personal data", () => {
  assert.ok(checkThemeMeta({}).length > 0);
  assert.deepEqual(checkThemeMeta({ description: "Pink" }), []);
  assert.ok(checkThemeMeta({ description: ["", "Users", "someone", "x"].join("/") }).length > 0);
});
