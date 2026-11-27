# Contributing

Thanks for considering a contribution. Before opening a pull request:

1. Open an issue describing the bug or proposed change.
2. Keep policy evaluation deterministic. Do not add an LLM to the enforcement decision path.
3. Preserve tenant boundaries and secret redaction.
4. Add or update tests for behavior changes, including negative authorization tests where relevant.
5. Run `npm run typecheck`, `npm test`, `npm run build`, `npm run m4:policy-validate`, and `npm run m4:sdk-build`.
6. Update documentation and the Master Reference implementation notes when an interface or guarantee changes.
7. Never submit secrets, production credentials, private keys, seed phrases, customer data, or unsanitized provider responses.

Provider adapters must be version-pinned, isolate provider-specific contracts, and distinguish confirmed, failed, unknown, and partial outcomes. Do not turn undocumented behavior into a product guarantee.

By submitting a contribution, you agree that it is submitted under the project's Apache-2.0 license unless a separate written agreement states otherwise.
