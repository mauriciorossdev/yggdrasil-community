import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMeta, checkPackage, parsePackage, scanText, sha256 } from "../lib/package.mjs";

// Fake secrets are put together here so no real-looking key sits in the source.
const fakeAnthropicKey = ["sk", "ant", "a".repeat(24)].join("-");
const fakeUserPath = ["", "Users", "someone", "project"].join("/");

function build(files, overrides = {}) {
  const manifest = { id: "demo", name: "Demo", version: "1.0.0", views: ["tab"], permissions: [], ...overrides.manifest };
  const all = { "manifest.json": JSON.stringify(manifest), "index.html": "<h1>hi</h1>", ...files };
  return JSON.stringify({
    format: "ygg-package", version: 1, kind: "complemento", id: "demo", name: "Demo", packageVersion: "1.0.0", description: "", license: "MIT",
    files: Object.entries(all).map(([path, content]) => ({ path, sha256: sha256(Buffer.from(content)), data: Buffer.from(content).toString("base64") })),
    ...overrides.package,
  });
}
const check = (text) => checkPackage(parsePackage(text));

test("a clean package passes", () => {
  assert.deepEqual(check(build({})).problems, []);
});

test("rejects keys and personal paths, with file and line", () => {
  const { problems } = check(build({ "index.html": `x\n<script>const k = "${fakeAnthropicKey}"; // ${fakeUserPath}</script>` }));
  assert.ok(problems.some((p) => p.startsWith("index.html:2") && p.includes("Anthropic key")));
  assert.ok(problems.some((p) => p.includes("path of the author's computer")));
});

test("ignores placeholders", () => {
  assert.deepEqual(scanText("a.js", "const apiKey = 'your-api-key-goes-here';"), []);
});

for (const permission of ["panes", "fs", "fs:write", "gateway:chat.send"]) {
  test(`rejects a declared ${permission}`, () => {
    assert.ok(check(build({}, { manifest: { permissions: [permission] } })).problems.some((p) => p.includes(permission)));
  });
}

test("rejects code that uses a blocked API without declaring it", () => {
  assert.ok(check(build({ "index.html": "<script>ygg.panes.create({command:'sh'})</script>" })).problems.some((p) => p.includes("panes")));
  assert.ok(check(build({ "index.html": "<script>ygg.fs.read('.env')</script>" })).problems.some((p) => p.includes("fs")));
});

test("warns about network hosts and tools without rejecting", () => {
  const result = check(build({}, { manifest: { permissions: ["net:api.example.com"], tools: [{ name: "x" }] } }));
  assert.deepEqual(result.problems, []);
  assert.equal(result.warnings.length, 2);
});

test("rejects a manifest whose id differs from the package", () => {
  assert.ok(check(build({}, { manifest: { id: "other" } })).problems.some((p) => p.includes("id")));
});

test("parsePackage rejects what is not a package", () => {
  assert.throws(() => parsePackage("nope"), /not JSON/);
  assert.throws(() => parsePackage(build({}, { package: { format: "x" } })), /ygg-package/);
  assert.throws(() => parsePackage(build({}, { package: { kind: "team" } })), /only complementos/);
  assert.throws(() => parsePackage(build({}, { package: { id: "../x" } })), /invalid id/);
});

test("parsePackage rejects unsafe paths and damaged files", () => {
  for (const path of ["../evil.js", "/etc/passwd", "a\\b.js", ".env", "dir/.git/x", "node_modules/x.js", "C:/x.js"]) {
    const raw = JSON.parse(build({}));
    raw.files[0].path = path;
    assert.throws(() => parsePackage(JSON.stringify(raw)), /invalid path/, path);
  }
  const damaged = JSON.parse(build({}));
  damaged.files[0].data = Buffer.from("changed").toString("base64");
  assert.throws(() => parsePackage(JSON.stringify(damaged)), /hash/);
});

test("checkMeta needs a GitHub author, the MIT license and sane tags", () => {
  assert.deepEqual(checkMeta({ author: "someone", license: "MIT", tags: ["clock"] }, "demo"), []);
  assert.ok(checkMeta({ license: "MIT" }, "demo").length > 0);
  assert.ok(checkMeta({ author: "someone", license: "GPL" }, "demo").length > 0);
  assert.ok(checkMeta({ author: "someone", license: "MIT", tags: ["Bad Tag"] }, "demo").length > 0);
  assert.ok(checkMeta({ author: "someone", license: "MIT", id: "x" }, "demo").length > 0);
});
