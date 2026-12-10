import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasLine, resolveConflicts } from "../server/conflicts.ts";
import { defaultGlobal, defaultProject, resolveSkillSelections } from "../server/resolve.ts";
import type { ScanSnapshot } from "../shared/conflicts.ts";
import type { ProjectState } from "../shared/state.ts";
import { bundledCatalog } from "./helpers.ts";

const catalog = bundledCatalog();
const snapshot = (names: string[]): ScanSnapshot => ({
  generation: 3, scannedAt: "2026-01-01T00:00:00Z", freshness: "fresh", complete: true, affectedUnknownNames: [], errors: [],
  sources: names.map(name => ({ name, scope: "bb-plugin" as const, pluginId: "another-plugin", providerId: null, path: null,
    version: "1.0.0", active: true, selection: "unknown" as const, evidence: [] })),
});
const resolve = (project: ProjectState, names: string[]) => resolveConflicts({
  catalog, selections: resolveSkillSelections(catalog, defaultGlobal(), project), projectId: "p1", project,
  snapshot: snapshot(names), bbVersion: "test", probes: [],
});

test("without clashes every skill keeps its canonical name and the addendum is empty", () => {
  const result = resolve(defaultProject(), []);
  assert.ok(result.resolved.every(row => row.active && row.bbName === row.canonicalId && row.outcome === "canonical-selected"));
  assert.equal(result.addendum, "");
});

test("a same-name skill from another plugin wins by default; dependents get an internal alias", () => {
  const result = resolve(defaultProject(), ["test-driven-development"]);
  const tdd = result.resolved.find(row => row.canonicalId === "test-driven-development");
  assert.equal(tdd?.outcome, "alias-selected");
  assert.equal(tdd?.bbName, "addy-osmani-test-driven-development");
  assert.equal(tdd?.conflict.reason, "Internal dependency alias");
  assert.deepEqual([...(tdd?.conflict.internalDependencyFor ?? [])].sort(),
    ["debugging-and-error-recovery", "incremental-implementation", "spec-driven-development"]);
  assert.ok(result.addendum.includes(aliasLine("test-driven-development", "addy-osmani-test-driven-development")));
  assert.match(result.addendum, /Internal plumbing/u);
});

test("a leaf skill that clashes yields unless the project keeps both", () => {
  const unresolved = resolve(defaultProject(), ["idea-refine"]);
  const yielded = unresolved.resolved.find(row => row.canonicalId === "idea-refine");
  assert.equal(yielded?.active, false);
  assert.equal(yielded?.outcome, "yielded");
  assert.match(unresolved.addendum, /Unavailable Addy Osmani skills: idea-refine\./u);

  const both = resolve({ ...defaultProject(), conflicts: { "idea-refine": "both" } }, ["idea-refine"]);
  const alias = both.resolved.find(row => row.canonicalId === "idea-refine");
  assert.equal(alias?.outcome, "alias-selected");
  assert.equal(alias?.bbName, "addy-osmani-idea-refine");
  assert.ok(both.addendum.includes(aliasLine("idea-refine", "addy-osmani-idea-refine")));

  const theirs = resolve({ ...defaultProject(), conflicts: { "idea-refine": "theirs" } }, ["idea-refine"]);
  assert.equal(theirs.resolved.find(row => row.canonicalId === "idea-refine")?.active, false);
});
