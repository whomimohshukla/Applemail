import { useEffect, useMemo, useState } from "react";

function hostOf(website?: string | null) {
  if (!website) return null;
  try {
    const url = new URL(website.startsWith("http") ? website : `https://${website}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Real company logo with graceful fallbacks:
 * model-provided logo → Clearbit logo → Google favicon → initials tile.
 * Never renders a broken image.
 */
export function CompanyLogo({
  name,
  website,
  logoUrl,
  size = "md",
  className = ""
}: {
  name: string;
  website?: string | null;
  logoUrl?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const dimensions = {
    xs: "size-7 rounded-lg text-[10px]",
    sm: "size-9 rounded-lg text-[11px]",
    md: "size-11 rounded-xl text-xs",
    lg: "size-14 rounded-xl text-sm",
    xl: "size-16 rounded-2xl text-base"
  }[size];

  const candidates = useMemo(() => {
    const list: string[] = [];
    if (logoUrl) list.push(logoUrl);
    const domain = hostOf(website);
    if (domain) {
      list.push(`https://logo.clearbit.com/${domain}?size=128`);
      list.push(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
    }
    return list;
  }, [logoUrl, website]);

  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [logoUrl, website]);

  const src = candidates[index];
  const tint = useMemo(() => {
    // Deterministic warm-paper tint so tiles never look random or garish.
    const palette = ["#efece1", "#e9efe3", "#f6ece2", "#f4eed6", "#eef0ea"];
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
    return palette[hash % palette.length];
  }, [name]);

  return (
    <span
      className={`${dimensions} relative grid shrink-0 place-items-center overflow-hidden border border-neutral-200 bg-white shadow-sm ${className}`}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="size-full object-contain p-1"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setIndex((current) => current + 1)}
        />
      ) : (
        <span
          className="grid size-full place-items-center font-bold tracking-tight text-neutral-700"
          style={{ background: tint }}
        >
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}

export function companyDomain(website?: string | null) {
  return hostOf(website);
}
