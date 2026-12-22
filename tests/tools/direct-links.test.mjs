import assert from "node:assert/strict";
import { test } from "node:test";
import { compileDirectLinks, renderTable } from "../../tools/direct-links.mjs";

test("redirect rules become a table in the list's order", () => {
  const table = compileDirectLinks([
    { include: ["*://*.track.example/c/*", "*://go.example/r?*"], exclude: [], action: "redirect", param: "u" },
    { include: ["*://mail.example/link*"], exclude: [], action: "base64,redirect", param: "to", prepend_scheme: "https" },
    { include: ["*://click.example/L0/*"], exclude: [], action: "regex-path", param: "^/L0/([^/]+)/.*$" },
  ]);
  assert.deepEqual(table.rules.map((r) => [r.source, r.key, r.base64, r.scheme]), [
    ["kParameter", "u", false, ""],
    ["kParameter", "to", true, "https"],
    ["kSecondSegment", "", false, ""],
  ]);
  assert.deepEqual(table.patterns[0], { subdomains: true, host: "track.example", path: "/c/*", rule: 0 });
  assert.deepEqual(table.patterns.map((p) => p.rule), [0, 0, 1, 2]);
  assert.ok(renderTable(table).includes(String.raw`{"go.example", false, "/r\\?*", 0},`));
});

test("AMP rules and test pages are left out", () => {
  const table = compileDirectLinks([
    { include: ["*://www.google.com/amp/s/*"], pref: "brave.de_amp.enabled", action: "regex-path", param: "^/amp/s/(.*)$" },
    { include: ["https://dev-pages.brave.software/x?*"], exclude: [], action: "redirect", param: "brave_testing" },
  ]);
  assert.deepEqual(table, { rules: [], patterns: [] });
});

test("a rule the table cannot express stops the tool", () => {
  const include = ["*://a.example/*"];
  assert.throws(() => compileDirectLinks([{ include, action: "regex-path", param: "^/new/(.*)$" }]));
  assert.throws(() => compileDirectLinks([{ include, action: "redirect", param: "u", exclude: ["*://a.example/x"] }]));
  assert.throws(() => compileDirectLinks([{ include, action: "redirect", param: 'u"' }]));
  assert.throws(() => compileDirectLinks([{ include: ["*://*/x"], action: "redirect", param: "u" }]));
});
