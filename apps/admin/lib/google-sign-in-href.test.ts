import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GoogleSignInButton } from "../components/google-sign-in-button";
import { googleSignInHref } from "./google-sign-in-href";

// tsx compiles the component's JSX to React.createElement, and the component relies on Next for that.
(globalThis as { React?: typeof React }).React = React;

const AUTHORIZE =
  "/oauth/authorize?response_type=code&client_id=gumaads&redirect_uri=https%3A%2F%2Fgumaads.vercel.app%2Fauth%2Fcallback&state=x";

describe("Continue with Google link", () => {
  it("carries the whole return address, its own query included", () => {
    const url = new URL(googleSignInHref("login", AUTHORIZE), "https://admin.guma.one");
    assert.equal(url.pathname, "/api/auth/google");
    assert.deepEqual([...url.searchParams.keys()], ["intent", "next"]);
    assert.equal(url.searchParams.get("next"), AUTHORIZE);
  });

  it("leaves next out when there is none", () => {
    assert.equal(googleSignInHref("signup"), "/api/auth/google?intent=signup");
    assert.equal(googleSignInHref("login", null), "/api/auth/google?intent=login");
  });

  // The live server can hand the button a cut-off next, which would then stay in the page.
  it("does not put next in the server's HTML", () => {
    const html = renderToStaticMarkup(React.createElement(GoogleSignInButton, { next: "/oauth/authorize?response_type=code" }));
    assert.match(html, /href="\/api\/auth\/google\?intent=login"/);
    assert.doesNotMatch(html, /authorize/);
  });
});
