// Template apply logic copied from devcontainers/cli
// src/spec-configuration/containerTemplatesOCI.ts @ bfe9d31184e23124e42c339bac815e14aa9cc5c2
// Copyright (c) Microsoft Corporation. MIT License.
// Changes: reads templates from vendor/ instead of an OCI registry; no logger; sync fs.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as jsonc from 'jsonc-parser';

export interface TemplateOptions {
	[name: string]: string;
}
export interface TemplateFeatureOption {
	id: string;
	options: Record<string, boolean | string | undefined>;
}

const VENDOR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'vendor', 'templates');

export function templateMetadata(id: string): { options?: Record<string, { type: string; default?: string | boolean; proposals?: string[] }> } {
	return JSON.parse(fs.readFileSync(path.join(VENDOR, id, 'devcontainer-template.json'), 'utf8'));
}

// Returns template files (relative path -> contents) with options substituted.
export function renderTemplate(id: string, userSelectedOptions: TemplateOptions): Map<string, string> {
	// Auto-replace default values for values not provided by user.
	const templateOptions = templateMetadata(id).options ?? {};
	for (const templateOptionKey of Object.keys(templateOptions)) {
		if (userSelectedOptions[templateOptionKey] === undefined) {
			const _default = templateOptions[templateOptionKey].default;
			if (_default) {
				userSelectedOptions[templateOptionKey] = _default.toString();
			}
		}
	}

	// Scan all template files and replace any templated values.
	const files = new Map<string, string>();
	const dir = path.join(VENDOR, id, '.devcontainer');
	for (const f of fs.readdirSync(dir).sort()) {
		files.set(f, replaceTemplatedValues(fs.readFileSync(path.join(dir, f), 'utf8'), userSelectedOptions));
	}
	return files;
}

function replaceTemplatedValues(template: string, options: TemplateOptions) {
	const pattern = /\${templateOption:\s*(\w+?)\s*}/g; // ${templateOption:XXXX}
	return template.replace(pattern, (_, token) => {
		return options[token] || '';
	});
}

export function addFeatures(newFeatures: TemplateFeatureOption[], configText: string): string {
	const configObject = jsonc.parse(configText);
	let updatedText = configText;

	// Add the features property if it doesn't exist.
	if (!configObject.features) {
		const edits = jsonc.modify(updatedText, ['features'], {}, { formattingOptions: {} });
		updatedText = jsonc.applyEdits(updatedText, edits);
	}

	for (const newFeature of newFeatures) {
		let edits: jsonc.Edit[] = [];
		const propertyPath = ['features', newFeature.id];

		edits = edits.concat(
			jsonc.modify(updatedText, propertyPath, newFeature.options ?? {}, { formattingOptions: {} }
			));

		updatedText = jsonc.applyEdits(updatedText, edits);
	}
	return updatedText;
}
