import { useEffect, useMemo, useState } from "react";
import {
  avatarPalette,
  getStoredAvatar,
  gravatarUrl,
  onAvatarChange,
  type AvatarUser
} from "../lib/avatar.js";

type UserAvatarProps = {
  user: AvatarUser;
  size?: number;
  className?: string;
  /** Provide alt text when the avatar carries meaning on its own. */
  alt?: string;
};

function AvatarPortrait({
  palette,
  seed
}: {
  palette: { bg: string; fg: string; ring: string };
  seed: string;
}) {
  // A small deterministic variation keeps fallback avatars distinct without
  // relying on third-party image hosts or showing bare initials.
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 33 + seed.charCodeAt(index)) >>> 0;
  }
  const variant = hash % 3;

  return (
    <svg viewBox="0 0 64 64" className="user-avatar-portrait" aria-hidden="true">
      <rect width="64" height="64" fill={palette.bg} />
      <circle cx={variant === 0 ? 51 : variant === 1 ? 12 : 48} cy={variant === 2 ? 13 : 12} r="17" fill={palette.ring} opacity="0.6" />
      <circle cx={variant === 0 ? 9 : variant === 1 ? 52 : 12} cy="55" r="13" fill={palette.ring} opacity="0.38" />
      {variant === 1 && (
        <path d="M0 22c12 4 21-2 29-10C18 7 8 10 0 22Z" fill={palette.ring} opacity="0.45" />
      )}
      {variant === 2 && (
        <path d="M64 42c-11-3-19 2-26 11 11 4 20 2 26-3V42Z" fill={palette.ring} opacity="0.45" />
      )}
      <circle cx="32" cy="25" r="10.5" fill={palette.fg} />
      <path d="M13.5 60c1.5-11.8 8.8-19.5 18.5-19.5S49 48.2 50.5 60h-37Z" fill={palette.fg} />
      <path d="M25.5 42.4c1.7 2.8 4 4.2 6.5 4.2s4.8-1.4 6.5-4.2" fill="none" stroke={palette.bg} strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

/**
 * Profile photo resolution:
 * 1. A photo uploaded from Settings (stored in this browser).
 * 2. The account email's Gravatar when one exists.
 * 3. A warm portrait avatar seeded from the user's email.
 */
export function UserAvatar({ user, size = 40, className = "", alt }: UserAvatarProps) {
  const [customAvatar, setCustomAvatar] = useState<string | null>(() => getStoredAvatar(user.id));
  const [gravatarFailed, setGravatarFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  useEffect(() => {
    const sync = () => {
      setCustomAvatar(getStoredAvatar(user.id));
      setGravatarFailed(false);
      setImageLoaded(false);
    };
    sync();
    return onAvatarChange(sync);
  }, [user.id, user.email]);

  const seed = `${user.email}${user.name}`;
  const palette = useMemo(() => avatarPalette(seed), [seed]);
  const src = customAvatar ?? (gravatarFailed || !user.email ? null : gravatarUrl(user.email, Math.max(64, size * 2)));
  const showImage = Boolean(src) && (customAvatar ? true : imageLoaded);

  return (
    <span
      className={`user-avatar ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: palette.bg,
        boxShadow: `inset 0 0 0 1px ${palette.ring}`
      }}
      aria-hidden={alt ? undefined : "true"}
      role={alt ? "img" : undefined}
      aria-label={alt}
      title={alt}
    >
      <AvatarPortrait palette={palette} seed={seed} />
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`user-avatar-img ${showImage ? "is-loaded" : ""}`}
          onLoad={() => setImageLoaded(true)}
          onError={() => setGravatarFailed(true)}
        />
      )}
    </span>
  );
}
