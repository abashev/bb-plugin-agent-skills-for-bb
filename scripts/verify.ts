/**
 * Checks the committed bundle against its lock and catalog: every file hash and mode matches,
 * nothing extra ships, every catalog skill registers under both names, and package.json points bb
 * at the bundle. Run in CI and before every release.
 */
import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mirrorConfig } from "../mirror.config.ts";
import { mirrorLockSchema } from "../shared/catalog.ts";
import { loadCatalog, registeredSkillNames } from "../server/files.ts";
import { sha256 } from "./lib/generate.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function walk(root: string, prefix = ""): Promise<{ path: string; mode: number }[]> {
  const out: { path: string; mode: number }[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const info = await lstat(join(root, rel));
    if (info.isSymbolicLink()) throw new Error(`Symbolic link in bundle: ${rel}`);
    if (info.isDirectory()) out.push(...await walk(root, rel));
    else out.push({ path: rel, mode: info.mode & 0o111 ? 0o755 : 0o644 });
  }
  return out;
}

export async function verify(root = ROOT): Promise<string[]> {
  const problems: string[] = [];
  const catalog = await loadCatalog(join(root, mirrorConfig.paths.catalog));
  const lock = mirrorLockSchema.parse(JSON.parse(await readFile(join(root, mirrorConfig.paths.lockFile), "utf8")));
  if (lock.upstreamCommit !== catalog.upstream.commit) problems.push("Lock and catalog name different upstream commits.");
  const lockIds = Object.keys(lock.skills).sort().join(",");
  if (lockIds !== catalog.skills.map(skill => skill.canonicalId).sort().join(",")) problems.push("Lock and catalog list different skills.");
  for (const skill of catalog.skills) {
    if (lock.skills[skill.canonicalId]?.upstreamHash !== skill.upstreamHash) problems.push(`${skill.canonicalId}: upstream hash differs between lock and catalog.`);
  }

  const bundle = join(root, mirrorConfig.paths.bundleRoot);
  const present = new Map((await walk(bundle)).map(file => [file.path, file.mode]));
  for (const [path, hash] of Object.entries(lock.files)) {
    if (!present.has(path)) { problems.push(`Missing bundled file ${path}.`); continue; }
    if (sha256(await readFile(join(bundle, path))) !== hash) problems.push(`Bundled file ${path} differs from the lock.`);
    if (present.get(path) !== lock.fileModes[path]) problems.push(`Bundled file ${path} has mode ${present.get(path)?.toString(8)}, lock says ${lock.fileModes[path]?.toString(8)}.`);
  }
  for (const path of present.keys()) if (!Object.hasOwn(lock.files, path)) problems.push(`Unexpected bundled file ${path}.`);

  const registered = await registeredSkillNames(root, catalog);
  for (const skill of catalog.skills) for (const name of [skill.canonicalId, skill.aliasName]) {
    if (!registered.has(name)) problems.push(`${name} does not register: its SKILL.md frontmatter does not match the catalog.`);
  }

  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  if (pkg.name !== mirrorConfig.identity.packageName) problems.push("package.json name differs from mirror.config.ts.");
  if (JSON.stringify(pkg.bb?.skills) !== JSON.stringify([mirrorConfig.paths.skillRoot])) problems.push(`package.json bb.skills must be ["${mirrorConfig.paths.skillRoot}"].`);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verify().then(problems => {
    if (problems.length) {
      process.stderr.write(`${problems.map(problem => `- ${problem}`).join("\n")}\n`);
      process.exitCode = 1;
    } else process.stdout.write("Bundle, lock and catalog agree.\n");
  }).catch(error => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
