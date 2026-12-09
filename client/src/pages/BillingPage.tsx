import { useEffect, useState } from "react";
import { BadgeCheck, Shield, Sparkles } from "lucide-react";

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

type RazorpayOrder = {
  id: string;
  amount: number;
};

type RazorpayOpenOptions = {
  key: string;
  order_id: string;
  name: string;
  description: string;
  handler: (response: any) => void;
  notes?: { uid?: string };
  prefill?: { name?: string; email?: string };
};

type BillingSummary = {
  plan: "FREE" | "PRO";
  premium: boolean;
  priceUsd: number;
  currentPeriodEnd: string | null;
}

declare global {
  interface Window {
    Razorpay: any;
  }
}

import { success, error } from "../components/ToastProvider";

export function BillingPage({ navigate }: { navigate: (path: string, state?: unknown) => void }) {
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [razorpay, setRazorpay] = useState<any | null>(null);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const res = await fetch("/api/v1/billing/summary", { credentials: "include" });
      if (!res.ok) throw new Error("Network error");
      const data = (await res.json()) as BillingSummary;
      setSummary(data);
      if (data.premium) {
        success("Full Access is active.");
      }
    } catch (e) {
      error(e instanceof Error ? e.message : "Could not load your plan.");
    } finally {
      setLoading(false);
    }
  }

  // Only load Razorpay SDK when user clicks upgrade
  // Cleanup function for any Razorpay state
  useEffect(() => {
    return () => {
      if (window.Razorpay) {
        try {
          window.Razorpay.close?.();
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

async function upgrade() {
    if (!summary || summary.premium) return;
    setBusy(true);
    setNotice("");
    try {
      const { demo, order } = await (
        await fetch("/api/v1/billing/checkout", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
        })
      ).json();

      if (demo) {
        const s = await (await fetch("/api/v1/billing/summary", { credentials: "include" })).json();
        setSummary(s);
        error("Full Access activated (test mode). Keys not configured – demo mode.");
        return;
      }

      if (!razorpay) {
        error("Razorpay not configured – demo mode.");
        return;
      }

      // Load Razorpay SDK if not already loaded
      if (!window.Razorpay) {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => {
          razorpay.open({
            key: razorpay.key,
            order_id: order.id,
            name: "ApplyEmail – Full Access",
            description: `Unlock verified emails, phone numbers, and sending – ₹${summary.priceUsd}/month`,
            handler: function (response: any) {
              navigate(`/billing?session_id=${response.razorpay_payment_id}`);
            },
            notes: { uid: "current-user" },
            prefill: { name: "", email: "" },
            theme: { color: "#F37254" },
          });
        };
        script.onerror = () => error("Failed to load Razorpay SDK.");
        document.body.appendChild(script);
        return;
      }

      razorpay.open({
        key: razorpay.key,
        order_id: order.id,
        name: "ApplyEmail – Full Access",
        description: `Unlock verified emails, phone numbers, and sending – ₹${summary.priceUsd}/month`,
        handler: function (response: any) {
          navigate(`/billing?session_id=${response.razorpay_payment_id}`);
        },
        notes: { uid: "current-user" },
        prefill: { name: "", email: "" },
        theme: { color: "#F37254" },
      });
    } catch (checkoutError) {
      error(checkoutError instanceof Error ? checkoutError.message : "Could not start checkout.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!confirm("Cancel Full Access? Emails and contact details will be hidden at the end of the current period.")) return;
    setBusy(true);
    try {
      const s = await (await fetch("/api/v1/billing/cancel", { method: "POST", credentials: "include" })).json();
      setSummary(s);
      error("Full Access is cancelled. Emails and contact details are now locked.");
    } catch (cancelError) {
      error(cancelError instanceof Error ? cancelError.message : "Could not cancel your plan.");
    } finally {
      setBusy(false);
    }
  }

  const pathname = window.location.pathname;

  return (
    <main className="workspace-ui app-aurora min-h-screen text-neutral-900">
      <header className="mb-8">
        <nav>
          <ul className="flex gap-4 text-sm text-neutral-500">
            <li
              onClick={() => navigate("/companies")}
              className={pathname === "/companies" ? "font-medium text-neutral-800 underline" : ""}
            >
              Companies
            </li>
            <li
              onClick={() => navigate("/billing")}
              className={pathname === "/billing" ? "font-medium text-neutral-800 underline" : ""}
            >
              Billing
            </li>
          </ul>
        </nav>
      </header>

      <section className="mx-auto w-full max-w-5xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Plan &amp; billing</p>
            <h1 className="page-title">Full Access</h1>
            <p className="page-subtitle">
              Research is free. Unlock verified emails, phone numbers, contact details, sending, and follow-ups.
            </p>
          </div>
          <button type="button" onClick={() => navigate("/companies")} className="btn-ghost btn-sm">
            Back to companies
          </button>
        </div>

        {notice && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
            {notice}
          </div>
        )}
        {!loading && !summary && (
          <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert">
            Something went wrong. Please try again.
          </div>
        )}

        {loading || !summary ? (
          <div className="mt-8 flex items-center gap-3 text-sm text-neutral-500">
            <span className="size-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" />
            Loading your plan...
          </div>
        ) : (
          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]">
            <section className="card-dark border-dark p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="eyebrow">Subscription</p>
                  <h2 className="mt-1 text-xl font-semibold">
                    {summary.premium ? "Full Access" : "Free"}
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500">
                    {summary.premium
                      ? "Emails and contact details are unlocked."
                      : "Emails and contact details are locked on the free plan."}
                  </p>
                </div>
                <span
                  className="grid size-11 place-items-center rounded-xl bg-neutral-900 text-white shadow-sm"
                >
                  {summary.premium ? (
                    <BadgeCheck size={20} />
                  ) : (
                    <Sparkles size={20} />
                  )}
                </span>
              </div>

              <div className="mt-5 flex items-end gap-1.5">
                <span className="text-4xl font-semibold tracking-tight">₹{summary.priceUsd}</span>
                <span className="pb-1 text-sm text-neutral-500">/ month</span>
              </div>

              <ul className="mt-5 grid gap-2.5">
                {["Verified work emails and contact details", "Phone numbers, social profiles, and confidence scores", "Unlimited company research and people discovery", "Personalized drafts, sending, and automatic follow-ups", "Campaigns and the full people directory"].map(
                  (benefit) => (
                    <li key={benefit} className="flex items-start gap-2.5 text-sm text-neutral-700">
                      <span
                        className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"
                      >
                        <BadgeCheck size={12} strokeWidth={3} />
                      </span>
                      {benefit}
                    </li>
                  )
                )}
              </ul>

              <div className="mt-6 flex flex-wrap items-center gap-2">
                {!summary.premium && (
                  <button
                    type="button"
                    onClick={() => void upgrade()}
                    disabled={busy}
                    className="btn-primary btn-sm"
                  >
                    {busy ? (
                      <span className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    ) : (
                      <Sparkles size={14} />
                    )}
                    {busy ? "Starting checkout..." : `Unlock Full Access · ₹${summary.priceUsd}/month`}
                  </button>
                )}
                {summary.premium && (
                  <button type="button" onClick={() => void cancel()} disabled={busy} className="btn-ghost btn-sm">
                    {busy ? "Updating..." : "Cancel Full Access"}
                  </button>
                )}
                <button type="button" onClick={() => navigate("/workspace")} className="btn-ghost btn-sm">
                  Continue researching
                </button>
              </div>

              {summary.premium && summary.currentPeriodEnd && (
                <p className="mt-4 text-xs text-neutral-500">
                  Access is active until {formatDate(summary.currentPeriodEnd)}. Cancel any time.
                </p>
              )}
            </section>

            <aside className="grid gap-5">
              <section className="card-dark border-dark p-5">
                <p className="eyebrow">What stays free</p>
                <ul className="mt-3 grid gap-2 text-sm text-neutral-600">
                  <li>Company research and fit explanations</li>
                  <li>Public team and LinkedIn discovery</li>
                  <li>Company details, filters, and source links</li>
                  <li>Manual fallback links when no email is found</li>
                </ul>
              </section>

              <section className="card-dark border-dark p-5">
                <p className="eyebrow">Subscribe</p>
                <p className="mt-2 text-sm leading-6 text-neutral-600">
                  Full Access covers email and phone lookups, sending, campaigns, and automatic follow-ups
                  in one monthly plan.
                </p>
                {!summary.premium && (
                  <p className="mt-3 text-xs text-amber-600">
                    Price: ₹{summary.priceUsd} per month (introductory rate).
                  </p>
                )}
              </section>
            </aside>
          </div>
        )}
      </section>
    </main>
  );
}
