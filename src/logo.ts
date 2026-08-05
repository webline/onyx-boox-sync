/*
 * Booxidian — the plugin logo, embedded so it renders in the settings header
 * without shipping a separate asset. Source: booxidian-logo.svg.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#171b24"/>
      <stop offset="1" stop-color="#0f131b"/>
    </linearGradient>
    <linearGradient id="facetA" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#c4a7ff"/>
      <stop offset="1" stop-color="#8b5cf6"/>
    </linearGradient>
    <linearGradient id="facetB" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#6d28d9"/>
    </linearGradient>
    <linearGradient id="facetC" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5b21b6"/>
      <stop offset="1" stop-color="#7c3aed"/>
    </linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="18" stdDeviation="26" flood-color="#000000" flood-opacity="0.28"/>
    </filter>
  </defs>

  <rect x="64" y="64" width="896" height="896" rx="190" fill="url(#bg)" filter="url(#shadow)"/>

  <path d="M300 275
           Q300 230 344 218
           L570 154
           L552 230
           L382 278
           Q350 287 350 322
           L350 700
           Q350 731 381 736
           L540 760
           L540 648
           L598 590
           L540 528
           L540 300"
        fill="none"
        stroke="#ffffff"
        stroke-width="38"
        stroke-linecap="round"
        stroke-linejoin="round"/>

  <g stroke="#ffffff" stroke-width="26" stroke-linecap="round">
    <line x1="410" y1="390" x2="520" y2="360"/>
    <line x1="410" y1="445" x2="520" y2="415"/>
    <line x1="410" y1="500" x2="485" y2="480"/>
  </g>

  <polygon points="585,150 730,300 760,465 835,570 745,760 585,735 585,640 640,585 585,515" fill="url(#facetA)"/>
  <polygon points="585,150 730,300 650,540 585,515" fill="#b89af7"/>
  <polygon points="730,300 760,465 835,570 745,760 650,540" fill="url(#facetB)"/>
  <polygon points="585,515 650,540 745,760 585,735 585,640 640,585" fill="url(#facetC)"/>

  <path d="M550 528 L610 590 L550 648 L550 610 L505 610 L505 570 L550 570 Z" fill="#ffffff"/>
</svg>`;

/** The logo as a data URI, ready for an <img src>. */
export const LOGO_DATA_URI = "data:image/svg+xml;base64," + btoa(LOGO_SVG);
