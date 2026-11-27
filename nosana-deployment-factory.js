/**
 * M3 provider adapter binding template.
 *
 * Copy to ./nosana-deployment-factory.js in the project root and implement it
 * against the pinned @nosana/kit 2.0.23 SDK plus the current official deployment
 * and child-job query contracts.
 *
 * Required normalized methods:
 * - getDeployment(id): return { id, state, strategy, childJobs:[{address,state}] }
 * - stopDeployment(id): call client.api.deployments.get(id), then deployment.stop()
 * - getJobState(address): return a NORMALIZED string state such as STOPPED/RUNNING
 *
 * Critical: childJobs must represent the complete known set of child jobs that
 * may still consume compute. Do not return [] merely because the deployment
 * response omits children. Obtain the set from an official provider API or an
 * authoritative deployment/job index. If no complete provider-supported list
 * is available, throw; the controller must not falsely confirm containment.
 *
 * This template deliberately does not guess the exact SDK constructor or the
 * deployment child-job listing method. Verify those against the installed SDK
 * and the official provider contract before setting READY=true.
 */
export const DEPLOYMENT_FACTORY_READY = false;

export async function createNosanaDeploymentClient({ apiKey }) {
  if (!apiKey) throw new Error('Nosana API key required');

  // TODO V-03: instantiate the pinned Nosana SDK client using the verified
  // API-key auth mechanism and implement the three normalized methods above.
  // stopDeployment should use the documented flow:
  //   const deployment = await client.api.deployments.get(deploymentId);
  //   await deployment.stop();
  // getDeployment should query deployment state AND complete associated jobs.
  // getJobState should map SDK JobState values into documented string labels.
  throw new Error('Deployment SDK binding not implemented. Live M3 deployment enforcement must remain disabled.');
}
