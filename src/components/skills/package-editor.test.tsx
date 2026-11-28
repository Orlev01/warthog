import * as React from "react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { canPinEditorChrome, editorViewportInsets, PackageEditor } from "./package-editor";
import { makeSkillFile, parsePackage } from "../../domain/skills/package";

test("the editor follows the visible keyboard area even when the layout viewport stays tall", () => {
  assert.deepEqual(editorViewportInsets({ height: 344, offsetTop: 80, scale: 1 }, 844), {
    top: 80, height: 344, bottom: 420,
  });
  assert.deepEqual(editorViewportInsets({ height: 390, offsetTop: 0, scale: 1 }, 390), {
    top: 0, height: 390, bottom: 0,
  });
  assert.deepEqual(editorViewportInsets({ height: 844, offsetTop: 0, scale: 1 }, 844), {
    top: 0, height: 844, bottom: 0,
  }, "closing the keyboard restores the full viewport");
});

test("pinch zoom and unavailable viewport measurements retain the browser's native positioning", () => {
  assert.equal(editorViewportInsets({ height: 300, offsetTop: 100, scale: 2 }, 844), null);
  assert.equal(editorViewportInsets({ height: 0, offsetTop: 0, scale: 1 }, 844), null);
  assert.equal(editorViewportInsets(null, 844), null);
});

test("short screens and tall editor controls scroll normally instead of covering the editing area", () => {
  assert.equal(canPinEditorChrome(700, 100, 80), true);
  assert.equal(canPinEditorChrome(300, 90, 80), false, "short landscape or keyboard-open height");
  assert.equal(canPinEditorChrome(700, 300, 200), false, "long description and wrapped footer");
  assert.equal(canPinEditorChrome(700, 100, 80), true, "normal sticky layout can resume when room returns");
});

test("long package descriptions retain their full content and every action", () => {
  const description = "Compare accessible routes and keep every travel requirement visible. ".repeat(6).trim();
  const draft = {
    ...parsePackage([{ path: "SKILL.md", content: makeSkillFile("Travel", description, "Compare routes") }]),
    id: "travel-package", revision: 1, members: [],
  };
  const html = renderToStaticMarkup(<PackageEditor draft={draft} agents={[]} skills={[]}
    onClose={() => {}} onSaved={() => {}} onDuplicate={() => {}} />);
  assert.ok(html.includes(description));
  for (const label of ["Close editor", "Edit files", "Agent access", "Duplicate", "Download saved files", "Delete package", "Save changes"]) {
    assert.ok(html.includes(label), `${label} stays available`);
  }
});
