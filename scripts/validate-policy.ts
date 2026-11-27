import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { PolicyDefinitionSchema } from '../src/policies/schema.js';

const path = process.argv[2];
if (!path) {
  console.error('Usage: npm run policy:validate -- policies/safe-trading-agent.yaml');
  process.exit(2);
}

try {
  const source = await readFile(path, 'utf8');
  const candidate: unknown = parse(source);
  const result = PolicyDefinitionSchema.safeParse(candidate);
  if (!result.success) {
    console.error(result.error.format());
    process.exit(1);
  }
  console.log(`Valid policy: ${path}`);
  console.log(`Rules: ${result.data.rules.length}`);
  for (const rule of result.data.rules) console.log(`- ${rule.rule_id} (${rule.type}) -> ${rule.action}`);
} catch (error) {
  console.error('Policy validation failed:', error);
  process.exit(1);
}
