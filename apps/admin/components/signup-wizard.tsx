"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AuthError,
  AuthField,
  AuthLayout,
  AuthSubmitButton,
  authInputClassName,
} from "@/components/auth-layout";
import { AuthDivider, GoogleSignInButton } from "@/components/google-sign-in-button";
import { BusinessFields, EMPTY_BUSINESS, validateBusiness, type BusinessForm } from "@/components/business-step";
import { PhMobileInput, TermsNote, toLocalPhMobile } from "@/components/code-sign-in-fields";
import { useT } from "@/lib/i18n/client";
import { capturePartnerRef, clearPartnerRef } from "@/lib/partner-ref";
import { captureReturnTo, goBackToApp } from "@/lib/return-to";

type Method = "phone" | "email";

/**
 * Sign-up in three screens: (1) one field — mobile number, or email — or Google; (2) the 6-digit code;
 * (3) your business. No password and no name up front: the name defaults to the shop name, and
 * code-only sellers sign in with a fresh code. `smsEnabled` is false until texts can be sent
 * (SEMAPHORE_API_KEY); then email leads.
 */
export function SignupWizard({ smsEnabled }: { smsEnabled: boolean }) {
  const router = useRouter();
  const t = useT();
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState<Method>(smsEnabled ? "phone" : "email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [business, setBusiness] = useState<BusinessForm>(EMPTY_BUSINESS);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  // Code (step 2)
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  // Came from another Guma app's sign-in: Google sign-ups that turn out to have an account go straight back.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  useEffect(() => setReturnTo(captureReturnTo()), []);

  // Phase 18: signed up through an agency partner's link (?partner=P-XXXXXX).
  const [partnerRef, setPartnerRef] = useState<{ code: string; name: string } | null>(null);
  useEffect(() => {
    const code = capturePartnerRef();
    if (!code) return;
    fetch(`/api/partners/code?code=${encodeURIComponent(code)}`)
      .then((r) => r.json())
      .then((d) => (d.ok ? setPartnerRef({ code: d.partner.code, name: d.partner.name }) : clearPartnerRef()))
      .catch(() => null);
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const identity = method === "phone" ? { phone } : { email };
  const shownTo = method === "phone" ? phone : email;

  function switchMethod(next: Method) {
    setMethod(next);
    setTicket(null);
    setError(null);
  }

  async function sendCode(): Promise<boolean> {
    const res = await fetch("/api/auth/signup/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(identity),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error ?? "Could not send the code.");
      return false;
    }
    setCode(data.devCode ?? "");
    setNotice(
      data.devCode
        ? t("Dev mode: nothing was sent, so your code is {code}.", { code: data.devCode })
        : method === "phone"
          ? t("We texted a 6-digit code to {to}. It expires in 10 minutes.", { to: shownTo })
          : t("We sent a 6-digit code to {email}. It expires in 10 minutes.", { email: shownTo })
    );
    setResendIn(60);
    return true;
  }

  async function handleResend() {
    setError(null);
    setLoading(true);
    try {
      await sendCode();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (step === 1) {
      if (ticket) {
        setStep(3);
        return;
      }
      setLoading(true);
      try {
        if (await sendCode()) setStep(2);
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (step === 2) {
      setLoading(true);
      try {
        const res = await fetch("/api/auth/signup/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...identity, code }),
        });
        const data = await res.json();
        if (!data.ok) {
          setError(data.error ?? "That code didn't work.");
          return;
        }
        setTicket(data.ticket);
        setNotice(null);
        // The number they just proved is the one new-order alerts go to; they can change it.
        if (method === "phone" && !business.mobile) setBusiness((b) => ({ ...b, mobile: toLocalPhMobile(phone) }));
        setStep(3);
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    const problem = validateBusiness(business);
    if (problem) {
      setError(problem);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...business, chatUrl: business.chatUrl || undefined, ticket, partnerCode: partnerRef?.code }),
      });
      const data = await res.json();

      if (!data.ok) {
        if (data.code === "TICKET_INVALID") {
          setTicket(null);
          setStep(1);
        }
        setError(data.error ?? "Signup failed.");
        return;
      }

      clearPartnerRef();
      if (goBackToApp()) return;
      router.push(data.redirectTo ?? "/onboarding");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const linkBtn = "inline-flex min-h-11 items-center hover:text-white";

  return (
    <AuthLayout
      wide={step === 3}
      brand="gumakart"
      step={step === 3 ? 2 : 1}
      title={step === 3 ? "Your business" : "Start your shop free"}
      subtitle={
        step === 1
          ? smsEnabled
            ? "Your Guma One account — just your mobile number"
            : "Create your Guma One account with Google or email"
          : step === 2
            ? method === "phone"
              ? "Enter the code we texted you"
              : "Confirm your email"
            : "Tell us about your shop"
      }
    >
      {partnerRef && (
        <p className="mb-4 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-100" data-testid="partner-ref">
          {t("Invited by")} <strong>{partnerRef.name}</strong>{t(", a Guma One partner. You can give them access to help with your shop later, in Settings → Team.")}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthError message={error} />

        {step === 1 ? (
          method === "phone" ? (
            <AuthField label="Mobile number" id="signupPhone">
              <PhMobileInput id="signupPhone" value={phone} onChange={(v) => { setPhone(v); setTicket(null); }} />
            </AuthField>
          ) : (
            <AuthField label="Email" id="email">
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setTicket(null);
                }}
                className={authInputClassName}
                placeholder="you@example.com"
              />
            </AuthField>
          )
        ) : step === 2 ? (
          <>
            {notice && (
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">
                {notice}
              </div>
            )}
            <AuthField label="6-digit code" id="code">
              <input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className={`${authInputClassName} text-center text-lg tracking-[0.5em]`}
                placeholder="••••••"
              />
            </AuthField>
            <div className="flex items-center justify-between text-sm text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setCode("");
                  setNotice(null);
                }}
                className={linkBtn}
              >
                {method === "phone" ? t("Wrong number? Change it") : t("Wrong email? Change it")}
              </button>
              <button
                type="button"
                disabled={resendIn > 0 || loading}
                onClick={handleResend}
                className="min-h-11 font-medium text-emerald-400 hover:underline disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline"
              >
                {resendIn > 0 ? t("Resend code in {seconds}s", { seconds: resendIn }) : t("Resend code")}
              </button>
            </div>
          </>
        ) : (
          <BusinessFields value={business} onChange={setBusiness} />
        )}

        <div className="flex gap-2 pt-2">
          {step === 3 && (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-12 flex-1 rounded-xl border border-border text-[15px] font-medium text-foreground hover:bg-muted"
            >
              {t("Back")}
            </button>
          )}
          <div className={step === 3 ? "flex-1" : "w-full"}>
            <AuthSubmitButton loading={loading}>
              {step === 1 ? (ticket ? t("Continue") : t("Send code")) : step === 2 ? t("Continue") : t("Continue")}
            </AuthSubmitButton>
          </div>
        </div>
      </form>

      {step === 1 && (
        <>
          <AuthDivider />
          <div className="grid gap-2">
            <GoogleSignInButton intent="signup" label={t("Continue with Google")} next={returnTo} />
            {smsEnabled && (
              <button
                type="button"
                onClick={() => switchMethod(method === "phone" ? "email" : "phone")}
                className="flex h-12 w-full items-center justify-center rounded-xl border border-white/10 text-[15px] font-medium text-slate-200 transition hover:bg-white/[0.05]"
              >
                {method === "phone" ? t("Use email instead") : t("Use mobile number instead")}
              </button>
            )}
          </div>
          <TermsNote action="creating an account" />
        </>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t("Already have an account?")}{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center px-1 font-medium text-emerald-700 hover:underline">
          {t("Sign in")}
        </Link>
      </p>
    </AuthLayout>
  );
}
