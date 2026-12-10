import { test } from "node:test";
import assert from "node:assert/strict";
import type { BbPluginApi, PluginAgentConfiguration, PluginAgentConfigurationContext } from "@get-bb/plugin-sdk";
import { startBackend } from "../server/backend.ts";
import { mirrorConfig } from "../mirror.config.ts";
import { ROOT, bundledCatalog } from "./helpers.ts";

type Handler = (input: unknown) => Promise<any>;
type Cli = { run(argv: string[], context?: { projectId?: string }): Promise<{ exitCode: number; stdout?: string; stderr?: string }> };

function fakeBb() {
  const kv = new Map<string, unknown>();
  const disposers: (() => unknown)[] = [];
  const captured: { configure?: (ctx: PluginAgentConfigurationContext) => PluginAgentConfiguration; handlers?: Record<string, Handler>; cli?: Cli } = {};
  const bb = {
    storage: { kv: {
      get: async (key: string) => structuredClone(kv.get(key)),
      set: async (key: string, value: unknown) => { kv.set(key, structuredClone(value)); },
      list: async (prefix: string) => [...kv.keys()].filter(key => key.startsWith(prefix)),
      delete: async (key: string) => { kv.delete(key); },
    } },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    settings: { define: () => ({ get: async () => ({ humanFacingThreadsOnly: true }), onChange: () => () => {} }) },
    agents: { configure: (provider: typeof captured.configure) => { captured.configure = provider; } },
    realtime: { publish() {} },
    sdk: { projects: { list: async () => [{ id: "p1", name: "Project one" }] }, subscribe: () => () => {} },
    server: {},
    rpc: { register: (_contract: unknown, handlers: Record<string, Handler>) => { captured.handlers = handlers; } },
    cli: { register: (registration: Cli) => { captured.cli = registration; } },
    background: { schedule() {} },
    onDispose: (dispose: () => unknown) => { disposers.push(dispose); },
  };
  return { bb: bb as unknown as BbPluginApi, captured, dispose: async () => { for (const dispose of disposers) await dispose(); } };
}

const context = (projectId: string, parentThreadId: string | null = null) => ({
  project: { id: projectId }, provider: { id: "claude-code" }, thread: { parentThreadId }, origin: { kind: null, pluginId: null },
}) as unknown as PluginAgentConfigurationContext;

test("delivers every skill to a new top-level thread, honors project choices and the CLI", async () => {
  const { bb, captured, dispose } = fakeBb();
  try {
    await startBackend(bb, {
      root: ROOT, startupDelayMs: null, bbVersion: "test", prerequisites: {},
      discoverConflicts: async () => ({ sources: [], errors: [], affectedUnknownNames: [] }),
      fetch: (async () => { throw new Error("offline"); }) as unknown as typeof fetch,
    });
    const handlers = captured.handlers!;
    await handlers.addy_osmani_conflicts({ projectId: "p1", refresh: true });

    const delivered = captured.configure!(context("p1"));
    const all = bundledCatalog().skills.map(skill => skill.canonicalId).sort();
    assert.deepEqual([...delivered.skills].sort(), all);
    assert.ok(delivered.instructions?.startsWith(mirrorConfig.upstream.attribution));
    assert.match(delivered.instructions ?? "", /without the `bb-global-skills:` namespace/u);
    assert.deepEqual(captured.configure!(context("p1", "thr_parent")).skills, [], "spawned threads get nothing by default");

    await handlers.addy_osmani_set_skills({ scope: { kind: "project", projectId: "p1" }, changes: [{ canonicalId: "idea-refine", value: "off" }], cascade: false });
    const project = captured.configure!(context("p1"));
    assert.equal(project.skills.length, all.length - 1);
    assert.ok(!project.skills.includes("idea-refine"));
    assert.equal(captured.configure!(context("p2")).skills.length, all.length, "other projects keep the default");

    await handlers.addy_osmani_set_master({ scope: { kind: "global" }, enabled: false });
    assert.deepEqual(captured.configure!(context("p2")).skills, []);
    assert.equal(captured.configure!(context("p1")).skills.length, all.length - 1, "a custom project keeps its own switch");

    const state = await handlers.addy_osmani_state({ scope: { kind: "global" } });
    assert.deepEqual(state.newSkillIds, []);
    assert.equal(state.projects[0].mode, "custom");

    const list = await captured.cli!.run(["list", "--project", "p1", "--json"]);
    assert.equal(list.exitCode, 0);
    const rows = JSON.parse(list.stdout ?? "[]") as { canonicalId: string; active: boolean }[];
    assert.equal(rows.find(row => row.canonicalId === "idea-refine")?.active, false);
    const help = await captured.cli!.run(["--help"]);
    assert.match(help.stdout ?? "", /bb agent-skills-for-bb conflicts/u);
  } finally { await dispose(); }
});
