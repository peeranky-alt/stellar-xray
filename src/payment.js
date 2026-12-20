// x402-style payment gate for Stellar testnet. No mainnet funds, no secrets.
// Unpaid request -> HTTP 402 with payment requirements (x402 "accepts").
// Paid request carries X-PAYMENT header: base64 JSON proof
//   { txHash, network: "stellar-testnet", amount, asset, payer }
// Simulation mode (default): proof is structurally validated and the tx hash
// is recorded on the receipt. Testnet mode (STELLAR_HORIZON_URL set): the tx
// is verified against Horizon before the check runs.

export const PRICE = process.env.PRICE_XLM || "0.10";
export const PAY_TO = process.env.PAY_TO || "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"; // placeholder testnet payee; set PAY_TO to a real testnet account
export const NETWORK = "stellar-testnet";

export function paymentRequirements(resource) {
  return {
    x402Version: 1,
    error: "payment required",
    accepts: [{
      scheme: "exact",
      network: NETWORK,
      maxAmountRequired: PRICE,
      asset: "XLM",
      payTo: PAY_TO,
      resource,
      description: "One Contract X-ray due-diligence check",
      mimeType: "application/json",
      maxTimeoutSeconds: 120,
    }],
  };
}

export function parseProof(header) {
  if (!header) return null;
  try {
    const proof = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    if (!proof.txHash || typeof proof.txHash !== "string") return null;
    return proof;
  } catch { return null; }
}

export function makeProof(txHash, payer = "agent") {
  return Buffer.from(JSON.stringify({ txHash, network: NETWORK, amount: PRICE, asset: "XLM", payer })).toString("base64");
}

export async function verifyProof(proof, { horizonUrl = process.env.STELLAR_HORIZON_URL, fetchFn = fetch, payTo = PAY_TO } = {}) {
  if (!proof) return { ok: false, reason: "missing X-PAYMENT proof" };
  if (proof.network !== NETWORK) return { ok: false, reason: `wrong network: ${proof.network}` };
  if (!/^[0-9a-fA-F]{64}$/.test(proof.txHash) && !proof.txHash.startsWith("sim-")) {
    return { ok: false, reason: "txHash must be a 64-char hex hash (or sim-… in simulation)" };
  }
  if (Number(proof.amount) < Number(PRICE)) return { ok: false, reason: `underpaid: ${proof.amount} < ${PRICE} XLM` };
  if (!horizonUrl) return { ok: true, mode: "simulation", txHash: proof.txHash };
  try {
    const res = await fetchFn(`${horizonUrl.replace(/\/$/, "")}/transactions/${proof.txHash}`);
    if (!res.ok) return { ok: false, reason: `Horizon: tx not found (${res.status})` };
    const tx = await res.json();
    if (!tx.successful) return { ok: false, reason: "Horizon: tx not successful" };
    // A successful tx alone is not payment: require a native-XLM payment
    // operation inside it, to PAY_TO, for at least the quoted price.
    const opsRes = await fetchFn(`${horizonUrl.replace(/\/$/, "")}/transactions/${proof.txHash}/operations?limit=100`);
    if (!opsRes.ok) return { ok: false, reason: `Horizon: operations not found (${opsRes.status})` };
    const ops = (await opsRes.json())?._embedded?.records || [];
    const payment = ops.find((op) =>
      op.type === "payment" && op.asset_type === "native" &&
      op.to === payTo && Number(op.amount) >= Number(PRICE) &&
      (!/^G[A-Z2-7]{55}$/.test(proof.payer || "") || op.from === proof.payer));
    if (!payment) return { ok: false, reason: `Horizon: no ${PRICE}+ XLM payment to PAY_TO in tx` };
    return { ok: true, mode: "testnet-horizon", txHash: proof.txHash, ledger: tx.ledger, payer: payment.from, amountPaid: payment.amount };
  } catch (e) {
    return { ok: false, reason: `Horizon unreachable: ${e.message}` };
  }
}
