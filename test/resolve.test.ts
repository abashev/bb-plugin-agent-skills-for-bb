import { test } from "node:test";
import assert from "node:assert/strict";
import { applySkillChanges, defaultGlobal, defaultProject, resolveSkillSelections } from "../server/resolve.ts";
import { advanceCatalogState } from "../server/migrations.ts";
import { activeIds, bundledCatalog } from "./helpers.ts";

const catalog = bundledCatalog();
const all = catalog.skills.map(skill => skill.canonicalId).sort();

test("every bundled skill starts on", () => {
  const rows = resolveSkillSelections(catalog, defaultGlobal(), null);
  assert.deepEqual(activeIds(rows), all);
  assert.ok(rows.every(row => row.reason === "on-inherited"));
});

test("a dependency stays on while a chosen skill needs it", () => {
  const global = { ...defaultGlobal(), skills: { "planning-and-task-breakdown": "off" as const } };
  const row = resolveSkillSelections(catalog, global, null).find(item => item.canonicalId === "planning-and-task-breakdown");
  assert.equal(row?.active, true);
  assert.equal(row?.chosen, false);
  assert.equal(row?.reason, "on-required");
  assert.deepEqual(row?.neededBy, ["spec-driven-development"]);
});

test("turning a dependency off with cascade turns off every skill that needs it", () => {
  const skills = applySkillChanges(catalog, defaultGlobal(), null, [{ canonicalId: "test-driven-development", value: "off" }], true);
  assert.deepEqual(Object.keys(skills).sort(), [
    "code-review-and-quality", "debugging-and-error-recovery", "doubt-driven-development", "incremental-implementation",
    "security-and-hardening", "source-driven-development", "spec-driven-development", "test-driven-development",
  ]);
  assert.ok(Object.values(skills).every(value => value === "off"));
  const rows = resolveSkillSelections(catalog, { ...defaultGlobal(), skills }, null);
  assert.equal(rows.find(row => row.canonicalId === "test-driven-development")?.active, false);
});

test("a project follows the default until it switches to custom", () => {
  const global = { ...defaultGlobal(), skills: { "idea-refine": "off" as const } };
  const inherited = { ...defaultProject(), skills: { "idea-refine": "on" as const } };
  assert.equal(resolveSkillSelections(catalog, global, inherited).find(row => row.canonicalId === "idea-refine")?.active, false);
  const custom = { ...inherited, mode: "custom" as const };
  assert.equal(resolveSkillSelections(catalog, global, custom).find(row => row.canonicalId === "idea-refine")?.active, true);
  const off = { ...custom, enabled: false };
  assert.ok(resolveSkillSelections(catalog, global, off).every(row => !row.active && row.reason === "off-master"));
});

test("new upstream skills arrive off when the arrival policy says so", () => {
  const previous = advanceCatalogState({ previous: null, catalog: { ...catalog, skills: catalog.skills.filter(skill => skill.canonicalId !== "idea-refine") }, arrivalPolicy: { newSkills: "off" } });
  const next = advanceCatalogState({ previous, catalog, arrivalPolicy: { newSkills: "off" } });
  assert.deepEqual(Object.keys(next.arrivalChoices), ["idea-refine"]);
  const row = resolveSkillSelections(catalog, { ...defaultGlobal(), arrivalPolicy: { newSkills: "off" } }, null, next)
    .find(item => item.canonicalId === "idea-refine");
  assert.equal(row?.choiceSource, "arrival");
  assert.equal(row?.active, false);
  const following = advanceCatalogState({ previous, catalog, arrivalPolicy: { newSkills: "default" } });
  assert.deepEqual(following.arrivalChoices, {});
});
