import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DASHBOARD_NAV } from "./dashboard-nav";
import { hasTaglish, translate } from "./i18n/dictionary";
import { TL } from "./i18n/tl";
import { SETTINGS_SECTIONS } from "./settings-nav";

/** Screens that are fully in Taglish. Add a file here when you finish translating it. */
const TRANSLATED = [
  "components/admin-shell.tsx",
  "components/auth-layout.tsx",
  "components/login-form.tsx",
  "components/signup-wizard.tsx",
  "components/business-step.tsx",
  "app/onboarding/page.tsx",
  "components/dashboard-view.tsx",
  "components/modules-view.tsx",
  "app/api/modules/route.ts",
];

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("Taglish dictionary", () => {
  it("falls back to English and fills in values", () => {
    assert.equal(translate("tl", "A sentence nobody translated"), "A sentence nobody translated");
    assert.equal(translate("en", "Orders"), "Orders");
    assert.equal(translate("tl", "Step {step} of {total}", { step: 2, total: 5 }), "Step 2 ng 5");
    assert.equal(translate("en", "Step {step} of {total}", { step: 2, total: 5 }), "Step 2 of 5");
  });

  it("keeps every {value} from the English line", () => {
    for (const [english, taglish] of Object.entries(TL)) {
      assert.equal(placeholders(taglish), placeholders(english), `{values} differ for: ${english}`);
    }
  });

  it("covers the whole menu: entries, groups, tabs, pages and settings", () => {
    const menu: string[] = [];
    for (const group of DASHBOARD_NAV) {
      if (group.label) menu.push(group.label);
      for (const item of group.items) {
        menu.push(item.label);
        if (item.description) menu.push(item.description);
        for (const tab of item.tabs ?? []) menu.push(tab.label, ...(tab.pages ?? []).map((page) => page.label));
      }
    }
    for (const section of SETTINGS_SECTIONS) menu.push(section.label, section.description, ...(section.tabs ?? []).map((tab) => tab.label));
    const missing = [...new Set(menu)].filter((text) => !hasTaglish(text));
    assert.deepEqual(missing, [], "menu text without a Taglish line");
  });

  it("covers every sentence the translated screens pass to the translator", () => {
    const missing: string[] = [];
    const unescape = (text: string) => text.replace(/\\(["'`\\])/g, "$1");
    for (const file of TRANSLATED) {
      const source = readFileSync(file, "utf8");
      const found = [
        ...[...source.matchAll(/\b(?:t|tr)\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => unescape(m[1]!)),
        ...[...source.matchAll(/<T(?:\s[^>]*)?>([^<{]+)<\/T>/g)].map((m) => m[1]!),
      ];
      for (const text of found) if (/[A-Za-z]/.test(text) && !hasTaglish(text)) missing.push(`${file}: ${text}`);
    }
    assert.deepEqual(missing, [], "sentences without a Taglish line");
  });
});
