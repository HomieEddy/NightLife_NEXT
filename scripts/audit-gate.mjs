#!/usr/bin/env node
// CI dependency gate: fail on high or critical advisories, except packages on
// the time-limited allowlist below. Reads `npm audit --json` output from a file.
//
// Usage: npm audit --json > audit.json; node scripts/audit-gate.mjs audit.json
//
// Each allowlisted package needs a major-version upgrade or a react-email change
// that is not done yet (see the PR that added this file). The allowlist expires
// on EXPIRES: after that date the gate fails again until the list is updated.

import { readFileSync } from "node:fs";

const EXPIRES = "2027-03-31";
const ALLOWED = {
  "@prisma/config": "needs prisma 8",
  prisma: "needs prisma 8",
  mysql2: "needs prisma 8 (transitive)",
  effect: "needs prisma 8 (transitive)",
  "react-email": "no fix within react-email 6",
  "@react-email/components": "no fix in current range",
  "@react-email/render": "no fix in current range",
  "html-to-text": "no fix in current range",
  htmlparser2: "no fix in current range",
  domutils: "no fix in current range",
};

const file = process.argv[2];
if (!file) {
  console.error("usage: audit-gate.mjs <audit.json>");
  process.exit(2);
}

const report = JSON.parse(readFileSync(file, "utf8"));
const vulns = report.vulnerabilities ?? {};
const expired = new Date() > new Date(`${EXPIRES}T23:59:59Z`);

const blocking = [];
const allowed = [];
for (const [name, v] of Object.entries(vulns)) {
  if (v.severity !== "high" && v.severity !== "critical") continue;
  if (ALLOWED[name] && !expired) allowed.push(`${v.severity} ${name} (${ALLOWED[name]})`);
  else blocking.push(`${v.severity} ${name}`);
}

if (allowed.length) {
  console.log(`Allowlisted until ${EXPIRES}:\n  ${allowed.join("\n  ")}`);
}
if (expired) console.log(`Allowlist expired on ${EXPIRES}; all high advisories block.`);
if (blocking.length) {
  console.error(`Blocking high or critical advisories:\n  ${blocking.join("\n  ")}`);
  process.exit(1);
}
console.log("Audit gate passed.");
