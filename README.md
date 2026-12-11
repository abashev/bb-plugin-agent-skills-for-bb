# Addy Osmani agent skills for bb

Inspired by the [Matt Pocock skills for bb](https://github.com/erikmackinnon/bb-plugin-matt-pocock-skills-for-bb) plugin from [Erik MacKinnon](https://github.com/erikmackinnon).

Use [Addy Osmani's agent skills](https://github.com/addyosmani/agent-skills) in [bb](https://github.com/get-bb), with a page for turning skills on or off globally and per project. This is an **unofficial mirror** of `addyosmani/agent-skills`. Addy's skill text ships unchanged; see the [compatibility notes](compat/README.md) for how it is packaged for bb.

> [!NOTE]
> This project is not affiliated with or endorsed by Addy Osmani or bb.

## Install and update

Install the compatible release range:

```sh
bb plugin install git:https://github.com/abashev/bb-plugin-agent-skills-for-bb.git@^0.1.0
```

bb selects the highest compatible tag in that range and builds the plugin. Requires bb 0.45.0 or later.

New upstream skills are released here as patch versions. To update:

```sh
bb plugin outdated
bb plugin update agent-skills-for-bb
```

The plugin page also checks upstream and this repository's releases every six hours and tells you when a newer release is available.

## Use the skills

Open **Addy Osmani agent skills for bb** in the sidebar. Under **Scope**, choose **Default for all projects** to set defaults, or select a project to follow those defaults or pick its own skills. The master switch turns the whole set off at the selected scope. Changes apply to new threads.

By default the skills reach only threads a person types into: top-level threads and side chats. Threads spawned by other agents (leads, workers, reviewers) and threads started by plugins such as automations don't get them. To give those threads the skills too, turn off **Human-facing threads only** in the plugin's bb settings.

<!-- skills:start -->
The bundle has 26 skills, grouped by the lifecycle phase upstream lists them under. All start on.

- **Meta (1):** `using-agent-skills`.
- **Define (4):** `constraint-driven-development`, `idea-refine`, `interview-me`, `spec-driven-development`.
- **Plan (1):** `planning-and-task-breakdown`.
- **Build (7):** `api-and-interface-design`, `context-engineering`, `doubt-driven-development`, `frontend-ui-engineering`, `incremental-implementation`, `source-driven-development`, `test-driven-development`.
- **Verify (2):** `browser-testing-with-devtools`, `debugging-and-error-recovery`.
- **Review (5):** `accessibility-engineering`, `code-review-and-quality`, `code-simplification`, `performance-optimization`, `security-and-hardening`.
- **Ship (6):** `ci-cd-and-automation`, `deprecation-and-migration`, `documentation-and-adrs`, `git-workflow-and-versioning`, `observability-and-instrumentation`, `shipping-and-launch`.
<!-- skills:end -->

Agents pick these skills up on their own when the work matches; you can also call any of them as a slash command. To get started, ask `/using-agent-skills` which skill fits. Before code, clarify the ask with `/interview-me`, write it down with `/spec-driven-development`, and break it into tasks with `/planning-and-task-breakdown`. Then build with `/incremental-implementation` and `/test-driven-development`, and review with `/code-review-and-quality` before merging.

A skill can require other skills: for example, `spec-driven-development` hands its task breakdown to `planning-and-task-breakdown`. Those stay on while a selected skill needs them, and the page shows which skills need them; turning one off offers to turn off the skills that use it too. Some skills need tools such as `git`, `npm` or a Chrome DevTools MCP server. The page flags missing commands; bundling a skill does not install them.

New skills that appear upstream are turned on when they arrive. Turn off **Turn on new upstream skills when they arrive** on the plugin page to review them first.

### Skills with the same name

If one of Addy's skills has the same name as another plugin's skill or one of your bb skills, theirs keeps the name and the page says so. Choose **Keep both** to also get Addy's under `/addy-osmani-<name>`, or **Use Addy's** where bb allows it. Skills in a project's `.bb/skills` folder also win over Addy's but aren't flagged; provider-native skills (for example in `~/.claude/skills`) load alongside Addy's, so give yours a different name or choose **Keep both** to call Addy's unambiguously. Nothing is shown when there are no clashes.

### Command line

```sh
bb agent-skills-for-bb --help
bb agent-skills-for-bb list --project <id>
bb agent-skills-for-bb disable idea-refine --project <id>
bb agent-skills-for-bb conflicts --project <id>
bb agent-skills-for-bb check-updates
```

Every command accepts `--json`.

## How the mirror stays current

A [GitHub Actions workflow](.github/workflows/sync.yml) runs `npm run sync` every day (and on demand):

1. It shallow-clones `addyosmani/agent-skills@main`, copies every `skills/<name>` folder into `addy-osmani/skills/`, adds the `addy-osmani-<name>` alias copies, and regenerates [`generated/catalog.json`](generated/catalog.json), [`addy-osmani-lock.json`](addy-osmani-lock.json) and the generated sections of this README and [NOTICE.md](NOTICE.md).
2. If nothing changed, it stops.
3. If the change is safe (skill text, new skills), it runs the checks, bumps the patch version, commits to `main`, tags `vX.Y.Z` and publishes a GitHub release. bb picks the release up through `bb plugin outdated`.
4. If the change needs a human (bundled helper scripts changed, a skill disappeared or was renamed, a reviewed dependency lost its evidence, a skill fails validation), it pushes the result to the `sync/upstream` branch and opens a pull request labelled `needs-review` instead. Merging it to `main` with a version bump releases it.

Every push to `main` whose `package.json` version has no tag yet is released the same way. Locally:

```sh
npm install
npm run sync            # mirror upstream main into this checkout
npm run sync -- --check # exit 1 when the committed bundle is out of date
npm run check           # typecheck, tests, bundle verification
```

Phases come from the headings in upstream's README (`### Define - …`); reviewed dependencies, curated prerequisites and the alias prefix live in [`mirror.config.ts`](mirror.config.ts).

## TODO

Things the original [Matt Pocock skills for bb](https://github.com/erikmackinnon/bb-plugin-matt-pocock-skills-for-bb) plugin does that this one deliberately does not do yet:

- **bb runtime note.** Matt's plugin adds a short note to every thread that maps the skills' instructions to bb tools (how to spawn sub-agents with `bb thread spawn`, how to open HTML reports with `bb thread open` from `$BB_THREAD_STORAGE`, which questions must use plain chat, …). This plugin sends the attribution line, the same-name alias mapping and one rule from [`compat/bb-runtime-note.md`](compat/bb-runtime-note.md): name skills to the user as `/<name>`, not `/bb-global-skills:<name>`. Candidates for the rest of Addy's skills: delegation in `doubt-driven-development` and the persona reviews, the Chrome DevTools MCP in `browser-testing-with-devtools`, where `tasks/plan.md` and `docs/intent/` should live. The note is limited to 250 words.
- **Upstream lifecycle commands.** Upstream ships `/spec`, `/plan`, `/build`, `/test`, `/review`, `/ship`, `/constraints`, `/webperf`, `/a11y` and `/code-simplify` as Claude Code / Gemini commands (`.claude/commands`, `commands/`). bb plugins deliver skills, not commands, so they are not bundled; they could become thin wrapper skills.
- **Agent personas and hooks.** Upstream's `agents/` (code-reviewer, security-auditor, test-engineer, web-performance-auditor, accessibility-auditor) and `hooks/` (session start, SDD cache, simplify-ignore) are not bundled.
- **Provider probes.** The `addy_osmani_record_probe` RPC and the "Use Addy's" ordering check (CMP-204) are carried over, but there is no probe harness here to record them, so "Use Addy's" stays unavailable until a probe passes; "Keep both" works.

## Attribution

**Skills © 2025 Addy Osmani, MIT**, from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), in `addy-osmani/` with its [license](addy-osmani/LICENSE). **Plugin code MIT**, adapted from Erik MacKinnon's [Matt Pocock skills for bb](https://github.com/erikmackinnon/bb-plugin-matt-pocock-skills-for-bb); see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

## Report an issue

- For skill content or workflow issues, use [addyosmani/agent-skills issues](https://github.com/addyosmani/agent-skills/issues).
- For installation, toggles or bb compatibility, use [this repository's issues](https://github.com/abashev/bb-plugin-agent-skills-for-bb/issues). Include the plugin version, bb version and any error output.
