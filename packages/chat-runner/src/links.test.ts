import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutLinkShareUrl, publicImageUrl, storefrontBaseUrl } from "./links";

test("links follow NEXT_PUBLIC_STOREFRONT_URL, read on each call", () => {
  const before = process.env.NEXT_PUBLIC_STOREFRONT_URL;
  try {
    process.env.NEXT_PUBLIC_STOREFRONT_URL = "https://kart.guma.one/";
    assert.equal(storefrontBaseUrl(), "https://kart.guma.one/");
    const url = checkoutLinkShareUrl("ABC", "messenger", "th1");
    assert.ok(url.startsWith("https://kart.guma.one/c/ABC"), url);
    assert.ok(url.endsWith("&th=th1"), url);
    assert.equal(publicImageUrl("/uploads/a.jpg"), "https://kart.guma.one/uploads/a.jpg");
    process.env.NEXT_PUBLIC_STOREFRONT_URL = "http://localhost:3000";
    assert.equal(storefrontBaseUrl(), "http://localhost:3010");
    assert.equal(publicImageUrl("/uploads/a.jpg"), null);
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_STOREFRONT_URL;
    else process.env.NEXT_PUBLIC_STOREFRONT_URL = before;
  }
});
