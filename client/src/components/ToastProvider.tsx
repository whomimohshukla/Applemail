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

// Toast state and functions
const toastQueue: Array<{ id: string; message: string; type: "success" | "error" | "info" | "warning"; autoHide: boolean }> = [];
let toastTimeouts: Map<string, NodeJS.Timeout> = new Map();

function generateToastId() {
  return Math.random().toString(36).substring(2, 9);
}

function showToast(message: string, type: "success" | "error" | "info" | "warning" = "info", autoHide = true) {
  const id = generateToastId();
  toastQueue.push({ id, message, type, autoHide });
  // Remove old toasts if over limit
  if (toastQueue.length > 1) {
    toastQueue.shift();
  }
  // Set timeout to remove
  const timeout = setTimeout(() => {
    toastQueue.shift();
    const element = document.getElementById(`toast-${id}`);
    if (element) element.remove();
  }, 5000);
  // Create toast element
  const container = document.getElementById("applyemail-toast-container");
  if (container) {
    const toastEl = document.createElement("div");
    toastEl.id = `toast-${id}`;
    toastEl.className = `toast ${type}`;
    toastEl.setAttribute("role", "alert");
    toastEl.setAttribute("aria-live", "polite");
    toastEl.innerHTML = `
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0">
          {type === "success"
            ? <CheckCircle className="w-4 h-4 text-success-600" />
            : type === "error"
              ? <AlertCircle className="w-4 h-4 text-error-600" />
              : type === "info"
                ? <Info className="w-4 h-4 text-info-600" />
                : <AlertCircle className="w-4 h-4 text-warning-600" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{message}</p>
        </div>
      </div>
    `;
    if (!document.getElementById(`toast-${id}`)) {
      container.appendChild(toastEl);
    }
  }
  return id;
}

function success(message: string, duration?: number) {
  return showToast(message, "success", !!duration);
}

function error(message: string, duration?: number) {
  return showToast(message, "error", !!duration);
}

function info(message: string, duration?: number) {
  return showToast(message, "info", !!duration);
}

function warning(message: string, duration?: number) {
  return showToast(message, "warning", !!duration);
}

export { success, error, info, warning };
