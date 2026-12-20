// Demo: unpaid -> 402 -> simulated testnet payment -> verdict + receipt.
import { createApp } from "./server.js";
import { makeProof } from "./payment.js";

const server = createApp().listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const target = process.argv[2] || "0xd83f127e0a659bb621190a1c58db68a089d82fc4";
  let r = await fetch(`${base}/check`, { method: "POST", body: JSON.stringify({ target }) });
  console.log("unpaid:", r.status, JSON.stringify((await r.json()).accepts[0]));
  r = await fetch(`${base}/check`, {
    method: "POST",
    headers: { "x-payment": makeProof("sim-" + "a".repeat(60)) },
    body: JSON.stringify({ target }),
  });
  console.log("paid:", r.status, JSON.stringify(await r.json(), null, 2));
  server.close();
});
