export function initials(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function hostOf(url: string | null | undefined) {
  if (!url) return "";
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "");
}

export function shortDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function dateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export function relativeTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value).getTime();
  if (Number.isNaN(date)) return "—";
  const diff = Date.now() - date;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return shortDate(value);
}

export function words(value: string | null | undefined) {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export function statusTone(status: string): "neutral" | "sage" | "orange" | "gold" | "danger" | "success" {
  switch (status.toUpperCase()) {
    case "COMPLETED":
    case "SENT":
    case "ACTIVE":
    case "CONTACTED":
    case "REPLIED":
      return "success";
    case "RUNNING":
    case "SCHEDULED":
    case "WATCHING":
      return "gold";
    case "PENDING":
    case "DRAFT":
    case "NEW":
    case "PAUSED":
      return "sage";
    case "FAILED":
    case "BOUNCED":
    case "CANCELLED":
    case "DISMISSED":
    case "PAST_DUE":
    case "CANCELED":
      return "danger";
    default:
      return "neutral";
  }
}

export function truncate(value: string, length: number) {
  if (value.length <= length) return value;
  return `${value.slice(0, length - 1).trimEnd()}…`;
}
