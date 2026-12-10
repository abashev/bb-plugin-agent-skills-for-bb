export const mirrorConfig = {
  identity: {
    packageName: "bb-plugin-agent-skills-for-bb",
    pluginId: "agent-skills-for-bb",
    cliName: "agent-skills-for-bb",
    displayName: "Addy Osmani agent skills for bb",
    shortName: "Addy Osmani skills",
    /** Possessive used in UI and runtime text: "Addy's skill", "Use Addy's". */
    owner: "Addy",
    description: "Addy Osmani's production-grade engineering skills for bb, from spec to ship. Synced daily from addyosmani/agent-skills.",
    icon: "Layers",
    pageId: "addy-osmani-skills",
    pagePath: "addy-osmani-skills",
    rpcPrefix: "addy_osmani_",
    eventChannel: "addy-osmani-skills-state-changed",
  },
  mirror: {
    repo: "abashev/bb-plugin-agent-skills-for-bb",
    url: "https://github.com/abashev/bb-plugin-agent-skills-for-bb",
    gitUrl: "https://github.com/abashev/bb-plugin-agent-skills-for-bb.git",
    issuesUrl: "https://github.com/abashev/bb-plugin-agent-skills-for-bb/issues",
    compatUrl: "https://github.com/abashev/bb-plugin-agent-skills-for-bb/blob/main/compat/README.md",
    maintainer: "abashev",
    maintainerUrl: "https://github.com/abashev",
  },
  upstream: {
    repo: "addyosmani/agent-skills",
    url: "https://github.com/addyosmani/agent-skills",
    gitUrl: "https://github.com/addyosmani/agent-skills.git",
    ref: "main",
    metadataPath: ".claude-plugin/plugin.json",
    readmePath: "README.md",
    skillsDir: "skills",
    author: "Addy Osmani",
    license: "MIT",
    attribution: "Addy Osmani agent skills (MIT), via addyosmani/agent-skills",
  },
  paths: {
    bundleRoot: "addy-osmani",
    /** The one bb skills root: every canonical skill and its alias live side by side. */
    skillRoot: "addy-osmani/skills",
    lockFile: "addy-osmani-lock.json",
    catalog: "generated/catalog.json",
    runtimeNote: "compat/bb-runtime-note.md",
  },
  selection: {
    /** Upstream skill folders (relative to the upstream root) that are never bundled. */
    excludeSkills: [] as readonly string[],
    /** Upstream files copied next to the skills folder. */
    supportFiles: ["LICENSE"],
  },
  /**
   * Upstream has a flat skills/ folder. Its README groups skills by lifecycle phase
   * ("### Define - …" followed by a table of skills); the sync reads those headings.
   * A skill the README does not list falls into "other".
   */
  buckets: {
    order: ["meta", "define", "plan", "build", "verify", "review", "ship", "other"],
    labels: {
      meta: "Meta",
      define: "Define",
      plan: "Plan",
      build: "Build",
      verify: "Verify",
      review: "Review",
      ship: "Ship",
      other: "Other",
    },
    fallback: "other",
  },
  defaults: {
    /** Canonical ids that start off. Every other skill starts on, as upstream intends. */
    disabledSkills: [] as readonly string[],
    newSkills: "on",
  },
  skillNames: { aliasPrefix: "addy-osmani-", maxLength: 64, maxCandidates: 256 },
  conflicts: {
    retryMs: { baseMs: 2_000, maxMs: 60_000 },
  },
  dependencies: {
    activationKinds: ["hard", "conditional-hard"],
    /**
     * Reviewed edges: the source skill tells the agent to follow the target skill for one of its own
     * steps. `match` is text that must still appear on a line that also names the target; the sync
     * stops for review when it no longer does. Every other mention becomes a recommendation.
     */
    reviewedEdges: [
      { from: "spec-driven-development", to: ["planning-and-task-breakdown"], kind: "hard", match: "Follow `planning-and-task-breakdown`" },
      { from: "spec-driven-development", to: ["incremental-implementation", "test-driven-development", "context-engineering"], kind: "conditional-hard", match: "Execute tasks one at a time following" },
      { from: "constraint-driven-development", to: ["interview-me"], kind: "hard", match: "Follow the one-question-at-a-time discipline from `interview-me`" },
      { from: "incremental-implementation", to: ["test-driven-development"], kind: "conditional-hard", match: "Discover the Stack First" },
      { from: "debugging-and-error-recovery", to: ["test-driven-development"], kind: "conditional-hard", match: "Discover the Stack First" },
      { from: "code-review-and-quality", to: ["security-and-hardening"], kind: "conditional-hard", match: "follow the `security-and-hardening` skill" },
      { from: "source-driven-development", to: ["security-and-hardening"], kind: "conditional-hard", match: "follow the `security-and-hardening` skill" },
      { from: "git-workflow-and-versioning", to: ["deprecation-and-migration"], kind: "conditional-hard", match: "follow the `deprecation-and-migration` skill" },
      { from: "security-and-hardening", to: ["debugging-and-error-recovery"], kind: "conditional-hard", match: "run the postmortem with the `debugging-and-error-recovery` skill" },
      { from: "doubt-driven-development", to: ["debugging-and-error-recovery"], kind: "conditional-hard", match: "drop into the debugging skill" },
    ],
    /** The router skill that recommends the others; named in the runtime addendum. */
    router: "using-agent-skills",
  },
  prerequisites: {
    commands: ["git", "node", "npm", "pnpm", "bun", "gh", "bash", "curl", "python3", "docker"],
    capabilities: ["delegation", "browser", "chrome-devtools-mcp"],
    /** Curated per-skill needs; detected commands are added as "only for some routes". */
    curated: {
      "git-workflow-and-versioning": [{ kind: "command", name: "git", when: "always" }],
      "browser-testing-with-devtools": [
        { kind: "capability", name: "chrome-devtools-mcp", when: "always" },
        { kind: "capability", name: "browser", when: "always" },
      ],
      "doubt-driven-development": [{ kind: "capability", name: "delegation", when: "always" }],
      "accessibility-engineering": [{ kind: "capability", name: "browser", when: "conditional" }],
      "performance-optimization": [{ kind: "capability", name: "browser", when: "conditional" }],
    },
    commandMatchers: {
      git: "\\bgit\\s+(?:status|diff|log|show|fetch|clone|worktree|commit|rev-parse|branch|push|merge|rebase|checkout|tag|bisect|add|stash)\\b",
      node: "\\bnode\\s+(?:--[\\w-]+\\s+)*[\\w./-]+\\.(?:m?js|cjs|ts)\\b",
      npm: "\\bnpm\\s+(?:run|ci|install|test|exec|audit|outdated|pack|publish)\\b|\\bnpx\\s+[\\w@]",
      pnpm: "\\bpnpm\\s+(?:run|install|test|exec|audit)\\b",
      bun: "\\bbun(?:x)?\\s+(?:run|install|test|add)\\b",
      gh: "\\bgh\\s+(?:api|auth|pr|issue|repo|run|workflow|release)\\b",
      bash: "^#!.*\\bbash\\b|\\bbash\\s+[\\w./-]+\\.sh",
      curl: "\\bcurl\\s+(?:-|https?://)",
      python3: "\\bpython3?\\s+(?:-m\\s+[\\w.]+|[\\w./-]+\\.py)\\b",
      docker: "\\bdocker\\s+(?:run|build|compose|exec)\\b",
    },
  },
  startHere: { router: "using-agent-skills", define: "interview-me", spec: "spec-driven-development", plan: "planning-and-task-breakdown", build: "incremental-implementation", review: "code-review-and-quality" },
  release: {
    updateCron: "0 */6 * * *",
    reviewBranch: "sync/upstream",
    reviewLabel: "needs-review",
    commitPrefix: "chore(sync): addy-osmani",
    helperPolicy: {
      codeExtensions: [".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".cmd", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".py", ".rb", ".pl", ".php", ".lua", ".go", ".rs", ".c", ".h", ".cpp", ".java", ".kt", ".swift", ".html", ".htm", ".mdx", ".css", ".vue", ".svelte", ".wasm", ".exe", ".dll", ".so", ".dylib"],
      documentationExtensions: [".md", ".markdown", ".txt", ".rst", ".adoc"],
      metadataExtensions: [".yaml", ".yml", ".json", ".jsonc", ".toml", ".ini", ".cfg", ".conf", ".xml", ".csv", ".tsv"],
      supportExtensions: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".pdf"],
      supportFiles: ["LICENSE", "LICENCE", "COPYING", "NOTICE", ".gitignore", ".gitattributes"],
    },
  },
} as const;

export type BucketId = (typeof mirrorConfig.buckets.order)[number];
