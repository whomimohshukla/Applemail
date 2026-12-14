import { ArrowRight, Check, Sparkles } from "lucide-react";
import type { PlanDefinition, PlanId } from "../lib/billing-api.js";

export function PlanCards({
  plans,
  currentPlan,
  isAdmin = false,
  busyPlan = null,
  onChoose
}: {
  plans: PlanDefinition[];
  currentPlan?: PlanId;
  isAdmin?: boolean;
  busyPlan?: PlanId | null;
  onChoose?: (plan: PlanId) => void;
}) {
  return (
    <div className="plan-grid">
      {plans.map((plan) => {
        const current = currentPlan === plan.id;
        const featured = plan.recommended;
        const busy = busyPlan === plan.id;
        const isFree = plan.id === "FREE";

        const label = isAdmin
          ? "Included with admin"
          : current
            ? "Current plan"
            : plan.premium
              ? currentPlan && currentPlan !== "FREE"
                ? `Switch to ${plan.name}`
                : `Choose ${plan.name}`
              : currentPlan
                ? "Switch to Free"
                : "Start with Free";

        return (
          <article
            key={plan.id}
            className={`plan-card${featured ? " is-featured" : ""}${current ? " is-current" : ""}`}
            aria-label={`${plan.name} plan`}
          >
            {featured && <span className="plan-ribbon">Most popular</span>}

            <div className="plan-card-head">
              <div>
                <p className="plan-eyebrow">{plan.name}</p>
                <p className="plan-tagline">{plan.tagline}</p>
              </div>
              {current && (
                <span className="plan-current-pill">
                  <Check size={11} strokeWidth={3} aria-hidden="true" />
                  Current
                </span>
              )}
            </div>

            <p className="plan-price">
              <span className="plan-price-currency">₹</span>
              {plan.priceInr.toLocaleString("en-IN")}
              <span className="plan-price-interval">/month</span>
            </p>

            <p className="plan-quota">
              <Sparkles size={13} aria-hidden="true" />
              {plan.monthlySearches === null
                ? "Unlimited company searches"
                : `${plan.monthlySearches} company searches / month`}
            </p>

            <ul className="plan-features">
              {plan.features.map((feature) => (
                <li key={feature}>
                  <span className="plan-check" aria-hidden="true">
                    <Check size={11} strokeWidth={3} />
                  </span>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => onChoose?.(plan.id)}
              disabled={!onChoose || current || busy || isAdmin}
              aria-busy={busy}
              className={`plan-cta${featured ? " is-primary" : ""}`}
            >
              {busy ? "Activating…" : label}
              {!busy && !current && !isAdmin && <ArrowRight size={14} aria-hidden="true" />}
            </button>

            <p className="plan-footnote">
              {isFree
                ? "No card required. Upgrade whenever you need more."
                : "Secure checkout. Cancel any time."}
            </p>
          </article>
        );
      })}
    </div>
  );
}
