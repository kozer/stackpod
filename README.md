# stackpod

Write a `.devcontainer/` for a repo from its manifests. Deterministic, offline, no AI.

```sh
npx stackpod init [dir] [--dry-run] [--json] [--force]
```

It reads `package.json` and lockfiles (npm, pnpm, yarn, bun), `pyproject.toml`/`uv.lock`/`requirements*.txt`,
`.nvmrc`/`.python-version`, `go.mod`, `Cargo.toml`, `CMakeLists.txt`, `composer.json`, `Gemfile`, `pom.xml`,
`*.csproj`, and compose files. Then it:

- picks the matching official [devcontainers template](https://github.com/devcontainers/templates)
  (bundled, so no network) and the image variant for your runtime version;
- adds the install step for your package manager as `postCreateCommand`;
- adds Postgres (pgvector when used) and Redis services when your dependencies or compose files use them;
- with no manifest, picks the template for the repo's main language by file statistics;
- with nothing recognised, falls back to `debian:trixie-slim` (28 MB) and lists the files it could not handle.

It never overwrites an existing `.devcontainer/` without `--force`. Start the result with
`devcontainer up`, VS Code, or any tool that reads the Dev Containers spec.

## Credits

- Templates: [devcontainers/templates](https://github.com/devcontainers/templates) (MIT), in `vendor/templates`.
- Template apply code: [devcontainers/cli](https://github.com/devcontainers/cli) (MIT), in `src/apply.ts`.
- Language-to-template idea: [DevPod](https://github.com/loft-sh/devpod) (MPL-2.0).
- Libraries: package-manager-detector, linguist-js, jsonc-parser, yaml.

MIT licensed.
