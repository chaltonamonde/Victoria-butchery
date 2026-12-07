import type { ProductCategory } from '../../types/domain';

interface CrestProps {
  size?: number;
  className?: string;
}

export function VictoriaCrest({ size = 40, className = '' }: CrestProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Victoria Butchery Crest"
    >
      <defs>
        <linearGradient id="vbGoldGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F2D796" />
          <stop offset="50%" stopColor="#D4A95A" />
          <stop offset="100%" stopColor="#9A6B21" />
        </linearGradient>
        <linearGradient id="vbWineGrad" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B1E2D" />
          <stop offset="100%" stopColor="#3B0B14" />
        </linearGradient>
      </defs>

      {/* Outer gold crest shield */}
      <path
        d="M32 4L54 12V31C54 45.2 44.3 55.6 32 60C19.7 55.6 10 45.2 10 31V12L32 4Z"
        fill="url(#vbWineGrad)"
        stroke="url(#vbGoldGrad)"
        strokeWidth="2.4"
      />

      {/* Inner hairline */}
      <path
        d="M32 8.2L50 14.8V30.8C50 42.6 42 51.3 32 55.3C22 51.3 14 42.6 14 30.8V14.8L32 8.2Z"
        stroke="url(#vbGoldGrad)"
        strokeOpacity="0.45"
        strokeWidth="1"
      />

      {/* Stylized Rift Valley bull horns & crown diamond */}
      <path
        d="M19 21C20.5 16.5 25 14 28.5 15.5C27 17.5 26 19.5 26 22C28 20.8 30 20.3 32 20.3C34 20.3 36 20.8 38 22C38 19.5 37 17.5 35.5 15.5C39 14 43.5 16.5 45 21C41.8 20.2 39.2 21.8 37.5 24.2H26.5C24.8 21.8 22.2 20.2 19 21Z"
        fill="url(#vbGoldGrad)"
      />

      {/* Monogram VB */}
      <text
        x="32"
        y="43"
        textAnchor="middle"
        fill="url(#vbGoldGrad)"
        fontSize="16.5"
        fontWeight="700"
        fontFamily="Playfair Display, Georgia, serif"
        letterSpacing="1.2"
      >
        VB
      </text>
    </svg>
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
          strokeWidth="1.7"
        />
        <circle cx="13.8" cy="11.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M7.5 12.5C8.5 10.7 10 9.8 11.2 9.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (category === 'goat_lamb') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M6.5 17.5L12.8 11.2M12.8 11.2C14.8 9.2 18.2 9.4 19.2 12C20.2 14.6 17.9 17.8 14.8 17.6C12.9 17.5 11.5 15.8 12.8 11.2Z"
          stroke="currentColor"
          strokeWidth="1.7"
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
      <rect x="4" y="8" width="16" height="8" rx="4" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 8V16M15 8V16" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.5 12H4M20 12H21.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

