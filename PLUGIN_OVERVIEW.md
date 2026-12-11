Inspired by the [Matt Pocock skills for bb](https://github.com/erikmackinnon/bb-plugin-matt-pocock-skills-for-bb) plugin from [Erik MacKinnon](https://github.com/erikmackinnon).

Gives your agents Addy Osmani's agent skills: structured workflows with verification gates for every phase of software work, from spec to ship.

## What you get

- Every skill from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), unchanged: `spec-driven-development`, `planning-and-task-breakdown`, `incremental-implementation`, `test-driven-development`, `code-review-and-quality`, `security-and-hardening`, `shipping-and-launch` and the rest, grouped by lifecycle phase.
- An **Addy Osmani agent skills for bb** page in the sidebar that turns skills on or off for every project, or lets a project pick its own set.
- Dependency awareness: a skill another selected skill needs stays on, and turning one off asks first and names what else changes.
- Same-name handling: when another plugin or your own bb skills already use a name, theirs keeps it and you can keep both, with Addy's as `addy-osmani-<name>`.
- A `bb agent-skills-for-bb` command to list, enable or disable skills and check for updates from a terminal.

## How it works

The skills ship inside the plugin and reach new threads you type into. A daily job mirrors upstream; new upstream skills arrive as patch releases, and the page tells you when one is available. Changes to bundled helper scripts wait for a human review before they ship.

## Requirements

No account or API key. Some skills use tools such as `git`, `npm` or a Chrome DevTools MCP server; the page flags missing commands, and installing the plugin does not install them.

This is an unofficial mirror, not affiliated with or endorsed by Addy Osmani or bb.
