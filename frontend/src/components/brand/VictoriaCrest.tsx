import type { ReactNode } from 'react';
import type { ProductCategory } from '../../types/domain';
import { VICTORIA_BRAND } from './brandConstants';

interface CrestProps {
  size?: number;
  variant?: 'crest' | 'banner';
  className?: string;
}

export function VictoriaCrest({
  size = 44,
  variant = 'crest',
  className = '',
}: CrestProps) {
  if (variant === 'banner') {
    return (
      <div
        className={`w-full overflow-hidden rounded-2xl border bg-white shadow-sm ${className}`}
        style={{ borderColor: 'rgba(179, 13, 21, 0.35)' }}
      >
        <img
          src="/images/victoria-brand-banner.jpg"
          alt={`${VICTORIA_BRAND.legalName} — ${VICTORIA_BRAND.slogan}`}
          className="w-full h-auto block object-cover"
          loading="eager"
          decoding="async"
        />
      </div>
    );
  }

  const width = Math.round(size * 1.52);

  return (
    <div
      className={`inline-flex items-center justify-center rounded-xl bg-white border shadow-xs overflow-hidden shrink-0 ${className}`}
      style={{
        width: `${width}px`,
        height: `${size}px`,
        padding: '2px 4px',
        borderColor: 'rgba(179, 13, 21, 0.35)',
      }}
      title={`${VICTORIA_BRAND.legalName} — ${VICTORIA_BRAND.slogan}`}
    >
      <img
        src="/images/victoria-crest-wide.png"
        alt={VICTORIA_BRAND.legalName}
        className="w-full h-full object-contain select-none"
        loading="eager"
        decoding="async"
      />
    </div>
  );
}

export function BrandedAuthBackdrop({ children }: { children: ReactNode }) {
  return (
    <div
      className="min-h-screen w-full relative overflow-hidden flex flex-col items-center justify-center px-4 py-8 sm:py-10"
      style={{ backgroundColor: 'var(--vb-backdrop)', color: 'var(--vb-text)' }}
    >
      {/* Full-bleed Official Brand Wallpaper Layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: "url('/images/victoria-brand-banner.jpg')",
          opacity: 'var(--vb-auth-wallpaper-opacity)',
          filter: 'saturate(1.1) contrast(1.05)',
        }}
      />

      {/* Balanced Theme-Aware Vignette So Card Text Remains High-Contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: 'var(--vb-auth-scrim)' }}
      />

      {/* Left Flowing Crimson & Jet-Black Ribbon matching Official Brand Banner */}
      <svg
        aria-hidden="true"
        viewBox="0 0 360 900"
        preserveAspectRatio="none"
        className="pointer-events-none absolute left-0 top-0 h-full w-32 sm:w-52 md:w-64 opacity-95"
      >
        <path
          d="M0,0 L215,0 C115,185 88,365 135,565 C172,720 112,825 0,900 Z"
          fill="#0F0F12"
        />
        <path
          d="M0,0 L185,0 C82,195 56,385 110,585 C146,725 84,828 0,900 Z"
          fill="#C81018"
        />
        <path
          d="M0,0 L118,0 C46,195 36,410 74,625 C95,745 55,832 0,900 Z"
          fill="#960B12"
          opacity="0.72"
        />
        <path
          d="M225,0 C138,175 112,340 148,510"
          fill="none"
          stroke="#141418"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.9"
        />
      </svg>

      {/* Right Flowing Crimson & Jet-Black Ribbon matching Official Brand Banner */}
      <svg
        aria-hidden="true"
        viewBox="0 0 360 900"
        preserveAspectRatio="none"
        className="pointer-events-none absolute right-0 top-0 h-full w-28 sm:w-48 md:w-60 opacity-95"
      >
        <path
          d="M360,900 L145,900 C245,715 272,535 225,335 C188,180 248,75 360,0 Z"
          fill="#0F0F12"
        />
        <path
          d="M360,900 L175,900 C278,705 304,515 250,315 C214,175 276,72 360,0 Z"
          fill="#C81018"
        />
        <path
          d="M360,900 L242,900 C314,705 324,490 286,275 C265,155 305,68 360,0 Z"
          fill="#960B12"
          opacity="0.72"
        />
        <path
          d="M135,900 C222,725 248,560 212,390"
          fill="none"
          stroke="#141418"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.9"
        />
      </svg>

      <div className="relative z-10 w-full flex flex-col items-center justify-center">
        {children}
      </div>
    </div>
  );
}

export function MeatCategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: ProductCategory;
  className?: string;
}) {
  if (category === 'beef') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M4 13.5C4 9.2 7.8 6 12.5 6C16.8 6 20 8.5 20 12.2C20 16.1 16.5 18.5 11.4 18.5C7.1 18.5 4 16.7 4 13.5Z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <circle cx="13.8" cy="11.5" r="2.2" stroke="currentColor" strokeWidth="1.55" />
        <path d="M7.5 12.5C8.5 10.7 10 9.8 11.2 9.4" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
      </svg>
    );
  }
  if (
    category === 'goat' ||
    category === 'lamb' ||
    category === 'mutton' ||
    category === 'goat_lamb'
  ) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M6.5 17.5L12.8 11.2M12.8 11.2C14.8 9.2 18.2 9.4 19.2 12C20.2 14.6 17.9 17.8 14.8 17.6C12.9 17.5 11.5 15.8 12.8 11.2Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M5 19L7.2 16.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M12.2 5.5L9.8 9.5M16 5.5L14.5 9.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="8" width="16" height="8" rx="4" stroke="currentColor" strokeWidth="1.75" />
      <path d="M9 8V16M15 8V16" stroke="currentColor" strokeWidth="1.45" />
      <path d="M2.5 12H4M20 12H21.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}
