export type DeploymentStrategy = 'standalone' | 'scheduled' | 'infinite' | 'unknown';
export type DeploymentTerminalState = 'STOPPED' | 'STOPPING' | 'RUNNING' | 'UNKNOWN' | string;

export interface DeploymentChildJob {
  address: string;
  state: string | number;
  raw?: unknown;
}

export interface DeploymentSnapshot {
  id: string;
  state: DeploymentTerminalState;
  strategy: DeploymentStrategy;
  childJobs: DeploymentChildJob[];
  raw?: unknown;
}

export interface DeploymentStopResponse {
  outcome: string;
  tx: string | null;
  raw?: unknown;
}

/**
 * Normalized deployment contract. The M3 worker relies only on this contract.
 * The SDK factory must implement it using the exact installed Nosana SDK/API.
 * Child-job enumeration must come from an official/provider-supported read path.
 */
export interface NosanaDeploymentClientPort {
  getDeployment(deploymentId: string): Promise<DeploymentSnapshot>;
  stopDeployment(deploymentId: string): Promise<DeploymentStopResponse>;
  getJobState(jobAddress: string): Promise<string | number>;
}

export interface NosanaDeploymentClientFactory {
  create(input: { apiKey: string }): Promise<NosanaDeploymentClientPort>;
}

export class DeploymentProviderError extends Error {
  constructor(message: string, public readonly code: string, public readonly retryable: boolean) {
    super(message);
    this.name = 'DeploymentProviderError';
  }
}

export function isDeploymentStopped(state: string): boolean {
  return state.toUpperCase() === 'STOPPED';
}

export function isChildJobTerminal(state: string | number): boolean {
  if (typeof state === 'number') return false; // Numeric job states must be mapped by the SDK factory.
  return ['STOPPED', 'ENDED', 'DELISTED', 'FINISHED', 'FAILED', 'CANCELLED'].includes(state.toUpperCase());
}


export type DeploymentContainmentResult = 'CONFIRMED' | 'PARTIAL' | 'PENDING';
export function evaluateDeploymentContainment(
  deploymentState: string,
  childStates: Array<string | number>
): DeploymentContainmentResult {
  const deploymentStopped = isDeploymentStopped(deploymentState);
  const allChildrenTerminal = childStates.every(isChildJobTerminal);
  if (deploymentStopped && allChildrenTerminal) return 'CONFIRMED';
  const anyChildTerminal = childStates.some(isChildJobTerminal);
  if (deploymentStopped || anyChildTerminal) return 'PARTIAL';
  return 'PENDING';
}
