/**
 * Prints release notes: the sync summary when one was written, otherwise the bundled upstream
 * identity from the catalog.
 *
 *   node scripts/release-notes.ts <version> [summary-file]
 */
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mirrorConfig } from "../mirror.config.ts";
import { loadCatalog } from "../server/files.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [version, summaryPath] = process.argv.slice(2);
if (!version) throw new Error("Usage: node scripts/release-notes.ts <version> [summary-file]");

let summary = "";
if (summaryPath) {
  try { summary = (await readFile(summaryPath, "utf8")).trim(); } catch { summary = ""; }
}
if (!summary) {
  const catalog = await loadCatalog(join(ROOT, mirrorConfig.paths.catalog));
  summary = `Bundles [${catalog.upstream.repo}@${catalog.upstream.commit.slice(0, 8)}](${mirrorConfig.upstream.url}/commit/${catalog.upstream.commit}) ` +
    `(manifest ${catalog.upstream.version}, committed ${catalog.upstream.committedAt}) with ${catalog.skills.length} skills.`;
}
process.stdout.write(`${summary}\n\nInstall or update:\n\n\`\`\`sh\nbb plugin install git:${mirrorConfig.mirror.gitUrl}@^${version.split(".").slice(0, 2).join(".")}.0\nbb plugin update ${mirrorConfig.identity.pluginId}\n\`\`\`\n`);
