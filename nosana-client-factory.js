/**
 * Copy this file to nosana-client-factory.js in the project root.
 *
 * IMPLEMENT THIS ONE VERSION-SPECIFIC BINDING AGAINST @nosana/kit 2.0.23.
 * Master Reference v1.2 supplies the calls used by the adapter:
 *   client.api.jobs.stop(jobAddress, { idempotencyKey })
 *   client.api.jobs.get(jobAddress)
 *
 * It does not supply a sufficiently precise constructor/authentication example.
 * Confirm the installed SDK's documented constructor and API-key mechanism;
 * do not guess. Return the constructed SDK client from this function.
 */
export const NOSANA_FACTORY_READY = false; // Change to true only after V-01 + SDK factory tests pass.

export async function createNosanaClient({ apiKey }) {
  if (!apiKey) throw new Error('Nosana API key required');
  throw new Error(
    'Complete createNosanaClient using the installed @nosana/kit 2.0.23 constructor and API-key authentication contract before live enforcement.'
  );
}
