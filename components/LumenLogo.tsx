import React from 'react';

/** The Lumen app mark: a point of light on the reading line. */
const LumenLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 1024 1024" className={className} aria-hidden="true">
    <rect width="1024" height="1024" rx="230" fill="#0b1426" />
    <g transform="translate(512 512) scale(1.25) translate(-512 -512)">
      <defs>
          <radialGradient id="lumen-glow" cx="512" cy="512" r="330" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#a5f3fc" stopOpacity="1"/>
            <stop offset="0.18" stopColor="#22d3ee" stopOpacity="0.7"/>
            <stop offset="0.55" stopColor="#0891b2" stopOpacity="0.22"/>
            <stop offset="1" stopColor="#0891b2" stopOpacity="0"/>
          </radialGradient>
          <linearGradient id="lumen-h" x1="212" x2="812" y1="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0"/>
            <stop offset="0.5" stopColor="#ffffff"/>
            <stop offset="1" stopColor="#ffffff" stopOpacity="0"/>
          </linearGradient>
          <linearGradient id="lumen-v" x1="0" x2="0" y1="352" y2="672" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0"/>
            <stop offset="0.5" stopColor="#ffffff"/>
            <stop offset="1" stopColor="#ffffff" stopOpacity="0"/>
          </linearGradient>
          <radialGradient id="lumen-core" cx="512" cy="512" r="70" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff"/>
            <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.9"/>
            <stop offset="1" stopColor="#cffafe" stopOpacity="0"/>
          </radialGradient>
        </defs>
        <circle cx="512" cy="512" r="330" fill="url(#lumen-glow)"/>
        <path d="M212 512 Q512 488 812 512 Q512 536 212 512 Z" fill="url(#lumen-h)"/>
        <path d="M512 352 Q530 512 512 672 Q494 512 512 352 Z" fill="url(#lumen-v)"/>
        <circle cx="512" cy="512" r="70" fill="url(#lumen-core)"/>
    </g>
  </svg>
);

export default LumenLogo;
