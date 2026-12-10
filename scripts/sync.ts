/**
 * Mirrors addyosmani/agent-skills into this plugin.
 *
 *   node scripts/sync.ts [--upstream-dir <checkout>] [--summary <file>] [--check]
 *
 * Without --upstream-dir it shallow-clones the upstream ref into a temporary folder. It rewrites the
 * bundle folder, generated/catalog.json, the lock, and the generated sections of README.md and
 * NOTICE.md, then reports whether anything changed and whether the change needs a human review
 * (helper code changed, a skill disappeared, a reviewed dependency lost its evidence, …).
 * --check writes nothing and exits 1 when the committed files are out of date.
 * In GitHub Actions it also writes `changed`, `review`, `upstream_commit` to $GITHUB_OUTPUT.
 */
import { execFile } from "node:child_process";
import { appendFile, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { mirrorConfig } from "../mirror.config.ts";
import { mirrorLockSchema, type Catalog, type MirrorLock } from "../shared/catalog.ts";
import { diffLocks, generate, stableJson, type GenerateResult, type LockDiff } from "./lib/generate.ts";

const run = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv: readonly string[]) {
  const options: { upstreamDir?: string; summary?: string; check: boolean } = { check: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--upstream-dir") options.upstreamDir = argv[++index];
    else if (arg === "--summary") options.summary = argv[++index];
    else if (arg === "--check") options.check = true;
    else throw new Error(`Unknown argument ${arg}`);
  }
  return options;
}

async function git(cwd: string, ...args: string[]) {
  return (await run("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
}

async function checkout(upstreamDir?: string) {
  let dir = upstreamDir ? resolve(upstreamDir) : "";
  let cleanup = async () => {};
  if (!dir) {
    const parent = await mkdtemp(join(tmpdir(), "agent-skills-upstream-"));
    dir = join(parent, "upstream");
    await run("git", ["clone", "--quiet", "--depth", "1", "--branch", mirrorConfig.upstream.ref, mirrorConfig.upstream.gitUrl, dir]);
    cleanup = () => rm(parent, { recursive: true, force: true });
  }
  const [commit, date] = (await git(dir, "log", "-1", "--format=%H%n%cI")).split("\n");
  const committedAt = new Date(date).toISOString().replace(/\.000Z$/u, "Z");
  return { dir, commit, committedAt, cleanup };
}

async function readOptional(path: string) {
  try { return await readFile(path, "utf8"); } catch { return null; }
}

function replaceSection(text: string, name: string, body: string) {
  const start = `<!-- ${name}:start -->`, end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start), to = text.indexOf(end);
  if (from < 0 || to < from) throw new Error(`Missing ${start} … ${end} markers`);
  return `${text.slice(0, from + start.length)}\n${body.trim()}\n${text.slice(to)}`;
}

export function skillListSection(catalog: Catalog) {
  const lines = [`The bundle has ${catalog.skills.length} skills, grouped by the lifecycle phase upstream lists them under. All start on.`, ""];
  for (const bucket of mirrorConfig.buckets.order) {
    const ids = catalog.skills.filter(skill => skill.bucket === bucket).map(skill => `\`${skill.canonicalId}\``);
    if (ids.length) lines.push(`- **${mirrorConfig.buckets.labels[bucket]} (${ids.length}):** ${ids.join(", ")}.`);
  }
  return lines.join("\n");
}

export function upstreamSection(catalog: Catalog) {
  return `The source is [${catalog.upstream.repo}](${mirrorConfig.upstream.url}) at commit \`${catalog.upstream.commit}\` ` +
    `(${catalog.upstream.committedAt.slice(0, 10)}), plugin manifest version ${catalog.upstream.version}.`;
}

function summarize(result: GenerateResult, diff: LockDiff, previous: MirrorLock | null, review: string[]) {
  const { catalog } = result;
  const short = catalog.upstream.commit.slice(0, 8);
  const lines = [
    `Upstream [${catalog.upstream.repo}@${short}](${mirrorConfig.upstream.url}/commit/${catalog.upstream.commit}) ` +
      `(manifest ${catalog.upstream.version}, committed ${catalog.upstream.committedAt}).`,
  ];
  if (previous && previous.upstreamCommit !== catalog.upstream.commit) {
    lines.push(`Previous: [${previous.upstreamCommit.slice(0, 8)}](${mirrorConfig.upstream.url}/compare/${previous.upstreamCommit}...${catalog.upstream.commit}).`);
  }
  lines.push("", `Skills: ${catalog.skills.length}.`);
  if (diff.added.length) lines.push(`- Added: ${diff.added.join(", ")}`);
  if (diff.changed.length) lines.push(`- Changed: ${diff.changed.join(", ")}`);
  if (diff.removed.length) lines.push(`- Removed: ${diff.removed.join(", ")}`);
  if (diff.helperChanges.length) lines.push(`- Helper code changed: ${diff.helperChanges.join(", ")}`);
  if (result.notes.length) lines.push("", "Notes:", ...result.notes.map(note => `- ${note}`));
  if (review.length) lines.push("", "Needs review before release:", ...review.map(reason => `- ${reason}`));
  return lines.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const upstream = await checkout(options.upstreamDir);
  try {
    const result = await generate({ upstreamDir: upstream.dir, commit: upstream.commit, committedAt: upstream.committedAt });
    const lockPath = join(ROOT, mirrorConfig.paths.lockFile);
    const previousText = await readOptional(lockPath);
    const previous = previousText ? mirrorLockSchema.parse(JSON.parse(previousText)) : null;
    const diff = diffLocks(previous, result.lock);
    const review = [...result.reviewReasons];
    if (diff.removed.length) {
      review.push(`Skills disappeared upstream: ${diff.removed.join(", ")}. If one was renamed, add a mapping to compat/renames.json so saved choices carry over.`);
    }
    if (diff.helperChanges.length) review.push(`Bundled helper code changed: ${diff.helperChanges.join(", ")}. Read the diff before it ships.`);

    const catalogText = stableJson(result.catalog);
    const lockText = stableJson(result.lock);
    const readmePath = join(ROOT, "README.md"), noticePath = join(ROOT, "NOTICE.md");
    const readme = replaceSection(await readFile(readmePath, "utf8"), "skills", skillListSection(result.catalog));
    const notice = replaceSection(await readFile(noticePath, "utf8"), "upstream", upstreamSection(result.catalog));
    const changed = catalogText !== await readOptional(join(ROOT, mirrorConfig.paths.catalog)) || lockText !== previousText ||
      readme !== await readOptional(readmePath) || notice !== await readOptional(noticePath);
    const summary = summarize(result, diff, previous, review);

    if (options.check) {
      process.stdout.write(`${summary}\n\n${changed ? "Out of date: run npm run sync." : "Up to date."}\n`);
      process.exitCode = changed ? 1 : 0;
      return;
    }
    if (changed) {
      const bundle = join(ROOT, mirrorConfig.paths.bundleRoot);
      await rm(bundle, { recursive: true, force: true });
      for (const [path, file] of [...result.files].sort(([a], [b]) => a.localeCompare(b))) {
        const target = join(bundle, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, file.content);
        await chmod(target, file.mode);
      }
      await mkdir(join(ROOT, dirname(mirrorConfig.paths.catalog)), { recursive: true });
      await writeFile(join(ROOT, mirrorConfig.paths.catalog), catalogText);
      await writeFile(lockPath, lockText);
      await writeFile(readmePath, readme);
      await writeFile(noticePath, notice);
    }
    if (options.summary) await writeFile(options.summary, `${summary}\n`);
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, [
        `changed=${changed}`, `review=${review.length > 0}`,
        `upstream_commit=${result.catalog.upstream.commit}`, `upstream_short=${result.catalog.upstream.commit.slice(0, 8)}`, "",
      ].join("\n"));
    }
    process.stdout.write(`${summary}\n\n${changed ? "Updated the bundle." : "No changes."}${review.length ? " Review required." : ""}\n`);
  } finally {
    await upstream.cleanup();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
