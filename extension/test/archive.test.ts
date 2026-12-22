import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveAddress } from "../src/shared/archive.ts";

test("a saved copy is looked up by the whole address, without the part after #", () => {
  assert.equal(archiveAddress("https://example.com/a?b=1#c"), "https://web.archive.org/web/https://example.com/a?b=1");
  assert.equal(archiveAddress("http://user:secret@news.example.org/old"), "https://web.archive.org/web/http://news.example.org/old");
});

test("pages the archive cannot have are never offered", () => {
  for (const address of [undefined, "", "not an address", "file:///C:/a.html", "chrome://settings/", "http://localhost:3000/x", "http://router/", "http://192.168.1.1/x", "http://[::1]/", "https://wiki.corp/", "https://app.dev.local/", "https://web.archive.org/web/2020/https://a.com/"]) {
    assert.equal(archiveAddress(address), null, String(address));
  }
});
