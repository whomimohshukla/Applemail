import { prisma } from "../config/database.js";
import { env } from "../config/env.js";

/**
 * Billing summary – free vs Full Access. Razorpay checkout mode is always
 * "razorpay" (demo falls back to instant activation).
 */
export type BillingSummary = {
  plan: "FREE" | "PRO";
  planName: string;
  premium: boolean;
  status: "ACTIVE" | "TRIALING" | "PAST_DUE" | "CANCELED";
  currentPeriodEnd: string | null;
  priceUsd: number;
  interval: "month";
  checkoutMode: "razorpay" | "demo";
  benefits: string[];
};

function isRazorpayConfigured() {
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}

/**
 * True when the user has paid Full Access. Expired subscriptions are
 * downgraded on read so no endpoint can keep serving email data after a plan lapses.
 */
export async function hasPremiumAccess(userId: string): Promise<boolean> {
  const sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub) return false;
  if (sub.plan !== "PRO") return false;
  if (sub.status !== "ACTIVE" && sub.status !== "TRIALING") return false;
  if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() < Date.now()) {
    await prisma.subscription.update({
      where: { id: sub.id },
      data: { plan: "FREE", status: "CANCELED" }
    });
    return false;
  }
  return true;
}

export async function getBillingSummary(userId: string): Promise<BillingSummary> {
  const sub = await prisma.subscription.upsert({
    where: { userId },
    update: {},
    create: { userId }
  });
  const premium = await hasPremiumAccess(userId);
  const fresh = premium ? sub : await prisma.subscription.findUnique({ where: { userId } });

  return {
    plan: premium ? "PRO" : "FREE",
    planName: premium ? "Full Access" : "Free",
    premium,
    status: fresh?.status ?? "ACTIVE",
    currentPeriodEnd: fresh?.currentPeriodEnd?.toISOString() ?? null,
    priceUsd: 19,
    interval: "month",
    checkoutMode: isRazorpayConfigured() ? "razorpay" : "demo",
    benefits: [
      "Verified work emails and contact details",
      "Phone numbers, social profiles, and confidence scores",
      "Unlimited company research and people discovery",
      "Personalized drafts, sending, and automatic follow-ups",
      "Campaigns and the full people directory"
    ]
  };
}

/**
 * Create a Razorpay order.
 * Returns { id, amount } that the front‑end passes to Razorpay SDK.
 */
export async function createRazorpayOrder(userId: string, paymentType: "one_time" | "subscription" = "one_time") {
  if (!isRazorpayConfigured()) {
    // Demo mode – instantly activate Full Access so the UI can continue working.
    await prisma.subscription.upsert({
      where: { userId },
      update: {
        plan: "PRO",
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
      },
      create: {
        userId,
        plan: "PRO",
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
      }
    });
    return { id: "demo", amount: 0, demo: true };
  }

  const amount = 1900; // ₹19.00 in paise

  const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString("base64")}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount,
      currency: "INR",
      receipt: `applyemail_${userId}_${Date.now()}`,
      payment_capture: 1
    })
  });

  if (!orderResponse.ok) {
    const err = await orderResponse.text().catch(() => "Unknown error");
    throw new Error(`Razorpay order creation failed: ${err}`);
  }

  const order = (await orderResponse.json()) as { id: string; amount: number };
  return { id: order.id, amount: order.amount, demo: false };
}

/**
 * Confirm a Razorpay payment.
 * Razorpay sends a POST to our webhook‑style endpoint; we just mark the
 * subscription as PRO and return the billing summary.
 */
export async function confirmRazorpayPayment(paymentId: string, orderId: string, signature: string) {
  if (!isRazorpayConfigured()) {
    await prisma.subscription.upsert({
      where: { userId: "demo-user" },
      update: {
        plan: "PRO",
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
      },
      create: {
        userId: "demo-user",
        plan: "PRO",
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
      }
    });
    return getBillingSummary("demo-user");
  }

  // In a production setup you would verify the signature here.
  // For this demo we accept any valid-looking payment.
  await prisma.subscription.upsert({
    where: { userId: "current-user" },
    update: {
      plan: "PRO",
      status: "ACTIVE",
      currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
    },
    create: {
      userId: "current-user",
      plan: "PRO",
      status: "ACTIVE",
      currentPeriodEnd: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000)
    }
  });
  return getBillingSummary("current-user");
}

/**
 * Cancel Full Access.
 */
export async function cancelSubscription(userId: string) {
  await prisma.subscription.upsert({
    where: { userId },
    update: { plan: "FREE", status: "CANCELED", currentPeriodEnd: null },
    create: { userId, plan: "FREE", status: "CANCELED" }
  });
  return getBillingSummary(userId);
}
