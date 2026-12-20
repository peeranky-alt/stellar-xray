import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { checkTarget, classifyTarget } from "../src/risk.js";
import { parseProof, makeProof, verifyProof, paymentRequirements } from "../src/payment.js";
import { createApp } from "../src/server.js";

test("classifies targets", () => {
  assert.equal(classifyTarget("G" + "A".repeat(55)), "stellar-account");
  assert.equal(classifyTarget("0x" + "a".repeat(40)), "evm-contract");
  assert.equal(classifyTarget("USDC:G" + "A".repeat(55)), "stellar-asset");
  assert.equal(classifyTarget("not-an-address"), "invalid");
});

test("verified honeypot stays BLOCK", () => {
  const r = checkTarget("0xd83f127e0a659bb621190a1c58db68a089d82fc4");
  assert.equal(r.verdict, "BLOCK");
  assert.ok(r.findings.some((f) => f.evidence.includes("verified-honeypot")));
});

test("clawback issuer is CAUTION, clean asset CLEAR", () => {
  const issuer = "G" + "B".repeat(55);
  assert.equal(checkTarget(`TOKEN:${issuer}`, { issuerFlags: { clawbackEnabled: true } }).verdict, "CAUTION");
  assert.equal(checkTarget(`TOKEN:${issuer}`, { issuerFlags: {}, liquidityUsd: 50000 }).verdict, "CLEAR");
  assert.equal(checkTarget("TOKEN:notanissuer").verdict, "BLOCK");
});

test("payment gate: requirements, proof, underpay, wrong network", async () => {
  assert.equal(paymentRequirements("/check").accepts[0].network, "stellar-testnet");
  const proof = parseProof(makeProof("sim-" + "b".repeat(60)));
  assert.equal((await verifyProof(proof)).ok, true);
  assert.equal((await verifyProof({ ...proof, amount: "0.01" })).ok, false);
  assert.equal((await verifyProof({ ...proof, network: "stellar-mainnet" })).ok, false);
  assert.equal(parseProof("garbage"), null);
});

test("horizon mode verifies payment operation, rejects wrong payee", async () => {
  const payTo = "G" + "C".repeat(55);
  const payer = "G" + "D".repeat(55);
  const proof = parseProof(makeProof("c".repeat(64), payer));
  const horizon = (to) => async (url) => ({
    ok: true,
    json: async () => url.includes("/operations")
      ? { _embedded: { records: [{ type: "payment", asset_type: "native", from: payer, to, amount: "0.1000000" }] } }
      : { successful: true, ledger: 123 },
  });
  const opts = { horizonUrl: "https://horizon-testnet.stellar.org", payTo };
  const r = await verifyProof(proof, { ...opts, fetchFn: horizon(payTo) });
  assert.deepEqual([r.ok, r.mode, r.ledger, r.payer], [true, "testnet-horizon", 123, payer]);
  const wrong = await verifyProof(proof, { ...opts, fetchFn: horizon("G" + "E".repeat(55)) });
  assert.equal(wrong.ok, false);
});

let server, base;
before(async () => { server = createApp().listen(0); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

test("HTTP: 402 unpaid, 200 paid with receipt + txHash, receipt fetchable", async () => {
  let r = await fetch(`${base}/check`, { method: "POST", body: JSON.stringify({ target: "0x" + "a".repeat(40) }) });
  assert.equal(r.status, 402);
  r = await fetch(`${base}/check`, {
    method: "POST",
    headers: { "x-payment": makeProof("sim-" + "d".repeat(60)) },
    body: JSON.stringify({ target: "0x" + "a".repeat(40) }),
  });
  assert.equal(r.status, 200);
  const receipt = await r.json();
  assert.equal(receipt.payment.txHash, "sim-" + "d".repeat(60));
  assert.equal(receipt.verdict, "CLEAR");
  const again = await (await fetch(`${base}/receipts/${receipt.id}`)).json();
  assert.equal(again.id, receipt.id);
});
