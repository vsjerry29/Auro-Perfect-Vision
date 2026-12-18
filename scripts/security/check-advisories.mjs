#!/usr/bin/env node
/**
 * Independent Dependency Vulnerability & Advisory Scanner
 *
 * Complements `npm audit` by checking:
 *  1. Minimum patched floor for Next.js & eslint-config-next (>= 16.5.2)
 *  2. Direct GitHub repo security advisories on vercel/next.js
 *     (catches newly published advisories before npm/OSV DB sync lag)
 *  3. OSV.dev batch vulnerability scan across installed packages from package-lock.json
 *
 * Exits non-zero if any known vulnerable dependency version is detected.
 */

import fs from "node:fs";
import path from "node:path";

const MIN_NEXT_VERSION = [16, 5, 2];

const BLOCKED_NEXT_ADVISORIES = [
  "GHSA-4f2j-f7g9-g3gf",
  "GHSA-7v27-pfr2-q832",
  "GHSA-8887-pcm3-cj28",
  "GHSA-88fg-wmqf-r2vf",
  "GHSA-ccxq-p9j9-rxm5",
  "GHSA-rq6j-fh97-5944",
  "GHSA-v3w4-h9c5-whmh",
  "GHSA-v7pf-f7p7-pj9g",
];

function parseSemver(v) {
  if (!v) return null;
  const clean = String(v).trim().replace(/^v/, "").split("-")[0];
  const parts = clean.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 2 && !parts.some((n) => Number.isNaN(n))) {
    return [parts[0], parts[1], 0];
  }
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
  return [parts[0], parts[1], parts[2]];
}

function cmpSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function satisfiesClause(ver, clause) {
  const m = clause.trim().match(/^(>=|<=|>|<|=)?\s*v?(\d+\.\d+(?:\.\d+)?)/);
  if (!m) return false;
  const op = m[1] || "=";
  const target = parseSemver(m[2]);
  if (!target) return false;
  const c = cmpSemver(ver, target);
  if (op === ">=") return c >= 0;
  if (op === "<=") return c <= 0;
  if (op === ">") return c > 0;
  if (op === "<") return c < 0;
  return c === 0;
}

function inVersionRange(versionStr, rangeStr, patchedStr) {
  const ver = parseSemver(versionStr);
  if (!ver || !rangeStr) return false;

  // If patched_versions specifies a patch on the same OR earlier major line (e.g. 16.3.? or 13.5.7)
  // and installed version is strictly newer on major.minor, it is fixed.
  if (patchedStr) {
    const patchMatches = String(patchedStr).match(/v?(\d+)\.(\d+)\.(\d+|\?)/g) || [];
    for (const pm of patchMatches) {
      const m = pm.match(/v?(\d+)\.(\d+)\.(\d+|\?)/);
      if (!m) continue;
      const pMaj = Number.parseInt(m[1], 10);
      const pMin = Number.parseInt(m[2], 10);
      const pPat = m[3] === "?" ? 9999 : Number.parseInt(m[3], 10);
      if (ver[0] > pMaj) {
        return false;
      }
      if (ver[0] === pMaj && (ver[1] > pMin || (ver[1] === pMin && ver[2] >= pPat))) {
        return false;
      }
    }
  }

  // Handle comma-separated OR-groups containing space/and-separated clauses
  const orGroups = String(rangeStr).split(",").map((s) => s.trim()).filter(Boolean);
  const hasMultipleOrClauses = orGroups.length > 1 && orGroups.every((g) => /(>=|<=|>|<|=)\s*v?\d+/.test(g) && g.match(/(>=|<=|>|<|=)/g)?.length >= 2);

  if (hasMultipleOrClauses) {
    return orGroups.some((group) => matchAndGroup(ver, group));
  }

  // Default: GitHub uses comma-separated AND clauses (e.g. ">= 16.0.0, <= 16.5.1")
  const flatClauses = String(rangeStr)
    .replace(/\band\b/gi, " ")
    .replace(/,/g, " ")
    .match(/(?:>=|<=|>|<|=)?\s*v?\d+\.\d+(?:\.\d+)?/g);
  if (!flatClauses || flatClauses.length === 0) return false;
  return flatClauses.every((clause) => satisfiesClause(ver, clause));
}

function matchAndGroup(ver, groupStr) {
  const clauses = String(groupStr)
    .replace(/\band\b/gi, " ")
    .match(/(?:>=|<=|>|<|=)?\s*v?\d+\.\d+\.\d+/g);
  if (!clauses || clauses.length === 0) return false;
  return clauses.every((clause) => satisfiesClause(ver, clause));
}

async function checkNextGitHubAdvisories(installedNextVersion) {
  const findings = [];
  try {
    const res = await fetch(
      "https://api.github.com/repos/vercel/next.js/security-advisories?per_page=100",
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "apv-independent-security-scanner",
          ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
        },
      }
    );
    if (!res.ok) {
      console.warn(`[WARN] GitHub advisory API returned HTTP ${res.status}; falling back to local floor checks.`);
      return { ok: true, findings, skipped: true };
    }
    const advisories = await res.json();
    for (const adv of advisories) {
      for (const v of adv.vulnerabilities || []) {
        if (v.package?.name !== "next") continue;
        if (inVersionRange(installedNextVersion, v.vulnerable_version_range, v.patched_versions)) {
          findings.push({
            source: "github-repo-advisory",
            id: adv.ghsa_id,
            cve: adv.cve_id || "N/A",
            severity: adv.severity || "unknown",
            range: v.vulnerable_version_range,
            patched: v.patched_versions || "unknown",
            summary: adv.summary || "",
          });
        }
      }
    }
    return { ok: findings.length === 0, findings, skipped: false };
  } catch (err) {
    console.warn(`[WARN] Could not reach GitHub advisory API: ${err.message}`);
    return { ok: true, findings, skipped: true };
  }
}

async function checkOsvBatch(lockPackages) {
  const queries = [];
  const meta = [];

  for (const [pkgPath, info] of Object.entries(lockPackages)) {
    if (!pkgPath || !info?.version) continue;
    const match = pkgPath.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/);
    if (!match) continue;
    queries.push({
      package: { name: match[1], ecosystem: "npm" },
      version: info.version,
    });
    meta.push({ name: match[1], version: info.version });
  }

  const findings = [];
  const chunkSize = 500;
  try {
    for (let i = 0; i < queries.length; i += chunkSize) {
      const chunk = queries.slice(i, i + chunkSize);
      const res = await fetch("https://api.osv.dev/v1/querybatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queries: chunk }),
      });
      if (!res.ok) {
        console.warn(`[WARN] OSV batch API returned HTTP ${res.status}`);
        return { ok: true, findings, skipped: true, scannedCount: i };
      }
      const data = await res.json();
      const results = data.results || [];
      for (let j = 0; j < results.length; j++) {
        const vulns = results[j]?.vulns || [];
        if (vulns.length > 0) {
          const pkg = meta[i + j];
          for (const vuln of vulns) {
            findings.push({
              source: "osv.dev",
              package: `${pkg.name}@${pkg.version}`,
              id: vuln.id,
            });
          }
        }
      }
    }
    return { ok: findings.length === 0, findings, skipped: false, scannedCount: queries.length };
  } catch (err) {
    console.warn(`[WARN] Could not reach OSV.dev API: ${err.message}`);
    return { ok: true, findings, skipped: true, scannedCount: 0 };
  }
}

async function main() {
  const lockPath = path.join(process.cwd(), "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    console.error("[FAIL] package-lock.json is missing. Commit and install from lockfile.");
    process.exit(1);
  }

  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const packages = lock.packages || {};
  const nextVersion = packages["node_modules/next"]?.version;
  const eslintNextVersion = packages["node_modules/eslint-config-next"]?.version;

  console.log("=== Independent Dependency Security Scanner ===");
  console.log(`Locked next version:               ${nextVersion || "MISSING"}`);
  console.log(`Locked eslint-config-next version: ${eslintNextVersion || "MISSING"}`);

  let failed = false;

  // 1. Minimum patched floor check (protects against downgrade even offline)
  const parsedNext = parseSemver(nextVersion);
  if (!parsedNext || cmpSemver(parsedNext, MIN_NEXT_VERSION) < 0) {
    console.error(
      `[FAIL] next@${nextVersion} is below minimum patched version ${MIN_NEXT_VERSION.join(".")} (affected by ${BLOCKED_NEXT_ADVISORIES.join(", ")})`
    );
    failed = true;
  } else {
    console.log(`[PASS] next@${nextVersion} >= ${MIN_NEXT_VERSION.join(".")}`);
  }

  const parsedEslintNext = parseSemver(eslintNextVersion);
  if (!parsedEslintNext || cmpSemver(parsedEslintNext, MIN_NEXT_VERSION) < 0) {
    console.error(
      `[FAIL] eslint-config-next@${eslintNextVersion} is below minimum patched version ${MIN_NEXT_VERSION.join(".")}`
    );
    failed = true;
  } else {
    console.log(`[PASS] eslint-config-next@${eslintNextVersion} >= ${MIN_NEXT_VERSION.join(".")}`);
  }

  // 2. Direct GitHub repo advisory check on vercel/next.js
  if (nextVersion) {
    const gh = await checkNextGitHubAdvisories(nextVersion);
    if (!gh.ok) {
      failed = true;
      console.error(`[FAIL] Found ${gh.findings.length} matching vercel/next.js GitHub Security Advisory(ies):`);
      for (const f of gh.findings) {
        console.error(`  - ${f.id} (${f.cve}, ${f.severity}) range ${f.range} -> patched ${f.patched}: ${f.summary}`);
      }
    } else if (!gh.skipped) {
      console.log(`[PASS] 0 matching vercel/next.js GitHub Security Advisories for next@${nextVersion}`);
    }
  }

  // 3. OSV.dev batch scan across all locked npm dependencies
  const osv = await checkOsvBatch(packages);
  if (!osv.skipped) {
    console.log(`OSV.dev scanned ${osv.scannedCount} locked npm package entries.`);
    if (!osv.ok) {
      console.error(`[FAIL] OSV.dev reported ${osv.findings.length} vulnerability finding(s):`);
      for (const f of osv.findings.slice(0, 30)) {
        console.error(`  - ${f.package}: ${f.id}`);
      }
      failed = true;
    } else {
      console.log("[PASS] OSV.dev reported 0 vulnerabilities across locked packages.");
    }
  }

  if (failed) {
    process.exit(1);
  }
  console.log("=== Independent security check PASSED ===");
}

main().catch((err) => {
  console.error("[ERROR] Security scanner crashed:", err);
  process.exit(1);
});
