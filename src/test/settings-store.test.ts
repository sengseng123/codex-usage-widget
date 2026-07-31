import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../main/settings-store.js";

test("sanitizes theme color and clamps background opacity", () => {
  const valid = sanitizeSettings({
    themeColor: "#c080ff",
    surfaceOpacity: 0.62
  });
  assert.equal(valid.themeColor, "#C080FF");
  assert.equal(valid.surfaceOpacity, 0.62);

  const tooTransparent = sanitizeSettings({ surfaceOpacity: 0.1 });
  assert.equal(tooTransparent.surfaceOpacity, 0.55);

  const invalid = sanitizeSettings({
    themeColor: "javascript:alert(1)",
    surfaceOpacity: Number.NaN
  });
  assert.equal(invalid.themeColor, DEFAULT_SETTINGS.themeColor);
  assert.equal(invalid.surfaceOpacity, DEFAULT_SETTINGS.surfaceOpacity);
});
