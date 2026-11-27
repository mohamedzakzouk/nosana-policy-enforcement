import type { CredentialRevocationAdapter } from '../src/revocation/types.js';

/** Test-only fake issuer. It does not revoke a real wallet/session credential. */
export class InMemoryTestIssuer implements CredentialRevocationAdapter {
  private readonly revoked = new Set<string>();
  async revoke(input: {issuer:string;credentialId:string;metadata:Record<string,unknown>}) {
    const key=`${input.issuer}:${input.credentialId}`;
    if(this.revoked.has(key))return {status:'ALREADY_REVOKED' as const,evidence:{issuer:input.issuer,credential_id:input.credentialId,test_issuer:true}};
    this.revoked.add(key);
    return {status:'REVOKED' as const,evidence:{issuer:input.issuer,credential_id:input.credentialId,test_issuer:true}};
  }
  isRevoked(issuer:string,credentialId:string):boolean{return this.revoked.has(`${issuer}:${credentialId}`);}
}
