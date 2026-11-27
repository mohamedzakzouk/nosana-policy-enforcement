import type { NosanaDeploymentClientFactory, NosanaDeploymentClientPort, DeploymentSnapshot, DeploymentStopResponse } from './deployment-types.js';
import { DeploymentProviderError } from './deployment-types.js';

export class NosanaDeploymentAdapter {
  constructor(private readonly factory: NosanaDeploymentClientFactory) {}

  async openSession(apiKey: string): Promise<NosanaDeploymentClientPort> {
    try {
      return await this.factory.create({ apiKey });
    } catch (error) {
      throw new DeploymentProviderError(messageOf(error), 'NOSANA_DEPLOYMENT_CLIENT_INIT_FAILED', false);
    }
  }

  async getDeployment(client: NosanaDeploymentClientPort, deploymentId: string): Promise<DeploymentSnapshot> {
    try {
      const snapshot = await client.getDeployment(deploymentId);
      if (!snapshot.id || !snapshot.state || !Array.isArray(snapshot.childJobs)) {
        throw new DeploymentProviderError('Deployment factory returned an invalid snapshot or omitted child-job enumeration', 'DEPLOYMENT_SNAPSHOT_INVALID', false);
      }
      return snapshot;
    } catch (error) {
      if (error instanceof DeploymentProviderError) throw error;
      throw new DeploymentProviderError(messageOf(error), 'NOSANA_DEPLOYMENT_QUERY_FAILED', isRetryable(error));
    }
  }

  async stopDeployment(client: NosanaDeploymentClientPort, deploymentId: string): Promise<DeploymentStopResponse> {
    try {
      return await client.stopDeployment(deploymentId);
    } catch (error) {
      if (error instanceof DeploymentProviderError) throw error;
      throw new DeploymentProviderError(messageOf(error), 'NOSANA_DEPLOYMENT_STOP_FAILED', isRetryable(error));
    }
  }

  async getJobState(client: NosanaDeploymentClientPort, jobAddress: string): Promise<string | number> {
    try {
      return await client.getJobState(jobAddress);
    } catch (error) {
      if (error instanceof DeploymentProviderError) throw error;
      throw new DeploymentProviderError(messageOf(error), 'NOSANA_CHILD_JOB_QUERY_FAILED', isRetryable(error));
    }
  }
}

function isRetryable(error: unknown): boolean {
  const value = error as { status?: number; statusCode?: number };
  const status = value?.status ?? value?.statusCode;
  return status === undefined || status === 408 || status === 429 || status >= 500;
}
function messageOf(error: unknown): string { return error instanceof Error ? error.message : String(error); }
