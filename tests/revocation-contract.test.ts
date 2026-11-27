import { describe, expect, it } from 'vitest';
import type { CredentialRevocationAdapter } from '../src/revocation/types.js';

describe('credential revocation adapter contract',()=>{
 it('accepts issuer-confirmed revocation evidence',async()=>{
  const fake:CredentialRevocationAdapter={revoke:async({issuer,credentialId})=>({status:'REVOKED',evidence:{issuer,credential_id:credentialId,verified:true}})};
  const result=await fake.revoke({issuer:'test-issuer',credentialId:'session-key-001',metadata:{}});
  expect(result.status).toBe('REVOKED');
  expect(result.evidence?.verified).toBe(true);
 });
 it('preserves unsupported as a distinct non-success result',async()=>{
  const fake:CredentialRevocationAdapter={revoke:async()=>({status:'UNSUPPORTED',evidence:{reason:'issuer_has_no_revoke_api'}})};
  expect((await fake.revoke({issuer:'x',credentialId:'y',metadata:{}})).status).toBe('UNSUPPORTED');
 });
});
