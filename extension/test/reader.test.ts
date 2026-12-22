import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeReader } from "../src/shared/reader.ts";

test("reader view opens only when asked until the person changes that", () => {
  assert.deepEqual(sanitizeReader(undefined), { auto: false, except: [], theme: "auto", font: "sans", size: 19 });
});

test("reader settings are checked before use", () => {
  assert.deepEqual(sanitizeReader({ auto: "yes", except: ["News.Example.com", 5], theme: "pink", font: "comic", size: 400 }), { auto: false, except: ["news.example.com"], theme: "auto", font: "sans", size: 19 });
  assert.deepEqual(sanitizeReader({ auto: true, except: ["a.com"], theme: "sepia", font: "serif", size: 24 }), { auto: true, except: ["a.com"], theme: "sepia", font: "serif", size: 24 });
});
