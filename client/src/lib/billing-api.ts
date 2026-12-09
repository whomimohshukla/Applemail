const API_BASE = "/api/v1";

export interface BillingSummary {
  plan: "FREE" | "PRO";
  planName: string;
  premium: boolean;
  status: "ACTIVE" | "TRIALING" | "PAST_DUE" | "CANCELED";
  currentPeriodEnd: string | null;
  priceUsd: number;
  interval: "month";
  checkoutMode: "razorpay" | "demo";
  benefits: string[];
}

export interface RazorpayOrder {
  id: string;
  amount: number;
  demo: boolean;
}

export async function getBillingSummary(): Promise<BillingSummary> {
  const response = await fetch(`${API_BASE}/billing/summary`, {
    credentials: "include",
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error || "Could not load billing summary.");
  }

  return response.json() as Promise<BillingSummary>;
}

export async function startRazorpayCheckout(): Promise<{ demo: boolean; order: RazorpayOrder; message: string; summary: BillingSummary }> {
  const response = await fetch(`${API_BASE}/billing/checkout`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error || "Could not start checkout.");
  }

  return response.json() as Promise<{
    demo: boolean;
    order: RazorpayOrder;
    message: string;
    summary: BillingSummary;
  }>;
}

export async function confirmRazorpayPayment(paymentId: string, orderId: string, signature: string): Promise<BillingSummary> {
  const response = await fetch(`${API_BASE}/billing/confirm`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ paymentId, orderId, signature }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error || "Could not confirm payment.");
  }

  return response.json() as Promise<BillingSummary>;
}

export async function cancelSubscription(): Promise<BillingSummary> {
  const response = await fetch(`${API_BASE}/billing/cancel`, {
    method: "POST",
    credentials: "include",
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error || "Could not cancel subscription.");
  }

  return response.json() as Promise<BillingSummary>;
}
