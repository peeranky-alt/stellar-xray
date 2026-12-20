# Stellar X-ray — pay-per-check due-diligence agent

Stellar Hacks: Full Orbit entry. An agent-native service: other agents (or
traders) pay per check via an x402-style payment gate on Stellar testnet and
get an evidence-cited risk verdict before they spend, sign, or trust a token.

Reuses the Contract X-ray / TrapCheck check concept: every finding carries
evidence, verdicts are `BLOCK / CAUTION / CLEAR`, and a verified flag stays
flagged until a sell/transfer simulation clears it.

## How it works

1. `POST /check` without payment → **HTTP 402** with x402 payment
   requirements (`accepts`: exact scheme, `stellar-testnet`, 0.10 XLM).
2. Caller pays on Stellar testnet and retries with an `X-PAYMENT` header
   (base64 JSON proof: `{txHash, network, amount, asset, payer}`).
3. Service verifies the proof — structurally in simulation mode, or against
   Horizon when `STELLAR_HORIZON_URL` is set (successful tx **and** a native
   XLM payment operation to `PAY_TO` for at least the quoted price, from the
   claimed payer; a successful tx alone is not accepted as payment) — runs
   the checks, and returns
   a **receipt**: verdict, score, findings with evidence, and the payment
   `txHash` a judge can verify on testnet.
4. `GET /receipts/:id` re-fetches any receipt. `GET /price`, `GET /health`.

## Checks

- Address format: Stellar account/contract, EVM contract, `CODE:ISSUER` asset
- Verified-flag registry (known honeypots/audit-level-3 stay BLOCK)
- Stellar issuer flags: `AUTH_REVOCABLE` / clawback → CAUTION (funds can freeze)
- Liquidity depth and holder concentration (caller/Horizon-supplied context)

## Run

```bash
npm test        # 6 tests
npm run demo    # unpaid 402 -> simulated payment -> BLOCK verdict + receipt
npm start       # PORT=4020
```

## Testnet-live mode

```bash
PAY_TO=GAE6J2RUH7WN2OB7WTHERIWC5B3UBPKB54AG35LEWSI5G66TLRXOWE4B \
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org \
npm start
```

Demo payee above is a funded Stellar **testnet** account (Friendbot,
2026-12-20); demo payer `GDG536FXSVKK2YF4YAVUCOBJSMBXX4TM7ZPWHQEQ5YWQY45VNY7MZLOF`.
**Live testnet proof (2026-12-20):** 0.10 XLM payment tx
`805e8b7ed13f6601e44c76b0de5096eb23b3c5851849864d7afdc299025391be`,
ledger 6347924 — https://stellar.expert/explorer/testnet/tx/805e8b7ed13f6601e44c76b0de5096eb23b3c5851849864d7afdc299025391be
Service verified it on Horizon and issued a BLOCK receipt for the checked
contract. No mainnet funds, no secrets in code. Simulation proofs use `sim-…` tx hashes
and are labelled `mode: "simulation"` on receipts; Horizon-verified receipts
carry the ledger, payer, and amount paid.

## Honest gaps

- Payment proof is x402-style, not the official x402 facilitator flow yet.
- Issuer-flag/liquidity context is caller-supplied; Horizon/SDEX auto-fetch
  is the next step.
- Receipts are in-memory (restart clears them).
