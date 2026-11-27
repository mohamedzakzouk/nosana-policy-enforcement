/**
 * Credential issuer adapter template.
 *
 * This is NOT a wallet/private-key revoker. Implement only for an issuer that
 * owns and can invalidate the delegated/session credential identifier supplied
 * to revoke(). Never ask this service for the agent's raw private key.
 */
export const REVOCATION_FACTORY_READY = false;

export async function createCredentialRevocationAdapter() {
  return {
    async revoke({ issuer, credentialId, metadata }) {
      // TODO V-12: invoke the issuer's documented revocation API and, where
      // available, perform a follow-up authorization check before returning.
      // Return one of: REVOKED, ALREADY_REVOKED, FAILED, UNKNOWN, UNSUPPORTED.
      // Include non-secret evidence only.
      throw new Error(`No validated revocation adapter configured for issuer ${issuer} (${credentialId})`);
    }
  };
}
