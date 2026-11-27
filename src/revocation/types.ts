export type CredentialRevocationStatus = 'REVOKED' | 'ALREADY_REVOKED' | 'FAILED' | 'UNKNOWN' | 'UNSUPPORTED';

export interface CredentialRevocationResult {
  status: CredentialRevocationStatus;
  evidence?: Record<string, unknown>;
}

export interface CredentialRevocationAdapter {
  revoke(input: { issuer: string; credentialId: string; metadata: Record<string, unknown> }): Promise<CredentialRevocationResult>;
}

export class CredentialIssuerError extends Error {
  constructor(message: string, public readonly code: string, public readonly retryable: boolean) {
    super(message);
    this.name = 'CredentialIssuerError';
  }
}
