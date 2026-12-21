import React from 'react';
import flagIn from 'flag-icons/flags/4x3/in.svg';
import flagAu from 'flag-icons/flags/4x3/au.svg';
import flagGbEng from 'flag-icons/flags/4x3/gb-eng.svg';
import flagZa from 'flag-icons/flags/4x3/za.svg';
import flagNz from 'flag-icons/flags/4x3/nz.svg';
import flagPk from 'flag-icons/flags/4x3/pk.svg';
import flagLk from 'flag-icons/flags/4x3/lk.svg';
import flagBd from 'flag-icons/flags/4x3/bd.svg';
import flagAf from 'flag-icons/flags/4x3/af.svg';
import flagIe from 'flag-icons/flags/4x3/ie.svg';
import flagZw from 'flag-icons/flags/4x3/zw.svg';
import flagGbSct from 'flag-icons/flags/4x3/gb-sct.svg';
import flagNl from 'flag-icons/flags/4x3/nl.svg';
import flagUs from 'flag-icons/flags/4x3/us.svg';
import flagCa from 'flag-icons/flags/4x3/ca.svg';
import flagNa from 'flag-icons/flags/4x3/na.svg';
import flagNp from 'flag-icons/flags/4x3/np.svg';
import flagOm from 'flag-icons/flags/4x3/om.svg';
import flagAe from 'flag-icons/flags/4x3/ae.svg';
import flagPg from 'flag-icons/flags/4x3/pg.svg';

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

/**
 * Official 4:3 SVG assets from `flag-icons` (https://flagicons.lipis.dev/#usage),
 * tree-shaken to cricket nations only (avoiding bundling 250+ unused countries & 450 kB CSS).
 * West Indies (`WI`) has no ISO country code, so it uses a matching 4:3 maroon & gold stumps emblem.
 */
const FLAG_ASSETS: Record<string, string> = {
  IND: flagIn,
  AUS: flagAu,
  ENG: flagGbEng,
  SA: flagZa,
  NZ: flagNz,
  PAK: flagPk,
  SL: flagLk,
  BAN: flagBd,
  AFG: flagAf,
  IRE: flagIe,
  ZIM: flagZw,
  SCO: flagGbSct,
  NED: flagNl,
  USA: flagUs,
  CAN: flagCa,
  NAM: flagNa,
  NEP: flagNp,
  OMA: flagOm,
  UAE: flagAe,
  PNG: flagPg,
};

export const TeamFlag: React.FC<TeamFlagProps> = ({ code, size = 'sm', className = '' }) => {
  const normalized = (code || '').trim().toUpperCase();
  const src = FLAG_ASSETS[normalized];
  const baseClass = `inline-block rounded-[3px] border border-sandstone/90 flex-shrink-0 overflow-hidden object-cover shadow-[0_1px_2px_rgba(28,30,33,0.08)] ${SIZE_CLASSES[size]} ${className}`;

  if (src) {
    return (
      <img
        src={src}
        alt={`${normalized} flag`}
        data-team-flag={normalized}
        loading="lazy"
        decoding="async"
        className={baseClass}
      />
    );
  }

  if (normalized === 'WI') {
    return (
      <svg
        viewBox="0 0 24 18"
        role="img"
        aria-label="WI flag"
        data-team-flag="WI"
        className={baseClass}
      >
        <rect width="24" height="18" fill="#7B0041" />
        <rect x="0" y="14.8" width="24" height="3.2" fill="#D4AF37" />
        <circle cx="12" cy="8.5" r="4.1" fill="none" stroke="#F7F3EB" strokeWidth="0.75" opacity="0.75" />
        <rect x="10.1" y="5.7" width="0.9" height="6.2" rx="0.3" fill="#F7F3EB" />
        <rect x="11.55" y="5.3" width="0.9" height="6.6" rx="0.3" fill="#F7F3EB" />
        <rect x="13.0" y="5.7" width="0.9" height="6.2" rx="0.3" fill="#F7F3EB" />
        <circle cx="12" cy="4.4" r="1.1" fill="#D4AF37" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 18"
      role="img"
      aria-label={`${normalized} flag`}
      data-team-flag={normalized}
      className={baseClass}
    >
      <rect width="24" height="18" fill="#EBE3D5" />
      <text
        x="12"
        y="11.8"
        textAnchor="middle"
        fontSize="7"
        fontWeight="800"
        fill="#1C1E21"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {normalized.slice(0, 3)}
      </text>
    </svg>
  );
};
