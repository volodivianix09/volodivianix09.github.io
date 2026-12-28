import { useId } from 'react';

export function BrandMark({ size = 38 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" focusable="false" className="brand-mark">
      <defs>
        <linearGradient id={`${id}-bg`} x1="4" y1="2" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6C5CFF" />
          <stop offset="0.55" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#D946EF" />
        </linearGradient>
        <linearGradient id={`${id}-card`} x1="14" y1="10" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFDF8" />
          <stop offset="1" stopColor="#F1ECE2" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="40" height="40" rx="13" fill={`url(#${id}-bg)`} />
      <circle cx="34" cy="10" r="10" fill="#FFB454" opacity="0.4" />
      <g transform="rotate(-11 19 24)">
        <rect x="10.5" y="13" width="16" height="21" rx="4.5" fill="#FFFDF8" opacity="0.5" />
      </g>
      <g transform="rotate(8 26 23)">
        <rect x="17" y="10.5" width="17" height="22.5" rx="5" fill={`url(#${id}-card)`} />
        <rect x="21" y="16" width="9" height="2.6" rx="1.3" fill="#17182B" opacity="0.82" />
        <rect x="21" y="21" width="6" height="2.6" rx="1.3" fill="#17182B" opacity="0.28" />
        <circle cx="29.5" cy="27.6" r="2.3" fill="#FF8A4C" />
      </g>
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand${compact ? ' brand--compact' : ''}`}>
      <BrandMark size={compact ? 32 : 38} />
      <span className="brand-text">
        <span className="brand-name">
          lexi<span className="brand-dot">.</span>
        </span>
        {!compact && <span className="brand-tag">слова, которые остаются</span>}
      </span>
    </span>
  );
}
