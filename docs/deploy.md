# Deploy

Push to `master`. GitHub Actions builds the site and publishes it to GitHub
Pages. You can also start a deploy by hand from the Actions tab.

[`deploy.yml`](../.github/workflows/deploy.yml) has two jobs. `build` installs
the tools pinned in [`mise.toml`](../mise.toml), runs
`bun install --frozen-lockfile` and `bun run check`, then uploads `dist/` with
`actions/upload-pages-artifact`. A failing check stops the deploy. `deploy`
publishes that upload to the `github-pages` environment with
`actions/deploy-pages`.

## Checks

[`ci.yml`](../.github/workflows/ci.yml) runs the same install and
`bun run check` on every pull request.
