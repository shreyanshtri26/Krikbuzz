import React from 'react';

interface TeamFlagProps {
  code: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TeamFlagProps['size']>, string> = {
  xs: 'w-4 h-3',
  sm: 'w-5 h-3.5',
  md: 'w-7 h-5',
  lg: 'w-9 h-6',
};

function renderFlagArtwork(code: string): React.ReactNode {
  switch (code) {
    case 'IND':
      return (
        <>
          <rect width="24" height="5.34" y="0" fill="#FF9933" />
          <rect width="24" height="5.34" y="5.33" fill="#FFFFFF" />
          <rect width="24" height="5.34" y="10.66" fill="#138808" />
          <circle cx="12" cy="8" r="2.1" fill="none" stroke="#000080" strokeWidth="0.65" />
          <circle cx="12" cy="8" r="0.45" fill="#000080" />
        </>
      );
    case 'AUS':
      return (
        <>
          <rect width="24" height="16" fill="#00008B" />
          {/* Simplified Union Jack canton */}
          <rect width="12" height="8" fill="#00247D" />
          <path d="M0 0 L12 8 M12 0 L0 8" stroke="#FFFFFF" strokeWidth="1.6" />
          <path d="M0 0 L12 8 M12 0 L0 8" stroke="#CF142B" strokeWidth="0.7" />
          <path d="M6 0 V8 M0 4 H12" stroke="#FFFFFF" strokeWidth="2.4" />
          <path d="M6 0 V8 M0 4 H12" stroke="#CF142B" strokeWidth="1.3" />
          {/* Commonwealth & Southern Cross stars */}
          <circle cx="6" cy="12" r="1.4" fill="#FFFFFF" />
          <circle cx="18" cy="4" r="0.85" fill="#FFFFFF" />
          <circle cx="21" cy="7.2" r="0.8" fill="#FFFFFF" />
          <circle cx="18" cy="12.5" r="0.9" fill="#FFFFFF" />
          <circle cx="15.3" cy="7.8" r="0.75" fill="#FFFFFF" />
          <circle cx="19.6" cy="9.4" r="0.5" fill="#FFFFFF" />
        </>
      );
    case 'ENG':
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect x="10.2" y="0" width="3.6" height="16" fill="#CE1124" />
          <rect x="0" y="6.2" width="24" height="3.6" fill="#CE1124" />
        </>
      );
    case 'SA':
      return (
        <>
          <rect width="24" height="8" y="0" fill="#DE3831" />
          <rect width="24" height="8" y="8" fill="#002395" />
          <path d="M0 0 L10 8 L0 16" fill="none" stroke="#FFFFFF" strokeWidth="5.2" />
          <path d="M10 8 H24" stroke="#FFFFFF" strokeWidth="5.2" />
          <path d="M0 0 L10 8 L0 16" fill="none" stroke="#007A4D" strokeWidth="3.2" />
          <path d="M10 8 H24" stroke="#007A4D" strokeWidth="3.2" />
          <polygon points="0,2 7.2,8 0,14" fill="#FFB612" />
          <polygon points="0,3.8 5.2,8 0,12.2" fill="#000000" />
        </>
      );
    case 'NZ':
      return (
        <>
          <rect width="24" height="16" fill="#00247D" />
          {/* Canton */}
          <rect width="12" height="8" fill="#00247D" />
          <path d="M0 0 L12 8 M12 0 L0 8" stroke="#FFFFFF" strokeWidth="1.6" />
          <path d="M0 0 L12 8 M12 0 L0 8" stroke="#CC142B" strokeWidth="0.7" />
          <path d="M6 0 V8 M0 4 H12" stroke="#FFFFFF" strokeWidth="2.4" />
          <path d="M6 0 V8 M0 4 H12" stroke="#CC142B" strokeWidth="1.3" />
          {/* Red stars with white border */}
          <circle cx="18" cy="3.6" r="1.15" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.45" />
          <circle cx="21" cy="7" r="1.05" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.45" />
          <circle cx="18" cy="12.5" r="1.2" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.45" />
          <circle cx="15.2" cy="7.4" r="1.0" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.45" />
        </>
      );
    case 'PAK':
      return (
        <>
          <rect width="24" height="16" fill="#01411C" />
          <rect width="6.2" height="16" fill="#FFFFFF" />
          <circle cx="15.2" cy="8" r="4.1" fill="#FFFFFF" />
          <circle cx="16.4" cy="7.2" r="3.4" fill="#01411C" />
          <circle cx="17.2" cy="5.7" r="1.05" fill="#FFFFFF" />
        </>
      );
    case 'WI':
      return (
        <>
          <rect width="24" height="16" fill="#7B0041" />
          <rect x="0" y="13.2" width="24" height="2.8" fill="#D4AF37" />
          {/* Three stumps & rising sun emblem representing West Indies cricket */}
          <circle cx="12" cy="7.6" r="3.6" fill="none" stroke="#F7F3EB" strokeWidth="0.7" opacity="0.7" />
          <rect x="10.2" y="5.1" width="0.85" height="5.6" rx="0.3" fill="#F7F3EB" />
          <rect x="11.58" y="4.8" width="0.85" height="5.9" rx="0.3" fill="#F7F3EB" />
          <rect x="12.95" y="5.1" width="0.85" height="5.6" rx="0.3" fill="#F7F3EB" />
          <circle cx="12" cy="4.1" r="1.0" fill="#D4AF37" />
        </>
      );
    case 'SL':
      return (
        <>
          <rect width="24" height="16" fill="#FFBE29" />
          <rect x="1.2" y="1.2" width="3.1" height="13.6" fill="#00534E" />
          <rect x="4.3" y="1.2" width="3.1" height="13.6" fill="#EB7400" />
          <rect x="8.6" y="1.2" width="14.2" height="13.6" fill="#8D153A" />
          <circle cx="15.7" cy="8" r="2.7" fill="#FFBE29" opacity="0.9" />
          <rect x="14.3" y="6.8" width="2.8" height="2.4" rx="0.5" fill="#8D153A" />
        </>
      );
    case 'BAN':
      return (
        <>
          <rect width="24" height="16" fill="#006A4E" />
          <circle cx="10.8" cy="8" r="4.6" fill="#F42A41" />
        </>
      );
    case 'AFG':
      return (
        <>
          <rect width="8" height="16" x="0" fill="#000000" />
          <rect width="8" height="16" x="8" fill="#BF0000" />
          <rect width="8" height="16" x="16" fill="#009900" />
          <circle cx="12" cy="8" r="2.5" fill="none" stroke="#FFFFFF" strokeWidth="0.9" />
          <rect x="11.3" y="6.5" width="1.4" height="3" rx="0.3" fill="#FFFFFF" />
        </>
      );
    case 'IRE':
      return (
        <>
          <rect width="8" height="16" x="0" fill="#169B62" />
          <rect width="8" height="16" x="8" fill="#FFFFFF" />
          <rect width="8" height="16" x="16" fill="#FF883E" />
        </>
      );
    case 'ZIM':
      return (
        <>
          <rect width="24" height="2.3" y="0" fill="#319208" />
          <rect width="24" height="2.3" y="2.3" fill="#FFD200" />
          <rect width="24" height="2.3" y="4.6" fill="#DE2010" />
          <rect width="24" height="2.2" y="6.9" fill="#000000" />
          <rect width="24" height="2.3" y="9.1" fill="#DE2010" />
          <rect width="24" height="2.3" y="11.4" fill="#FFD200" />
          <rect width="24" height="2.3" y="13.7" fill="#319208" />
          <polygon points="0,0 10.5,8 0,16" fill="#FFFFFF" stroke="#000000" strokeWidth="1" />
          <circle cx="3.8" cy="8" r="1.8" fill="#DE2010" />
        </>
      );
    case 'SCO':
      return (
        <>
          <rect width="24" height="16" fill="#005EB8" />
          <path d="M0 0 L24 16 M24 0 L0 16" stroke="#FFFFFF" strokeWidth="3.4" />
        </>
      );
    case 'NED':
      return (
        <>
          <rect width="24" height="5.34" y="0" fill="#AE1C28" />
          <rect width="24" height="5.34" y="5.33" fill="#FFFFFF" />
          <rect width="24" height="5.34" y="10.66" fill="#21468B" />
        </>
      );
    default:
      return (
        <>
          <rect width="24" height="16" fill="#EBE3D5" />
          <text
            x="12"
            y="10.6"
            textAnchor="middle"
            fontSize="6.8"
            fontWeight="800"
            fill="#1C1E21"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            {code.slice(0, 3)}
          </text>
        </>
      );
  }
}

export const TeamFlag: React.FC<TeamFlagProps> = ({ code, size = 'sm', className = '' }) => {
  const normalized = (code || '').trim().toUpperCase();
  return (
    <svg
      viewBox="0 0 24 16"
      role="img"
      aria-label={`${normalized} flag`}
      data-team-flag={normalized}
      className={`inline-block rounded-[3px] border border-sandstone/90 flex-shrink-0 shadow-[0_1px_2px_rgba(28,30,33,0.08)] ${SIZE_CLASSES[size]} ${className}`}
    >
      {renderFlagArtwork(normalized)}
    </svg>
  );
};
