import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

test("the iPhone app carries Orbit's release number", () => {
  const release = fs.readFileSync("chromium/ORBIT_RELEASE", "utf8").trim();
  const version = fs.readFileSync("ios/project.yml", "utf8").match(/MARKETING_VERSION: "([^"]+)"/)[1];
  assert.equal(version, `1.0.${release}`);
});
