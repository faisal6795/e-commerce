// Fails if raw colors or palette classes appear outside the single theme file.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const ROOTS = ["apps/web/app", "apps/web/components", "apps/web/lib"];
const EXT = new Set([".ts", ".tsx", ".css"]);
const RAW = [
  /#[0-9a-fA-F]{3,8}\b/,
  /\b(?:rgb|rgba|hsl|hsla|oklch)\(/,
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|shadow)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/,
];
let bad = 0;
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (EXT.has(extname(p))) {
      readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (RAW.some((r) => r.test(line))) { console.error(`${p}:${i + 1}: ${line.trim()}`); bad++; }
      });
    }
  }
};
ROOTS.forEach((r) => { try { walk(r); } catch {} });
if (bad) { console.error(`\n${bad} raw color(s) found. Use theme tokens from apps/web/theme/theme.css.`); process.exit(1); }
console.log("check:theme ok");
