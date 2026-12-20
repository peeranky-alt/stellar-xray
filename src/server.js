import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { checkTarget } from "./risk.js";
import { paymentRequirements, parseProof, verifyProof, PRICE, NETWORK } from "./payment.js";

export const receipts = new Map();

export function createApp() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body, null, 2)); };

    if (req.method === "GET" && url.pathname === "/health") return json(200, { ok: true, service: "stellar-xray", network: NETWORK });
    if (req.method === "GET" && url.pathname === "/price") return json(200, paymentRequirements("/check"));
    if (req.method === "GET" && url.pathname.startsWith("/receipts/")) {
      const r = receipts.get(url.pathname.slice("/receipts/".length));
      return r ? json(200, r) : json(404, { error: "receipt not found" });
    }
    if (req.method === "POST" && url.pathname === "/check") {
      const proof = parseProof(req.headers["x-payment"]);
      if (!proof) return json(402, paymentRequirements("/check"));
      const paid = await verifyProof(proof);
      if (!paid.ok) return json(402, { ...paymentRequirements("/check"), error: paid.reason });

      let body = "";
      for await (const chunk of req) body += chunk;
      let input;
      try { input = JSON.parse(body || "{}"); } catch { return json(400, { error: "invalid JSON" }); }
      if (!input.target) return json(400, { error: "target required" });

      const result = checkTarget(input.target, input.context || {});
      const receipt = {
        id: randomUUID(),
        issuedAt: new Date().toISOString(),
        target: input.target,
        verdict: result.verdict,
        score: result.score,
        kind: result.kind,
        findings: result.findings,
        payment: { txHash: paid.txHash, amount: PRICE, asset: "XLM", network: NETWORK, mode: paid.mode, ...(paid.ledger ? { ledger: paid.ledger } : {}) },
      };
      receipts.set(receipt.id, receipt);
      return json(200, receipt);
    }
    return json(404, { error: "not found", routes: ["GET /health", "GET /price", "POST /check", "GET /receipts/:id"] });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 4020);
  createApp().listen(port, () => console.log(`stellar-xray listening on :${port} (${NETWORK}, ${PRICE} XLM/check)`));
}
