import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { IngestEventSchema } from '../src/events/schema.js';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const fixturePath = argument('--file');
const ingestionUrl = process.env.INGESTION_URL || 'http://127.0.0.1:3000/v1/events';
const producerToken = process.env.PRODUCER_TOKEN;
const repeat = Number(argument('--repeat') ?? '1');

if (!fixturePath || !producerToken) {
  console.error('Usage: PRODUCER_TOKEN=... [INGESTION_URL=...] npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json [--repeat 2]');
  process.exit(2);
}
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 5) {
  console.error('--repeat must be an integer from 1 to 5');
  process.exit(2);
}
let parsedIngestionUrl: URL;
try { parsedIngestionUrl = new URL(ingestionUrl); }
catch { console.error('INGESTION_URL must be a valid URL'); process.exit(2); }
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
if (parsedIngestionUrl.protocol !== 'https:' && !(parsedIngestionUrl.protocol === 'http:' && localHosts.has(parsedIngestionUrl.hostname))) {
  console.error('INGESTION_URL must use HTTPS outside localhost development');
  process.exit(2);
}

const source: unknown = JSON.parse(await readFile(resolve(process.cwd(), fixturePath), 'utf8'));
const fixtures = Array.isArray(source) ? source : [source];
const events = fixtures.map((candidate, index) => {
  const parsed = IngestEventSchema.safeParse(candidate);
  if (!parsed.success) throw new Error(`Fixture ${index + 1} is invalid: ${parsed.error.message}`);
  return parsed.data;
});

let failures = 0;
for (const event of events) {
  for (let attempt = 1; attempt <= repeat; attempt++) {
    const response = await fetch(ingestionUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${producerToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(15_000)
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    console.log(JSON.stringify({ event_id: event.event_id, attempt, http_status: response.status, status: payload.status ?? payload.error ?? 'unknown' }));
    if (!response.ok) failures++;
  }
}
if (failures) {
  console.error(`${failures} fixture submission(s) failed.`);
  process.exit(1);
}
console.log(`Submitted ${events.length} fixture(s), ${repeat} time(s) each. Repeated sends intentionally retain the original event_id to exercise deduplication.`);
