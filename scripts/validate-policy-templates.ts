import { readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parse } from 'yaml';
import { PolicyDefinitionSchema } from '../src/policies/schema.js';

const directory = resolve(process.cwd(), 'policies/templates');
const files = (await readdir(directory)).filter(name => name.endsWith('.yaml') || name.endsWith('.yml')).sort();
if (!files.length) {
  console.error(`No policy templates found in ${directory}`);
  process.exit(1);
}
let failed = 0;
for (const file of files) {
  try {
    const candidate: unknown = parse(await readFile(join(directory, file), 'utf8'));
    const result = PolicyDefinitionSchema.safeParse(candidate);
    if (!result.success) {
      failed++;
      console.error(`INVALID ${file}`);
      console.error(result.error.format());
      continue;
    }
    console.log(`VALID ${file}: ${result.data.rules.length} rules`);
  } catch (error) {
    failed++;
    console.error(`INVALID ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) process.exit(1);
console.log(`Validated ${files.length} policy templates.`);
