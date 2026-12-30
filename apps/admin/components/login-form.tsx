"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AuthError,
  AuthField,
  AuthLayout,
  AuthSubmitButton,
  authInputClassName,
} from "@/components/auth-layout";
import { PasswordInput } from "@/components/password-input";
import { AuthDivider, GoogleSignInButton } from "@/components/google-sign-in-button";
import { PhMobileInput } from "@/components/code-sign-in-fields";
import { useT } from "@/lib/i18n/client";
import { captureReturnTo } from "@/lib/return-to";

export function LoginForm({ smsEnabled = false }: { smsEnabled?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Phase 21: second step for accounts with two-step sign-in (also reached from Google sign-in,
  // a password reset or a staff invite via ?step=2fa).
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  // Sign in with a one-time code (accounts made without a password, or anyone who'd rather not type it).
  const [codeMode, setCodeMode] = useState(false);
  const [codeBy, setCodeBy] = useState<"phone" | "email">(smsEnabled ? "phone" : "email");
  const [phone, setPhone] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [loginCode, setLoginCode] = useState("");

  // Signing in to another Guma app, but new here: "Start free" must still end back at that app.
  useEffect(() => void captureReturnTo(), []);

  useEffect(() => {
    const oauthError = searchParams.get("error");
    if (oauthError) {
      setError(decodeURIComponent(oauthError.replace(/\+/g, " ")));
    }
    if (searchParams.get("verified") === "1") setNotice("Email confirmed. Sign in to open your shop.");
    if (searchParams.get("step") === "2fa") {
      setCodeStep(true);
      if (searchParams.get("reset") === "1") setNotice("Your password was changed. Enter your sign-in code to finish.");
    }
  }, [searchParams]);

  function goNext(redirectTo?: string) {
    const next = searchParams.get("next");
    const target = next && next.startsWith("/") && !next.startsWith("//") ? next : redirectTo ?? "/";
    // Sign in with Guma One: /oauth/authorize answers with a redirect to another Guma app,
    // which only a full page load follows (a client-side push would try to render it).
    if (target.startsWith("/oauth/")) {
      window.location.assign(target);
      return;
    }
    router.push(target);
    router.refresh();
  }

  async function handleCode(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!data.ok) {
        if (data.code === "TICKET_EXPIRED") {
          setCodeStep(false);
          setCode("");
        }
        setError(data.error ?? "That code didn't work.");
        return;
      }
      if (typeof data.backupCodesLeft === "number" && data.backupCodesLeft <= 3) {
        window.alert(`You used a backup code. ${data.backupCodesLeft} left — make new ones in Settings → Account.`);
      }
      goNext(data.redirectTo);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (!data.ok) {
        setError(data.error ?? "Login failed.");
        return;
      }
      if (data.twoFactor) {
        setPassword("");
        setCodeStep(true);
        return;
      }

      goNext(data.redirectTo);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const codeIdentity = codeBy === "phone" ? { phone } : { email };

  async function handleLoginCode(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (!codeSent) {
        const res = await fetch("/api/auth/login/code/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(codeIdentity),
        });
        const data = await res.json();
        if (!data.ok) {
          setError(data.error ?? "Could not send the code.");
          return;
        }
        setCodeSent(true);
        setLoginCode(data.devCode ?? "");
        setNotice(
          data.devCode
            ? t("Dev mode: nothing was sent, so your code is {code}.", { code: data.devCode })
            : codeBy === "phone"
              ? t("We texted a 6-digit code to {to}. It expires in 10 minutes.", { to: phone })
              : t("We sent a 6-digit code to {email}. It expires in 10 minutes.", { email })
        );
        return;
      }
      const res = await fetch("/api/auth/login/code/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...codeIdentity, code: loginCode }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error ?? "That code didn't work.");
        return;
      }
      if (data.twoFactor) {
        setNotice(null);
        setCodeStep(true);
        return;
      }
      goNext(data.redirectTo);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function leaveCodeMode() {
    setCodeMode(false);
    setCodeSent(false);
    setLoginCode("");
    setError(null);
    setNotice(null);
  }

  if (codeStep) {
    return (
      <AuthLayout title="Two-step sign-in" subtitle="Enter the 6-digit code from your authenticator app.">
        <form onSubmit={handleCode} className="space-y-4" data-testid="two-factor-step">
          {notice && <p className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">{notice}</p>}
          <AuthError message={error} />
          <AuthField label="Code" id="code">
            <input
              id="code"
              autoFocus
              required
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${authInputClassName} text-center font-mono text-lg tracking-widest`}
              placeholder="123 456"
              maxLength={12}
            />
          </AuthField>
          <p className="-mt-2 text-xs text-slate-400">Lost your phone? Type one of your backup codes instead.</p>
          <AuthSubmitButton loading={loading}>{t("Verify")}</AuthSubmitButton>
          <button
            type="button"
            onClick={() => {
              setCodeStep(false);
              setCode("");
              setError(null);
              setNotice(null);
              router.replace("/login");
            }}
            className="block w-full text-center text-xs text-slate-400 underline hover:text-white"
          >
            {t("Use a different account")}
          </button>
        </form>
      </AuthLayout>
    );
  }

  if (codeMode) {
    return (
      <AuthLayout
        title="Sign in with a code"
        subtitle={codeBy === "phone" ? "We'll text a code to your mobile number." : "We'll email a code to you."}
      >
        <form onSubmit={handleLoginCode} className="space-y-4" data-testid="code-sign-in">
          {notice && <p className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">{notice}</p>}
          <AuthError message={error} />
          {!codeSent ? (
            codeBy === "phone" ? (
              <AuthField label="Mobile number" id="loginPhone">
                <PhMobileInput id="loginPhone" value={phone} onChange={setPhone} />
              </AuthField>
            ) : (
              <AuthField label="Email" id="loginEmail">
                <input
                  id="loginEmail"
                  type="email"
                  autoComplete="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={authInputClassName}
                  placeholder="you@example.com"
                />
              </AuthField>
            )
          ) : (
            <AuthField label="6-digit code" id="loginCode">
              <input
                id="loginCode"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoFocus
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className={`${authInputClassName} text-center text-lg tracking-[0.5em]`}
                placeholder="••••••"
              />
            </AuthField>
          )}
          <AuthSubmitButton loading={loading}>{codeSent ? t("Sign in") : t("Send code")}</AuthSubmitButton>
          <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-slate-400">
            {codeSent ? (
              <button type="button" onClick={() => { setCodeSent(false); setLoginCode(""); setNotice(null); }} className="inline-flex min-h-11 items-center hover:text-white">
                {codeBy === "phone" ? t("Wrong number? Change it") : t("Wrong email? Change it")}
              </button>
            ) : smsEnabled ? (
              <button type="button" onClick={() => { setCodeBy(codeBy === "phone" ? "email" : "phone"); setError(null); }} className="inline-flex min-h-11 items-center hover:text-white">
                {codeBy === "phone" ? t("Use email instead") : t("Use mobile number instead")}
              </button>
            ) : (
              <span />
            )}
            <button type="button" onClick={leaveCodeMode} className="inline-flex min-h-11 items-center hover:text-white">
              {t("Use my password")}
            </button>
          </div>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle={smsEnabled ? "Sign in with your mobile number, Google or email." : "Sign in with Google or your email and password."}
    >
      <GoogleSignInButton intent="login" next={searchParams.get("next")} />
      <AuthDivider />

      <form onSubmit={handleSubmit} className="space-y-4">
        {notice && <p className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">{t(notice)}</p>}
        <AuthError message={error} />

        <AuthField label="Email" id="email">
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClassName}
            placeholder="you@example.com"
          />
        </AuthField>

        <AuthField label="Password" id="password">
          <PasswordInput
            id="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </AuthField>
        <div className="-mt-2 text-right">
          <Link href="/forgot-password" className="text-xs text-slate-400 underline hover:text-white" data-testid="forgot-link">
            {t("Forgot password?")}
          </Link>
        </div>

        <AuthSubmitButton loading={loading}>{t("Sign in")}</AuthSubmitButton>
      </form>

      <button
        type="button"
        onClick={() => {
          setCodeMode(true);
          setError(null);
          setNotice(null);
        }}
        className="mt-3 flex h-12 w-full items-center justify-center rounded-xl border border-white/10 text-[15px] font-medium text-slate-200 transition hover:bg-white/[0.05]"
        data-testid="use-code"
      >
        {smsEnabled ? t("Sign in with a text code") : t("Sign in with an email code")}
      </button>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t("New to GumaKart?")}{" "}
        <Link href="/signup" className="inline-flex min-h-11 items-center px-1 font-medium text-emerald-700 hover:underline">
          {t("Start free")}
        </Link>
      </p>
    </AuthLayout>
  );
}
