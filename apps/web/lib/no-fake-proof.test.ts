/**
 * Real sellers' shops must never show proof the seller didn't earn: built-in reviews or testimonials,
 * invented star ratings, "sold" counts, customer counts, awards or years in business. Real reviews come
 * from the database (verified buyers only). This scans the storefront designs and GumaKart's own
 * landing pages for the patterns that shipped before (Dec 2026) so they can't come back unnoticed.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

const WEB = join(__dirname, "..");
const ROOTS = ["components/storefront", "components/v0-store", "lib/tenant-v0-catalog.ts", "components/marketing", "components/landing"];

function files(path: string): string[] {
  const full = join(WEB, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((name) => files(join(path, name)));
}

const RULES: Array<[string, RegExp]> = [
  ["built-in reviewer or testimonial", /testimonial|STOREFRONT_REVIEW_SEEDS|"Maria (C\.|Santos)"|Maria Santos|Jake R\./i],
  ["customer or guest count", /happy (customers|clients|guests|buyers)|(trusted by|join) (thousands|hundreds)|\b\d[\d,.]*\s*[kK]\+?\s*(customers|clients|guests|buyers|sold)\b/i],
  ["invented star rating", /\b4\.[5-9]\s*★|pseudoRating|pseudoSold/],
  ["awards, team size or years in business", /awards? (achieved|wins)|team members|\d+\s*years? of experience/i],
  ["fake live viewers or countdown", /Watch live|Ends in|\b\d(\.\d)?k<\/span>|>\s*LIVE\s*</],
  ["invented speed or performance claim", /avg\.? checkout|\b\d+\s*min<\/p>/i],
];

describe("storefront designs carry no made-up proof", () => {
  const all = ROOTS.flatMap(files).filter((f) => /\.(tsx?|jsx?|css)$/.test(f));

  it("scans the storefront files", () => assert.ok(all.length > 20, `only ${all.length} files found`));

  for (const [label, pattern] of RULES) {
    it(`no ${label}`, () => {
      const hits = all.flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .map((line, i) => ({ line, i }))
          .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line))
          .map(({ line, i }) => `${relative(WEB, file)}:${i + 1}  ${line.trim().slice(0, 100)}`)
      );
      assert.deepEqual(hits, [], `Found ${label}:\n${hits.join("\n")}`);
    });
  }
});
