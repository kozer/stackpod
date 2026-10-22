// Upstream references. Language -> template mapping follows DevPod's
// pkg/language/language.go MapConfig (loft-sh/devpod, MPL-2.0), pointed at templates instead of images.

// linguist language name -> template id
export const LANGUAGE_TEMPLATE: Record<string, string> = {
	JavaScript: 'javascript-node',
	TypeScript: 'typescript-node',
	Python: 'python',
	Go: 'go',
	'C++': 'cpp',
	C: 'cpp',
	'C#': 'dotnet',
	PHP: 'php',
	Java: 'java',
	Rust: 'rust',
	Ruby: 'ruby',
};

// Root manifest -> template id. Earlier entries win as the primary language.
export const MANIFESTS: [RegExp, string][] = [
	[/^CMakeLists\.txt$/, 'cpp'],
	[/^go\.mod$/, 'go'],
	[/^Cargo\.toml$/, 'rust'],
	[/^(pom\.xml|build\.gradle(\.kts)?)$/, 'java'],
	[/\.(csproj|sln)$/, 'dotnet'],
	[/^Gemfile$/, 'ruby'],
	[/^composer\.json$/, 'php'],
	[/^(pyproject\.toml|uv\.lock|requirements.*\.txt|setup\.py|Pipfile)$/, 'python'],
	[/^package\.json$/, 'node'],
];

// Root files that suggest a toolchain stackpod does not handle.
export const UNHANDLED = /\.nix$|^(Makefile|Dockerfile|Justfile|deno\.jsonc?|flake\.lock|mise\.toml|aiken\.toml|\.tool-versions)$/;

export const FEATURES = {
	node: 'ghcr.io/devcontainers/features/node:1',
	python: 'ghcr.io/devcontainers/features/python:1',
	commonUtils: 'ghcr.io/devcontainers/features/common-utils:2',
};

export const SERVICE_TEMPLATE = 'javascript-node-postgres';
export const PGVECTOR_IMAGE = 'docker.io/pgvector/pgvector:pg18';
// Fully qualified: podman without registries.conf rejects short names.
export const POSTGRES_IMAGE = 'docker.io/library/postgres:latest';
export const REDIS_IMAGE = 'docker.io/library/redis:8';

// Lightweight fallback: 28 MB vs 370 MB for the official debian template image.
export const FALLBACK = {
	name: 'Debian (slim)',
	image: 'debian:trixie-slim',
	features: { [FEATURES.commonUtils]: { installZsh: false, installOhMyZsh: false, upgradePackages: false } },
};
