import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogSchema, type Catalog } from "../shared/catalog.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function bundledCatalog(): Catalog {
  return catalogSchema.parse(JSON.parse(readFileSync(join(ROOT, "generated/catalog.json"), "utf8")));
}

/** Ids of skills that need `id` through hard or conditional-hard edges, directly or not. */
export function activeIds(rows: readonly { canonicalId: string; active: boolean }[]) {
  return rows.filter(row => row.active).map(row => row.canonicalId).sort();
}
