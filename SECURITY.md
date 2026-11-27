# Security Policy

## Reporting a vulnerability

Do not open a public issue containing a vulnerability, exploit, credential, private key, or personal data. Until a private security contact is published in the public repository, contact the repository owner through a private channel and include a concise reproduction, affected version/commit, impact, and suggested mitigation.

## Supported versions

Security fixes are applied to the latest supported release. Pre-release tags are development artifacts and should not be exposed to untrusted operators.

## Security boundaries

- Agent producers receive only their own ingestion token and never the operator's Nosana API key.
- Operator/provider credentials must be stored outside source control and encrypted at rest where persisted.
- Production API and UI traffic must use TLS.
- Tenant-scoped routes must enforce membership server-side.
- Never claim raw private-key revocation.
- Never report provider success until the provider state or issuer result is independently confirmed.
- Keep live enforcement disabled until the applicable provider acceptance tests pass.
