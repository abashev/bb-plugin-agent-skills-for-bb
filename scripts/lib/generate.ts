/**
 * Builds the bundle (canonical + alias skill copies), the catalog and the lock from an upstream
 * checkout. Pure apart from reading the checkout; callers decide what to write.
 */
import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { parseDocument } from "yaml";
import { mirrorConfig } from "../../mirror.config.ts";
import {
  aliasNameFor, bbNameSchema, catalogSchema, defaultEnabledFor, mirrorLockSchema,
  type Bucket, type Catalog, type CatalogSkill, type MirrorLock, type Prerequisite, type SkillDependency, type SourceAnchor,
} from "../../shared/catalog.ts";

export interface BundleFile { content: Buffer; mode: number }
export interface ReviewedEdge { from: string; to: readonly string[]; kind: "hard" | "conditional-hard"; match: string }
export interface CuratedPrerequisite { kind: "command" | "capability"; name: string; when: "always" | "conditional" }
export interface GenerateOptions {
  upstreamDir: string;
  commit: string;
  committedAt: string;
  edges?: readonly ReviewedEdge[];
  curated?: Readonly<Record<string, readonly CuratedPrerequisite[]>>;
  excludeSkills?: readonly string[];
}
export interface GenerateResult {
  /** Bundle files keyed by path relative to `paths.bundleRoot`. */
  files: Map<string, BundleFile>;
  catalog: Catalog;
  lock: MirrorLock;
  /** Findings that stop automatic publication; the sync opens a review instead. */
  reviewReasons: string[];
  /** Informational notes for the summary. */
  notes: string[];
}

const SKILLS_DIR = mirrorConfig.upstream.skillsDir;
const MAX_EVIDENCE = 3;
const MAX_EVIDENCE_TEXT = 400;

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

async function walk(root: string, prefix = ""): Promise<{ path: string; mode: number }[]> {
  const out: { path: string; mode: number }[] = [];
  const entries = (await readdir(join(root, prefix), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const info = await lstat(join(root, rel));
    if (info.isSymbolicLink()) throw new Error(`Symbolic link in upstream skill: ${rel}`);
    if (info.isDirectory()) out.push(...await walk(root, rel));
    else if (info.isFile()) out.push({ path: rel, mode: info.mode & 0o111 ? 0o755 : 0o644 });
  }
  return out;
}

const FRONTMATTER = /^(﻿?---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/u;

export function parseFrontmatter(text: string): Record<string, unknown> {
  const block = FRONTMATTER.exec(text)?.[2];
  if (block === undefined) throw new Error("missing frontmatter");
  const document = parseDocument(block, { uniqueKeys: true });
  if (document.errors.length) throw new Error(`invalid frontmatter: ${document.errors[0]?.message}`);
  const value = document.toJS({ maxAliasCount: 0 });
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("frontmatter is not a mapping");
  return value as Record<string, unknown>;
}

/** Rewrites only the frontmatter `name:` line; everything else stays byte-identical. */
export function renameSkill(text: string, from: string, to: string): string {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new Error("missing frontmatter");
  const [whole, open, block, close] = match;
  const pattern = new RegExp(`^name:[ \\t]*["']?${from}["']?[ \\t]*$`, "mu");
  const lines = block.split(/\r?\n/u).filter(line => pattern.test(line));
  if (lines.length !== 1) throw new Error(`expected exactly one name: ${from} line`);
  const renamed = block.replace(pattern, `name: ${to}`);
  return `${open}${renamed}${close}${text.slice(whole.length)}`;
}

/** README phase headings ("### Define - …") followed by tables linking skills/<id>/SKILL.md. */
export function parsePhases(readme: string): Map<string, Bucket> {
  const phases = new Map<string, Bucket>();
  const known = new Set<string>(mirrorConfig.buckets.order);
  let current: Bucket | null = null;
  for (const line of readme.split(/\r?\n/u)) {
    const heading = /^#{2,4}\s+([A-Za-z]+)\b/u.exec(line);
    if (heading) {
      const id = heading[1].toLowerCase();
      current = known.has(id) && id !== mirrorConfig.buckets.fallback ? id as Bucket : null;
      continue;
    }
    if (!current) continue;
    for (const link of line.matchAll(/\]\((?:\.\/)?skills\/([a-z0-9-]+)\/SKILL\.md\)/gu)) {
      if (!phases.has(link[1])) phases.set(link[1], current);
    }
  }
  return phases;
}

function classify(path: string): "code" | "doc" | "metadata" | "support" | "unknown" {
  const policy = mirrorConfig.release.helperPolicy;
  const name = path.split("/").at(-1) ?? path;
  const extension = extname(name).toLowerCase();
  if ((policy.supportFiles as readonly string[]).includes(name)) return "support";
  if ((policy.codeExtensions as readonly string[]).includes(extension)) return "code";
  if ((policy.documentationExtensions as readonly string[]).includes(extension)) return "doc";
  if ((policy.metadataExtensions as readonly string[]).includes(extension)) return "metadata";
  if ((policy.supportExtensions as readonly string[]).includes(extension)) return "support";
  return "unknown";
}
export const isHelperCode = (path: string) => classify(path) === "code";

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const mentions = (line: string, id: string) => new RegExp(`(?<![a-z0-9-])${escapeRegExp(id)}(?![a-z0-9-])`, "u").test(line);
const anchor = (path: string, index: number, text: string): SourceAnchor => ({
  path, line: index + 1, text: text.length > MAX_EVIDENCE_TEXT ? `${text.slice(0, MAX_EVIDENCE_TEXT - 1)}…` : text,
});

export function detectCommands(texts: readonly string[]): string[] {
  const found = new Set<string>();
  for (const [name, source] of Object.entries(mirrorConfig.prerequisites.commandMatchers)) {
    const pattern = new RegExp(source, "mu");
    if (texts.some(text => pattern.test(text))) found.add(name);
  }
  return [...found].sort();
}

export async function generate(options: GenerateOptions): Promise<GenerateResult> {
  const { upstreamDir, commit, committedAt } = options;
  const edges = options.edges ?? mirrorConfig.dependencies.reviewedEdges;
  const curated: Readonly<Record<string, readonly CuratedPrerequisite[]>> = options.curated ?? mirrorConfig.prerequisites.curated;
  const exclude = new Set(options.excludeSkills ?? mirrorConfig.selection.excludeSkills);
  const reviewReasons: string[] = [];
  const notes: string[] = [];
  const files = new Map<string, BundleFile>();

  const metadata = JSON.parse(await readFile(join(upstreamDir, mirrorConfig.upstream.metadataPath), "utf8")) as { version?: unknown };
  const version = typeof metadata.version === "string" ? metadata.version : "unknown";
  let phases = new Map<string, Bucket>();
  try { phases = parsePhases(await readFile(join(upstreamDir, mirrorConfig.upstream.readmePath), "utf8")); }
  catch { notes.push("Upstream README is missing; every skill is grouped under Other."); }

  for (const support of mirrorConfig.selection.supportFiles) {
    const content = await readFile(join(upstreamDir, support));
    files.set(support, { content, mode: 0o644 });
  }

  interface Loaded { id: string; text: string; frontmatter: Record<string, unknown>; tree: { path: string; mode: number; content: Buffer }[] }
  const loaded: Loaded[] = [];
  const folders = (await readdir(join(upstreamDir, SKILLS_DIR), { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && !entry.name.startsWith(".")).map(entry => entry.name).sort();
  for (const id of folders) {
    const sourcePath = `${SKILLS_DIR}/${id}`;
    if (exclude.has(sourcePath)) { notes.push(`Excluded ${sourcePath} by configuration.`); continue; }
    const root = join(upstreamDir, sourcePath);
    try {
      if (!bbNameSchema.safeParse(id).success) throw new Error("folder name is not a valid bb skill name");
      const alias = aliasNameFor(id);
      if (!bbNameSchema.safeParse(alias).success) throw new Error(`alias ${alias} is not a valid bb skill name`);
      const text = await readFile(join(root, "SKILL.md"), "utf8");
      const frontmatter = parseFrontmatter(text);
      if (frontmatter.name !== id) throw new Error(`frontmatter name ${String(frontmatter.name)} does not match the folder`);
      const description = frontmatter.description;
      if (typeof description !== "string" || !description.trim() || description.length > 1024) {
        throw new Error("description must be a nonblank string of at most 1024 characters");
      }
      const invocation = frontmatter["disable-model-invocation"];
      if (invocation !== undefined && typeof invocation !== "boolean") throw new Error("disable-model-invocation must be a boolean");
      const tree = await Promise.all((await walk(root)).map(async file => ({ ...file, content: await readFile(join(root, file.path)) })));
      loaded.push({ id, text, frontmatter, tree });
    } catch (error) {
      reviewReasons.push(`Skipped ${sourcePath}: ${error instanceof Error ? error.message : String(error)}.`);
    }
  }
  const ids = new Set(loaded.map(skill => skill.id));

  const skills: CatalogSkill[] = [];
  for (const { id, text, frontmatter, tree } of loaded) {
    const alias = aliasNameFor(id);
    const sourcePath = `${SKILLS_DIR}/${id}`;
    const skillPath = `${sourcePath}/SKILL.md`;
    for (const file of tree) {
      const kind = classify(file.path);
      if (kind === "unknown") reviewReasons.push(`Unclassified file type in ${sourcePath}/${file.path}.`);
      files.set(`skills/${id}/${file.path}`, { content: file.content, mode: file.mode });
      const content = file.path === "SKILL.md" ? Buffer.from(renameSkill(text, id, alias)) : file.content;
      files.set(`skills/${alias}/${file.path}`, { content, mode: file.mode });
    }
    const renamed = parseFrontmatter(renameSkill(text, id, alias));
    if (JSON.stringify({ ...renamed, name: id }) !== JSON.stringify(frontmatter)) {
      reviewReasons.push(`Alias frontmatter for ${id} differs from the canonical beyond its name.`);
    }

    const lines = text.split(/\r?\n/u);
    const dependsOn: SkillDependency[] = [];
    const activation = new Set<string>();
    for (const edge of edges.filter(item => item.from === id)) {
      for (const target of edge.to) {
        if (!ids.has(target)) { reviewReasons.push(`Reviewed edge ${id} → ${target}: target skill is missing.`); continue; }
        const evidence = lines.flatMap((line, index) => line.includes(edge.match) && mentions(line, target) ? [anchor(skillPath, index, line)] : []);
        if (!evidence.length) {
          reviewReasons.push(`Reviewed edge ${id} → ${target} (${edge.kind}) lost its evidence: no line contains "${edge.match}" and ${target}.`);
          continue;
        }
        activation.add(target);
        dependsOn.push({ kind: edge.kind, canonicalId: target, evidence: evidence.slice(0, MAX_EVIDENCE) });
      }
    }
    for (const target of [...ids].sort()) {
      if (target === id || activation.has(target)) continue;
      const evidence = lines.flatMap((line, index) => mentions(line, target) ? [anchor(skillPath, index, line)] : []);
      if (evidence.length) dependsOn.push({ kind: "recommendation", canonicalId: target, evidence: evidence.slice(0, MAX_EVIDENCE) });
    }
    dependsOn.sort((a, b) => a.canonicalId.localeCompare(b.canonicalId) || a.kind.localeCompare(b.kind));

    const textFiles = tree.filter(file => ["doc", "code", "metadata"].includes(classify(file.path))).map(file => file.content.toString("utf8"));
    const prereqs: Prerequisite[] = [];
    const curatedHere = curated[id] ?? [];
    for (const item of curatedHere) prereqs.push(structuredClone(item) as Prerequisite);
    for (const name of detectCommands(textFiles)) {
      if (!curatedHere.some(item => item.kind === "command" && item.name === name)) prereqs.push({ kind: "command", name, when: "conditional" });
    }
    prereqs.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

    const displayName = /^#\s+(.+?)\s*$/mu.exec(text.slice(FRONTMATTER.exec(text)?.[0].length ?? 0))?.[1] ?? id;
    const upstreamHash = sha256(tree.map(file => `${file.path}\0${file.mode.toString(8)}\0${sha256(file.content)}\n`).join(""));
    const bucket = phases.get(id) ?? mirrorConfig.buckets.fallback;
    if (!phases.has(id) && phases.size) notes.push(`${id} is not listed under a README phase; grouped under Other.`);
    skills.push({
      canonicalId: id, aliasName: alias, bucket, defaultEnabled: defaultEnabledFor(id), sourcePath,
      displayName, description: frontmatter.description as string,
      userInvoked: frontmatter["disable-model-invocation"] === true,
      prereqs, dependsOn, requiredBy: [], hasScripts: tree.some(file => isHelperCode(file.path)),
      upstreamHash, compatRules: { canonical: [], alias: [`alias-name-${id}`] },
    });
  }
  for (const skill of skills) {
    skill.requiredBy = skills.filter(caller => caller.dependsOn.some(edge => edge.kind !== "recommendation" && edge.canonicalId === skill.canonicalId))
      .map(caller => caller.canonicalId).sort();
  }
  for (const edge of edges) if (!ids.has(edge.from)) reviewReasons.push(`Reviewed edge source ${edge.from} is missing upstream.`);

  const catalog = catalogSchema.parse({
    schemaVersion: 1,
    upstream: {
      repo: mirrorConfig.upstream.repo, ref: mirrorConfig.upstream.ref, commit, version, committedAt,
      license: mirrorConfig.upstream.license, author: mirrorConfig.upstream.author,
    },
    skills: skills.sort((a, b) => a.canonicalId.localeCompare(b.canonicalId)),
  });
  const sortedPaths = [...files.keys()].sort();
  const lock = mirrorLockSchema.parse({
    schemaVersion: 1, upstreamCommit: commit, upstreamVersion: version,
    files: Object.fromEntries(sortedPaths.map(path => [path, sha256(files.get(path)!.content)])),
    fileModes: Object.fromEntries(sortedPaths.map(path => [path, files.get(path)!.mode])),
    skills: Object.fromEntries(catalog.skills.map(skill => [skill.canonicalId, { sourcePath: skill.sourcePath, upstreamHash: skill.upstreamHash }])),
  });
  return { files, catalog, lock, reviewReasons: [...new Set(reviewReasons)], notes: [...new Set(notes)] };
}

export interface LockDiff {
  added: string[];
  removed: string[];
  changed: string[];
  helperChanges: string[];
}

/** Skill-level and helper-code differences between two locks. */
export function diffLocks(previous: MirrorLock | null, next: MirrorLock): LockDiff {
  const before = previous?.skills ?? {};
  const added = Object.keys(next.skills).filter(id => !Object.hasOwn(before, id)).sort();
  const removed = Object.keys(before).filter(id => !Object.hasOwn(next.skills, id)).sort();
  const changed = Object.keys(next.skills).filter(id => Object.hasOwn(before, id) && before[id].upstreamHash !== next.skills[id].upstreamHash).sort();
  const helperChanges: string[] = [];
  if (previous) {
    const canonical = (path: string) => Object.keys(next.skills).some(id => path.startsWith(`skills/${id}/`)) ||
      Object.keys(before).some(id => path.startsWith(`skills/${id}/`));
    for (const path of new Set([...Object.keys(previous.files), ...Object.keys(next.files)])) {
      if (!isHelperCode(path) || !canonical(path)) continue;
      if (previous.files[path] !== next.files[path] || previous.fileModes[path] !== next.fileModes[path]) helperChanges.push(path);
    }
  }
  return { added, removed, changed, helperChanges: helperChanges.sort() };
}

/** Stable JSON with sorted object keys, two-space indented, trailing newline. */
export function stableJson(value: unknown): string {
  const sort = (input: unknown): unknown => Array.isArray(input) ? input.map(sort)
    : input && typeof input === "object" ? Object.fromEntries(Object.keys(input).sort().map(key => [key, sort((input as Record<string, unknown>)[key])]))
    : input;
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}
