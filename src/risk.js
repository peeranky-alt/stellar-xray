// Contract X-ray / TrapCheck-style risk checks, adapted for Stellar assets
// and cross-chain contract addresses an agent may be asked to pay or trust.
// Every finding carries evidence; verdicts are BLOCK / CAUTION / CLEAR.
// A verified flag stays flagged until a sell/transfer simulation clears it.

export const KNOWN_FLAGS = new Map([
  // Verified honeypot from live audits (2026-11-13): stays BLOCK.
  ["0xd83f127e0a659bb621190a1c58db68a089d82fc4", { flag: "verified-honeypot", detail: "Verified honeypot in live audit; sell simulation has not cleared it" }],
  ["0x62d0fd7f814460a53b57c7e94dfbf03204abedac", { flag: "audit-level-3", detail: "Project sold 50% of supply in 1h; LP team-held/removable; tax modifiable" }],
]);

const STELLAR_ACCOUNT = /^G[A-Z2-7]{55}$/;
const STELLAR_CONTRACT = /^C[A-Z2-7]{55}$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function classifyTarget(target) {
  if (typeof target !== "string" || !target.trim()) return "invalid";
  const t = target.trim();
  if (STELLAR_ACCOUNT.test(t)) return "stellar-account";
  if (STELLAR_CONTRACT.test(t)) return "stellar-contract";
  if (EVM_ADDRESS.test(t)) return "evm-contract";
  if (/^[A-Za-z0-9]{1,12}[:/]/.test(t)) return "stellar-asset"; // CODE:ISSUER or CODE/ISSUER
  return "invalid";
}

export function checkTarget(target, context = {}) {
  const findings = [];
  const kind = classifyTarget(target);
  const t = typeof target === "string" ? target.trim() : "";

  if (kind === "invalid") {
    findings.push({ check: "address-format", severity: "block", evidence: `Target "${t}" matches no Stellar account/contract, EVM address, or CODE:ISSUER asset format` });
    return verdict(findings, kind);
  }
  findings.push({ check: "address-format", severity: "ok", evidence: `Valid ${kind} format` });

  const known = KNOWN_FLAGS.get(t.toLowerCase());
  if (known) {
    findings.push({ check: "known-flag-registry", severity: "block", evidence: `${known.flag}: ${known.detail}` });
  } else {
    findings.push({ check: "known-flag-registry", severity: "ok", evidence: "Not in verified-flag registry" });
  }

  if (kind === "stellar-asset") {
    const issuer = t.split(/[:/]/)[1] || "";
    if (!STELLAR_ACCOUNT.test(issuer)) {
      findings.push({ check: "issuer-format", severity: "block", evidence: "Asset issuer is not a valid Stellar account; asset cannot be trusted" });
    } else {
      findings.push({ check: "issuer-format", severity: "ok", evidence: "Issuer is a valid Stellar account" });
    }
    // Issuer flags an agent must surface before paying (supplied by caller /
    // Horizon lookup in live mode): auth-revocable / clawback can freeze funds.
    if (context.issuerFlags?.authRevocable) findings.push({ check: "issuer-flags", severity: "caution", evidence: "Issuer has AUTH_REVOCABLE: trustlines can be frozen" });
    if (context.issuerFlags?.clawbackEnabled) findings.push({ check: "issuer-flags", severity: "caution", evidence: "Issuer has clawback enabled: balances can be clawed back" });
    if (context.issuerFlags && !context.issuerFlags.authRevocable && !context.issuerFlags.clawbackEnabled) {
      findings.push({ check: "issuer-flags", severity: "ok", evidence: "No revocable/clawback issuer flags" });
    }
  }

  if (context.liquidityUsd !== undefined) {
    if (context.liquidityUsd < 1000) findings.push({ check: "liquidity", severity: "caution", evidence: `Liquidity $${context.liquidityUsd} is thin; exit may fail` });
    else findings.push({ check: "liquidity", severity: "ok", evidence: `Liquidity $${context.liquidityUsd}` });
  }
  if (context.holderConcentrationPct !== undefined && context.holderConcentrationPct > 50) {
    findings.push({ check: "holder-concentration", severity: "caution", evidence: `Top holders control ${context.holderConcentrationPct}% of supply` });
  }
  return verdict(findings, kind);
}

function verdict(findings, kind) {
  const level = findings.some((f) => f.severity === "block") ? "BLOCK"
    : findings.some((f) => f.severity === "caution") ? "CAUTION" : "CLEAR";
  const score = Math.max(0, 100 - findings.reduce((s, f) => s + (f.severity === "block" ? 60 : f.severity === "caution" ? 20 : 0), 0));
  return { kind, verdict: level, score, findings };
}
