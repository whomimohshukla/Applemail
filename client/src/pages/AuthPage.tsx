import { useEffect, useState } from "react";
import { ArrowRight, GoogleIcon, LinkedInIcon, LockIcon } from "../components/Icons.js";
import { authUrl, request } from "../lib/api.js";
import type { User } from "../types/user.js";

type AuthMode = "login" | "signup";

function LoadingSpinner() {
  return (
    <svg className="size-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-90" fill="currentColor" d="M12 3a9 9 0 0 1 9 9h-3a6 6 0 0 0-6-6V3Z" />
    </svg>
  );
}

export function AuthPage({
  mode,
  error,
  onAuthenticated
}: {
  mode: AuthMode;
  error: string;
  onAuthenticated: (user: User) => void;
}) {
  const isSignup = mode === "signup";
  const [step, setStep] = useState<"details" | "code">("details");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busyAction, setBusyAction] = useState<"send" | "verify" | null>(null);
  const busy = busyAction !== null;
  const [formError, setFormError] = useState("");
  const [status, setStatus] = useState("");
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn === 0) return;
    const timer = window.setTimeout(() => setResendIn((remaining) => remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  async function sendCode(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setBusyAction("send");
    setFormError("");
    setStatus("");
    try {
      await request<{ message: string }>("/auth/email/code", {
        method: "POST",
        body: JSON.stringify({ intent: mode, ...(isSignup ? { name } : {}), email })
      });
      setStep("code");
      setCode("");
      setResendIn(60);
      setStatus(`Your verification email is queued. It can take a few moments to arrive at ${email}.`);
    } catch (sendError) {
      setFormError(sendError instanceof Error ? sendError.message : "Could not send a verification code.");
    } finally {
      setBusyAction(null);
    }
  }

  async function verifyCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyAction("verify");
    setFormError("");
    try {
      const result = await request<{ user: User }>("/auth/email/verify", {
        method: "POST",
        body: JSON.stringify({ email, code })
      });
      onAuthenticated(result.user);
    } catch (verifyError) {
      setFormError(verifyError instanceof Error ? verifyError.message : "Could not verify the code.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#f7f6f3] px-4 py-10 text-neutral-800">
      <div className="landing-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[440px]">
        <a className="mx-auto mb-8 inline-flex items-center gap-2.5 rounded-lg font-sans text-[17px] font-semibold tracking-[-.045em] text-neutral-800" href="/" aria-label="AppleMail home">
          <span className="grid size-8 place-items-center rounded-[9px] bg-neutral-800 font-accent text-[22px] italic text-white">a</span>
          applemail
        </a>

        <section className="rounded-2xl border border-neutral-200/90 bg-white p-8 shadow-[0_24px_70px_-45px_rgba(47,43,38,.22)] max-sm:p-6">
          <div className="mb-7 text-center">
            <p className="font-mono text-[10px] font-medium tracking-[.14em] text-neutral-500">
              {step === "code" ? "STEP 2 OF 2 · EMAIL VERIFICATION" : isSignup ? "STEP 1 OF 2 · CREATE YOUR ACCOUNT" : "STEP 1 OF 2 · WELCOME BACK"}
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em]">
              {step === "code" ? "Check your inbox" : isSignup ? "Start with a clear next step." : "Sign in to AppleMail."}
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-neutral-500">
              {step === "code"
                ? `We sent a secure sign-in code to ${email}.`
                : isSignup
                  ? "Create your account to start researching companies that fit your goals."
                  : "Continue your company research and pick up where you left off."}
            </p>
          </div>

          {step === "details" ? (
            <>
              <div className="grid gap-3">
                <a
                  href={authUrl("google")}
                  className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg border border-neutral-200 bg-white px-4 text-sm font-medium transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
                >
                  <GoogleIcon /> Continue with Google
                </a>
                <a
                  href={authUrl("linkedin")}
                  className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg border border-neutral-200 bg-white px-4 text-sm font-medium transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
                >
                  <LinkedInIcon /> Continue with LinkedIn
                </a>
              </div>

              <div className="my-6 flex items-center gap-3 text-[10px] font-medium tracking-[.12em] text-neutral-400">
                <span className="h-px flex-1 bg-neutral-200" />
                OR CONTINUE WITH EMAIL
                <span className="h-px flex-1 bg-neutral-200" />
              </div>

              <form className="grid gap-4" onSubmit={(event) => void sendCode(event)}>
                {isSignup && (
                  <label className="grid gap-1.5 text-xs font-medium text-neutral-600" htmlFor="auth-name">
                    Full name
                    <input
                      id="auth-name"
                      autoComplete="name"
                      autoFocus
                      className="h-11 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-normal text-neutral-800 outline-none transition placeholder:text-neutral-400 focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
                      value={name}
                      disabled={busy}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={80}
                      required
                      placeholder="Alex Morgan"
                    />
                  </label>
                )}
                <label className="grid gap-1.5 text-xs font-medium text-neutral-600" htmlFor="auth-email">
                  Email address
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    autoFocus={!isSignup}
                    className="h-11 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-normal text-neutral-800 outline-none transition placeholder:text-neutral-400 focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
                    value={email}
                    disabled={busy}
                    onChange={(event) => setEmail(event.target.value)}
                    maxLength={254}
                    required
                    placeholder="you@example.com"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  aria-busy={busy}
                  className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-neutral-800 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-700 disabled:cursor-wait disabled:opacity-60"
                >
                  {busy && <LoadingSpinner />}
                  {busy ? "Sending code..." : isSignup ? "Create account" : "Continue with email"}
                  {!busy && <ArrowRight />}
                </button>
              </form>
            </>
          ) : (
            <form className="grid gap-4" onSubmit={(event) => void verifyCode(event)}>
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600" htmlFor="auth-code">
                Six-digit verification code
                <input
                  id="auth-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  autoFocus
                  className="h-14 rounded-lg border border-neutral-200 bg-white px-3 text-center font-mono text-2xl tracking-[.4em] text-neutral-800 outline-none transition focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
                  value={code}
                  disabled={busy}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                  minLength={6}
                  maxLength={6}
                  placeholder="000000"
                  aria-describedby="code-expiry"
                />
              </label>
              <p id="code-expiry" className="-mt-2 text-xs text-neutral-500">The code expires in 10 minutes.</p>
              <p className="rounded-lg bg-[#faf9f7] px-3 py-2.5 text-xs leading-5 text-neutral-600" role="status">
                Your code is being delivered. Check your inbox and spam folder.
              </p>
              <button
                type="submit"
                disabled={busy || code.length !== 6}
                aria-busy={busy}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-neutral-800 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyAction === "verify" && <LoadingSpinner />}
                {busyAction === "verify" ? "Verifying code..." : "Verify and continue"}
                {busyAction !== "verify" && <ArrowRight />}
              </button>
              <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
                <button type="button" className="rounded py-1 underline-offset-4 hover:text-neutral-800 hover:underline" onClick={() => { setStep("details"); setCode(""); setFormError(""); setStatus(""); }}>
                  Use a different email
                </button>
                <button type="button" className="rounded py-1 underline-offset-4 hover:text-neutral-800 hover:underline disabled:cursor-not-allowed disabled:text-neutral-400" disabled={busy || resendIn > 0} onClick={() => void sendCode()}>
                  {busyAction === "send" && <LoadingSpinner />}
                  {busyAction === "send" ? "Sending new code..." : resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}

          {(formError || error) && <p className="mt-4 rounded-lg border border-neutral-200 bg-[#faf9f7] px-4 py-3 text-sm" role="alert">{formError || error}</p>}
          {status && step === "code" && <p className="sr-only" role="status">{status}</p>}

          {step === "details" && (
            <p className="mt-5 flex items-center justify-center gap-2 text-xs text-neutral-500">
              <LockIcon /> Secure, passwordless sign-in
            </p>
          )}
        </section>

        <p className="mt-6 text-center text-sm text-neutral-500">
          {isSignup ? "Already have an account?" : "New to AppleMail?"}{" "}
          <a className="font-medium text-neutral-800 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-700" href={isSignup ? "/login" : "/signup"}>
            {isSignup ? "Sign in" : "Create an account"}
          </a>
        </p>
        <a className="mt-5 block text-center text-xs text-neutral-500 transition hover:text-neutral-800" href="/">
          Back to AppleMail
        </a>
      </div>
    </main>
  );
}
