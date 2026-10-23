import * as fs from 'node:fs';
import * as path from 'node:path';
import { detect as detectPackageManager } from 'package-manager-detector/detect';
import linguist from 'linguist-js';
import { LANGUAGE_TEMPLATE, MANIFESTS, UNHANDLED } from './catalog.js';

export interface Detection {
	template: string | null;
	languages: string[];
	node?: { version?: string; agent: string; agentVersion?: string; typescript: boolean };
	python?: { version?: string; tool: 'uv' | 'poetry' | 'pip'; requirements?: string };
	services: string[];
	unclassified: string[];
	reasons: string[];
}

const read = (dir: string, f: string) => {
	try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; }
};
// A bare lower bound (">=18") is a floor, not a pin: leave it to the current default.
const floor = (spec: string) => /^\s*>/.test(spec);
const major = (spec: string) => (floor(spec) ? undefined : spec.match(/(\d+)/)?.[1]);
const minor = (spec: string) => (floor(spec) ? undefined : spec.match(/(\d+\.\d+)/)?.[1]);

const SKIP = /^(\..*|node_modules|venv|target|build|dist|vendor|__pycache__)$/;

// Bounded file sample for linguist, so large trees stay cheap.
function sample(dir: string, depth = 0, out: string[] = []): string[] {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (out.length >= 5000) break;
		const p = path.join(dir, e.name);
		if (e.isDirectory() && depth < 4 && !SKIP.test(e.name)) sample(p, depth + 1, out);
		else if (e.isFile() && fs.statSync(p).size < 1_000_000) out.push(p);
	}
	return out;
}

export async function detect(dir: string): Promise<Detection> {
	const files = fs.readdirSync(dir).sort();
	const d: Detection = { template: null, languages: [], services: [], unclassified: [], reasons: [] };
	const used = new Set<string>();

	for (const [re, lang] of MANIFESTS) {
		const hit = files.find(f => re.test(f));
		if (hit && !d.languages.includes(lang)) {
			d.languages.push(lang);
			d.reasons.push(`${hit} -> ${lang}`);
		}
		files.filter(f => re.test(f)).forEach(f => used.add(f));
	}

	if (d.languages.includes('node')) {
		const pkg = JSON.parse(read(dir, 'package.json') || '{}');
		const pm = await detectPackageManager({ cwd: dir, stopDir: dir });
		const deps = { ...pkg.dependencies, ...pkg.devDependencies };
		const nodeSpec = read(dir, '.nvmrc') || read(dir, '.node-version') || pkg.engines?.node || '';
		d.node = {
			version: major(nodeSpec),
			agent: pm?.name ?? 'npm',
			agentVersion: pm?.version,
			typescript: 'typescript' in deps || files.includes('tsconfig.json'),
		};
		['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'tsconfig.json', '.nvmrc', '.node-version'].forEach(f => used.add(f));
		d.reasons.push(`package manager: ${d.node.agent}${d.node.agentVersion ? '@' + d.node.agentVersion : ''}`);
	}

	if (d.languages.includes('python')) {
		const pyproject = read(dir, 'pyproject.toml');
		const pySpec = read(dir, '.python-version') || pyproject.match(/requires-python\s*=\s*["']([^"']+)/)?.[1] || '';
		const requirements = files.find(f => /^requirements.*\.txt$/.test(f));
		d.python = {
			version: minor(pySpec),
			tool: files.includes('uv.lock') ? 'uv' : files.includes('poetry.lock') || /\[tool\.poetry\]/.test(pyproject) ? 'poetry' : 'pip',
			requirements,
		};
		['poetry.lock', '.python-version'].forEach(f => used.add(f));
		d.reasons.push(`python tool: ${d.python.tool}`);
	}

	// No manifest: fall back to file statistics, as DevPod does.
	if (d.languages.length === 0) {
		const result = await linguist.analyseFolders(sample(dir), { offline: true, categories: ['programming'] }).catch(() => null);
		const top = Object.entries(result?.languages.results ?? {})
			.filter(([name]) => name in LANGUAGE_TEMPLATE)
			.sort((a, b) => b[1].bytes - a[1].bytes)[0];
		if (top) {
			d.template = LANGUAGE_TEMPLATE[top[0]];
			d.reasons.push(`no manifest; most code is ${top[0]}`);
		}
	} else {
		const primary = d.languages[0];
		d.template = primary === 'node' ? (d.node!.typescript ? 'typescript-node' : 'javascript-node') : primary;
	}

	// Services, from dependency names and existing compose files.
	const compose = files.filter(f => /^(docker-)?compose.*\.ya?ml$/.test(f)).map(f => read(dir, f)).join('\n');
	const deps = [read(dir, 'package.json'), read(dir, 'pyproject.toml'), d.python?.requirements ? read(dir, d.python.requirements) : ''].join('\n');
	if (/["'\s](pg|postgres|psycopg2?|psycopg|psycopg\[[^\]]*\]|psycopg2-binary|asyncpg|pgvector)["'\s>=<~^\[]/.test(deps) || /image:\s*\S*(postgres|pgvector)/.test(compose)) {
		d.services.push(/pgvector/.test(deps + compose) ? 'pgvector' : 'postgres');
	}
	if (/["'\s](redis|ioredis|rq|bullmq)["'\s>=<~^\[]/.test(deps) || /image:\s*\S*redis/.test(compose)) {
		d.services.push('redis');
	}
	if (d.services.length) d.reasons.push(`services: ${d.services.join(', ')}`);

	d.unclassified = files.filter(f => !used.has(f) && UNHANDLED.test(f) && !/^(docker-)?compose/.test(f));
	return d;
}
