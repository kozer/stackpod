#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';
import YAML from 'yaml';
import { addFeatures, renderTemplate, templateMetadata, type TemplateFeatureOption } from './apply.js';
import { FALLBACK, FEATURES, PGVECTOR_IMAGE, POSTGRES_IMAGE, REDIS_IMAGE, SERVICE_TEMPLATE } from './catalog.js';
import { detect, type Detection } from './detect.js';

const set = (text: string, key: string, value: unknown) =>
	jsonc.applyEdits(text, jsonc.modify(text, [key], value, { formattingOptions: { insertSpaces: false, tabSize: 1 } }));

function variant(template: string, version?: string): string | undefined {
	const proposals = templateMetadata(template).options?.imageVariant?.proposals ?? [];
	return proposals.find(p => p === `${version}-trixie`);
}

function installCommands(d: Detection, nodeFeature: boolean): string[] {
	const cmds: string[] = [];
	// The node feature installs pnpm as root (pnpmVersion); npm -g can't replace it as the user.
	if (d.node?.agent === 'pnpm' && nodeFeature) cmds.push('pnpm install');
	else if (d.node) {
		const v = d.node.agentVersion ? `@${d.node.agentVersion}` : '';
		cmds.push({
			npm: 'npm install',
			pnpm: `npm install -g pnpm${v} && pnpm install`,
			yarn: 'corepack enable && yarn install',
			bun: `npm install -g bun${v} && bun install`,
		}[d.node.agent] ?? 'npm install');
	}
	if (d.python) {
		cmds.push({
			uv: 'pipx install uv && uv sync',
			poetry: 'pipx install poetry && poetry install',
			pip: d.python.requirements ? `pip install --user -r ${d.python.requirements}` : 'pip install --user -e .',
		}[d.python.tool]);
	}
	if (d.template === 'go') cmds.push('go mod download');
	if (d.template === 'rust') cmds.push('cargo fetch');
	return cmds;
}

export function generate(d: Detection): Map<string, string> {
	if (!d.template) {
		return new Map([['devcontainer.json', JSON.stringify(FALLBACK, null, '\t') + '\n']]);
	}

	const isNode = d.template.endsWith('-node');
	const want = isNode ? d.node?.version : d.template === 'python' ? d.python?.version : undefined;
	const imageVariant = variant(d.template, want);
	const features: TemplateFeatureOption[] = [];
	if (want && !imageVariant) features.push({ id: isNode ? FEATURES.node : FEATURES.python, options: { version: want } });
	if (d.node && !isNode) features.push({ id: FEATURES.node, options: { version: d.node.version ?? 'lts' } });
	if (d.python && d.template !== 'python') features.push({ id: FEATURES.python, options: { version: d.python.version ?? 'latest' } });

	const primary = renderTemplate(d.template, imageVariant ? { imageVariant } : {});
	let files = primary;

	if (d.services.length) {
		const config = jsonc.parse(primary.get('devcontainer.json')!);
		const image = config.image ?? primary.get('Dockerfile')?.match(/^FROM\s+(\S+)/m)?.[1];
		files = renderTemplate(SERVICE_TEMPLATE, isNode && imageVariant ? { imageVariant } : {});
		files.set('Dockerfile', files.get('Dockerfile')!.replace(/^FROM\s+\S+/m, `FROM ${image}`));
		files.set('devcontainer.json', set(files.get('devcontainer.json')!, 'name', `${config.name} & ${d.services.join(' & ')}`));

		const compose = YAML.parseDocument(files.get('docker-compose.yml')!);
		compose.setIn(['services', 'db', 'image'], d.services.includes('pgvector') ? PGVECTOR_IMAGE : POSTGRES_IMAGE);
		if (!d.services.some(s => s === 'postgres' || s === 'pgvector')) {
			compose.deleteIn(['services', 'db']);
			compose.deleteIn(['services', 'app', 'depends_on', 'db']);
			compose.deleteIn(['volumes', 'postgres-data']);
		}
		if (d.services.includes('redis')) {
			compose.setIn(['services', 'redis'], { image: REDIS_IMAGE, restart: 'unless-stopped', networks: ['app-network'] });
			compose.setIn(['services', 'app', 'depends_on', 'redis'], { condition: 'service_started' });
		}
		files.set('docker-compose.yml', compose.toString());
	}

	const nodeFeature = features.find(f => f.id === FEATURES.node);
	if (nodeFeature && d.node?.agent === 'pnpm') nodeFeature.options = { ...nodeFeature.options, pnpmVersion: d.node.agentVersion ?? 'latest' };
	let config = files.get('devcontainer.json')!;
	if (features.length) config = addFeatures(features, config);
	const cmds = installCommands(d, !!nodeFeature);
	if (cmds.length) config = set(config, 'postCreateCommand', cmds.join(' && '));
	files.set('devcontainer.json', config);
	return files;
}

async function main(argv: string[]) {
	const flags = new Set(argv.filter(a => a.startsWith('--')));
	const [cmd, target = '.'] = argv.filter(a => !a.startsWith('--'));
	if (cmd !== 'init') {
		console.error('usage: stackpod init [dir] [--dry-run] [--json] [--force]');
		return 2;
	}
	const dir = path.resolve(target);
	const d = await detect(dir);
	const files = generate(d);

	if (flags.has('--json')) {
		console.log(JSON.stringify({ detection: d, files: Object.fromEntries(files) }, null, 2));
	} else {
		console.log(`template: ${d.template ?? `none (fallback ${FALLBACK.image})`}`);
		d.reasons.forEach(r => console.log(`  ${r}`));
		if (d.unclassified.length) console.log(`not handled, edit .devcontainer/ by hand for: ${d.unclassified.join(', ')}`);
	}
	if (flags.has('--dry-run')) return 0;

	const out = path.join(dir, '.devcontainer');
	if (fs.existsSync(out) && !flags.has('--force')) {
		console.error(`${out} exists; use --force to overwrite`);
		return 1;
	}
	fs.mkdirSync(out, { recursive: true });
	for (const [name, text] of files) fs.writeFileSync(path.join(out, name), text);
	if (!flags.has('--json')) console.log(`wrote ${[...files.keys()].map(f => '.devcontainer/' + f).join(', ')}`);
	return 0;
}

process.exitCode = await main(process.argv.slice(2));
