import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffLocks, generate, parsePhases, renameSkill } from "../scripts/lib/generate.ts";

const COMMIT = "a".repeat(40);
const skill = (name: string, description: string, body: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name.toUpperCase()}\n\n${body}\n`;

async function fixture(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "agent-skills-fixture-"));
  const base: Record<string, string> = {
    "LICENSE": "MIT License\n",
    ".claude-plugin/plugin.json": JSON.stringify({ version: "1.2.3" }),
    "README.md": "## All skills\n\n### Define - Clarify\n\n| [alpha](skills/alpha/SKILL.md) | x |\n\n### Build - Code\n\n| [beta](skills/beta/SKILL.md) | y |\n",
    ...files,
  };
  for (const [path, content] of Object.entries(base)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
}

const edges = [{ from: "alpha", to: ["beta"], kind: "hard" as const, match: "Follow `beta`" }];

test("generates canonical and alias copies, phases, dependencies and a lock", async () => {
  const dir = await fixture({
    "skills/alpha/SKILL.md": skill("alpha", "Alpha does things.", "Follow `beta` for the plan. Run `git status` first."),
    "skills/alpha/scripts/run.sh": "#!/usr/bin/env bash\necho hi\n",
    "skills/beta/SKILL.md": skill("beta", "Beta plans.", "See `alpha` when unsure."),
    "skills/gamma/SKILL.md": skill("gamma", "x".repeat(1100), "Too long."),
  });
  try {
    await chmod(join(dir, "skills/alpha/scripts/run.sh"), 0o755);
    const result = await generate({ upstreamDir: dir, commit: COMMIT, committedAt: "2026-01-01T00:00:00Z", edges, curated: {} });
    const ids = result.catalog.skills.map(item => item.canonicalId);
    assert.deepEqual(ids, ["alpha", "beta"]);
    assert.match(result.reviewReasons.join("\n"), /Skipped skills\/gamma: description/u);

    const alpha = result.catalog.skills[0];
    assert.equal(alpha.bucket, "define");
    assert.equal(alpha.aliasName, "addy-osmani-alpha");
    assert.equal(alpha.displayName, "ALPHA");
    assert.equal(alpha.hasScripts, true);
    assert.deepEqual(alpha.dependsOn.map(edge => `${edge.canonicalId}:${edge.kind}`), ["beta:hard"]);
    assert.ok(alpha.prereqs.some(item => item.kind === "command" && item.name === "git" && item.when === "conditional"));
    const beta = result.catalog.skills[1];
    assert.equal(beta.bucket, "build");
    assert.deepEqual(beta.requiredBy, ["alpha"]);
    assert.deepEqual(beta.dependsOn.map(edge => `${edge.canonicalId}:${edge.kind}`), ["alpha:recommendation"]);

    const aliasSkill = result.files.get("skills/addy-osmani-alpha/SKILL.md")?.content.toString("utf8") ?? "";
    assert.ok(aliasSkill.startsWith("---\nname: addy-osmani-alpha\ndescription: Alpha does things.\n---"));
    assert.equal(aliasSkill.replace("addy-osmani-alpha", "alpha"), result.files.get("skills/alpha/SKILL.md")?.content.toString("utf8"));
    assert.equal(result.files.get("skills/addy-osmani-alpha/scripts/run.sh")?.mode, 0o755);
    assert.ok(result.files.has("LICENSE"));
    assert.equal(result.lock.upstreamVersion, "1.2.3");
    assert.deepEqual(Object.keys(result.lock.skills), ["alpha", "beta"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("flags lost dependency evidence, changed helper code and removed skills", async () => {
  const before = await fixture({
    "skills/alpha/SKILL.md": skill("alpha", "Alpha.", "Follow `beta` for the plan."),
    "skills/alpha/scripts/run.sh": "echo one\n",
    "skills/beta/SKILL.md": skill("beta", "Beta.", "Plain."),
  });
  const after = await fixture({
    "skills/alpha/SKILL.md": skill("alpha", "Alpha.", "Maybe look at `beta`."),
    "skills/alpha/scripts/run.sh": "echo two\n",
    "skills/beta/SKILL.md": skill("beta", "Beta.", "Plain."),
  });
  const removed = await fixture({ "skills/beta/SKILL.md": skill("beta", "Beta.", "Plain.") });
  try {
    const first = await generate({ upstreamDir: before, commit: COMMIT, committedAt: "2026-01-01T00:00:00Z", edges, curated: {} });
    assert.deepEqual(first.reviewReasons, []);
    const second = await generate({ upstreamDir: after, commit: "b".repeat(40), committedAt: "2026-01-02T00:00:00Z", edges, curated: {} });
    assert.match(second.reviewReasons.join("\n"), /alpha → beta \(hard\) lost its evidence/u);
    assert.deepEqual(second.catalog.skills[0].dependsOn.map(edge => edge.kind), ["recommendation"]);
    const diff = diffLocks(first.lock, second.lock);
    assert.deepEqual(diff.changed, ["alpha"]);
    assert.deepEqual(diff.helperChanges, ["skills/alpha/scripts/run.sh"]);
    const third = await generate({ upstreamDir: removed, commit: "c".repeat(40), committedAt: "2026-01-03T00:00:00Z", edges: [], curated: {} });
    assert.deepEqual(diffLocks(first.lock, third.lock).removed, ["alpha"]);
  } finally {
    for (const dir of [before, after, removed]) await rm(dir, { recursive: true, force: true });
  }
});

test("renames only the frontmatter name line", () => {
  const text = "---\nname: alpha\ndescription: \"alpha: name: alpha\"\n---\nname: alpha\n";
  assert.equal(renameSkill(text, "alpha", "addy-osmani-alpha"), "---\nname: addy-osmani-alpha\ndescription: \"alpha: name: alpha\"\n---\nname: alpha\n");
  assert.throws(() => renameSkill("no frontmatter", "alpha", "x"));
});

test("reads lifecycle phases from README headings", () => {
  const phases = parsePhases("### Meta - x\n| [a](skills/a/SKILL.md) |\n### Ship - y\n| [b](skills/b/SKILL.md) |\n## Agent Personas\n| [c](skills/c/SKILL.md) |\n");
  assert.deepEqual([...phases], [["a", "meta"], ["b", "ship"]]);
});
