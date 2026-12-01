# ADR-0007: PaymentGateway abstraction with an SSLCommerz adapter

- **Status:** Accepted
- **Date:** 2026-12-01 (gateway selection: SSLCommerz — charter decision)
- **Related:** `docs/04-system-architecture.md` §3.7, `docs/03-domain-rules.md` BR-050…055, BR-064

## Context

Booking and payment state machines must not embed a vendor SDK's shapes. Payments must be testable without network access, and the IPN/validation flow must be the only path to `CONFIRMED`.

## Decision

1. Define a module-level interface `PaymentGateway` with four operations:
   - `createSession(booking) → { sessionKey, redirectUrl }`
   - `validate(callback) → VerifiedPayment | Invalid`
   - `refund(payment, amountMinor) → RefundAck`
   - `parseIpn(raw) → GatewayEvent`
2. Ship one adapter: `gateways/sslcommerz/` containing all SSLCommerz specifics (endpoint URLs, payload field names, signature rules, sandbox/production config).
3. Booking/Payment services depend only on the interface; unit tests use an in-memory `FakeGateway`.
4. State-machine invariants enforced in the payments module regardless of adapter: `AWAITING_GATEWAY → VERIFIED_SUCCESS` only via `validate()` success with amount/currency equality (BR-050/051), idempotency by `gatewayTxnId` (BR-053), refund attempts idempotent (BR-066).
5. Refund path: `cancellation` module → `PaymentGateway.refund()` with retry/backoff; failure → `REFUND_FAILED` surfaced to Support/Admin.

## Alternatives considered

1. **Call SSLCommerz directly in the booking service** — fewest files; rejected: untestable offline, vendor leakage into domain logic, swapping providers means rewriting state handling.
2. **Generic multi-provider platform (retry, fallback provider, ledger)** — rejected: no second provider exists; violates AGENTS 7 (speculative abstraction).

## Consequences

+ Domain logic vendor-free and unit-testable; a future provider = one new adapter (interface revision possible then — accepted).
− Abstraction shaped to SSLCommerz's session+IPN model; may need extension for a materially different provider.
− Actual API contract and sandbox credentials outstanding (MQ-044).
