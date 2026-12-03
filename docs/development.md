# Development

Run these from the repository root. Each one is a script in
[`package.json`](../package.json).

| Command             | What it does                                                                    |
| ------------------- | ------------------------------------------------------------------------------- |
| `bun run dev`       | Starts the dev server on port 4321, on localhost only.                          |
| `bun run dev:host`  | Starts the dev server and makes it reachable on your LAN.                       |
| `bun run build`     | Builds the static site into `dist/`.                                            |
| `bun run preview`   | Serves `dist/` after a build.                                                   |
| `bun run typecheck` | Type-checks the `.astro` and `.ts` files.                                       |
| `bun run lint`      | Lints and checks formatting: Biome for code, oxfmt for Markdown, YAML and TOML. |
| `bun run test`      | Runs `bun test`, which checks that every post block saves back unchanged.       |
| `bun run fix`       | Applies Biome's safe fixes and formats every file.                              |
| `bun run check`     | Runs `lint`, `typecheck`, `test` and `build`.                                   |

Run `bun run check` before you push. CI runs the same command on every pull
request, see [deploy.md](deploy.md).

The dev server shows draft posts. A production build leaves them out. To edit a
post's text on the dev server, see [editor.md](editor.md).
