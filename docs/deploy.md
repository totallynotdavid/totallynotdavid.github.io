# Deploy

Push to `master`. GitHub Actions builds the site and publishes it to GitHub
Pages. You can also start a deploy by hand from the Actions tab.

[`deploy.yml`](../.github/workflows/deploy.yml) has two jobs. `build` runs
`bun install --frozen-lockfile` and `bun run build`, then uploads `dist/` with
`actions/upload-pages-artifact`. `deploy` publishes that upload to the
`github-pages` environment with `actions/deploy-pages`.

## Checks

[`ci.yml`](../.github/workflows/ci.yml) runs on every pull request and every
push to `master`. It installs the tools pinned in [`mise.toml`](../mise.toml),
then runs:

```sh
bun install --frozen-lockfile
bun run check
```

`master` is protected, so a change lands through a pull request.
