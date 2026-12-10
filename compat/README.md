# Compatibility for bb

Addy's skills ship as he wrote them. This plugin adds three things so they work in bb:

- **Alias copies.** Each skill also ships as `addy-osmani-<name>`, identical except for the `name` in its frontmatter. bb uses the alias only when you choose **Keep both** because another skill already has the name, or when one of Addy's skills needs a skill whose name another plugin took.
- **A short runtime note.** New threads get the attribution line and, only when names clash, lines that map a canonical name to the alias that was delivered (`When Addy Osmani skills reference <name>, load addy-osmani-<name>.`) or list the skills that are unavailable. There is no bb-specific guidance yet; see the README's TODO.
- **Selection.** The plugin page decides which skills reach new threads, globally and per project.

Upstream keeps its skills in one flat `skills/` folder, so the bundle does the same: canonical and alias folders sit side by side in `addy-osmani/skills/`, and relative links between skills (`../frontend-ui-engineering/SKILL.md`) keep working. The page groups skills by the lifecycle phase upstream's README lists them under (Meta, Define, Plan, Build, Verify, Review, Ship).

Only `skills/` and the license are bundled. Upstream's slash commands (`.claude/commands`, `commands/`), agent personas (`agents/`), hooks, references and evals are not. No skill body is rewritten.

`renames.json` maps renamed upstream skills to their new names so saved choices carry over; it is empty until upstream renames one.
