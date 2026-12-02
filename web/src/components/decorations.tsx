// Dessins au crayon en fond des pages de fête. Purement décoratifs : ignorés par les lecteurs d'écran.
import type { ReactNode } from 'react';

/** Filtre qui fait trembler légèrement les traits, comme un crayon sur du papier. */
export function PencilFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <filter id="pencil-grain" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.2" />
      </filter>
    </svg>
  );
}

function Sketch({ children, className, viewBox }: { children: ReactNode; className: string; viewBox: string }) {
  return (
    <svg viewBox={viewBox} aria-hidden className={`pencil pointer-events-none absolute -z-10 select-none ${className}`}
      fill="none" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** Houx, sapin et étoile, en haut à droite de la page Noël. */
export function ChristmasSketch() {
  return (
    <Sketch viewBox="0 0 360 220" className="-right-2 -top-6 hidden w-[300px] opacity-70 sm:block lg:w-[360px]">
      {/* sapin */}
      <g className="stroke-holly" strokeWidth="1.6">
        <path d="M262 40 L230 96 L246 94 L218 140 L238 137 L206 186 L320 186 L288 137 L308 140 L280 94 L296 96 Z" />
        <path d="M264 44 L234 95 M261 46 L292 95 M236 100 L222 138 M290 101 L304 139" opacity=".45" />
        <path d="M252 186 L252 204 L272 204 L272 186" />
        <path d="M232 128 q30 14 62 -2 M222 166 q42 16 86 -4" opacity=".6" strokeDasharray="2 5" />
      </g>
      {/* étoile */}
      <path className="stroke-ochre" strokeWidth="1.6" d="M262 14 l5 11 12 1 -9 8 3 12 -11 -6 -11 6 3 -12 -9 -8 12 -1 Z" />
      {/* boules */}
      <g className="stroke-berry" strokeWidth="1.5">
        <circle cx="248" cy="118" r="5" /><circle cx="285" cy="156" r="6" /><circle cx="236" cy="168" r="5" />
      </g>
      {/* branche de houx */}
      <g className="stroke-holly" strokeWidth="1.5">
        <path d="M40 120 c18 -22 46 -26 70 -14 c-8 10 -6 20 4 26 c-14 6 -22 16 -20 30 c-24 -6 -46 -4 -66 8 c4 -14 0 -26 -12 -34 c14 -2 22 -8 24 -16 Z" />
        <path d="M48 126 q40 6 66 30" opacity=".55" />
        <path d="M120 90 c20 -18 50 -18 68 -2 c-10 6 -10 16 -2 24 c-14 2 -24 10 -26 22 c-18 -10 -38 -10 -56 0 c2 -12 -4 -22 -14 -28 c12 -2 22 -8 30 -16 Z" />
        <path d="M128 96 q34 2 54 22" opacity=".55" />
      </g>
      <g className="stroke-berry" strokeWidth="1.6">
        <circle cx="112" cy="124" r="7" /><circle cx="126" cy="132" r="7" /><circle cx="118" cy="146" r="7" />
        <path d="M109 121 l2 -1 M123 129 l2 -1" opacity=".6" />
      </g>
      {/* flocons */}
      <g className="stroke-pencil" strokeWidth="1.2">
        <path d="M180 30 v16 M172 38 h16 M174 32 l12 12 M186 32 l-12 12" />
        <path d="M60 40 v10 M55 45 h10" /><path d="M335 70 v10 M330 75 h10" />
      </g>
    </Sketch>
  );
}

/** Ballons, guirlande de fanions et confettis, en haut à droite de la page Anniversaires. */
export function BirthdaySketch() {
  return (
    <Sketch viewBox="0 0 360 220" className="-right-2 -top-6 hidden w-[300px] opacity-75 sm:block lg:w-[360px]">
      {/* guirlande de fanions */}
      <path className="stroke-pencil" strokeWidth="1.3" d="M10 24 q90 46 180 10 q80 -30 165 12" />
      <g strokeWidth="1.5">
        <path className="stroke-berry" d="M30 34 l8 26 l12 -20" />
        <path className="stroke-ochre" d="M70 48 l4 26 l16 -18" />
        <path className="stroke-ink" d="M112 54 l2 26 l18 -16" />
        <path className="stroke-holly" d="M156 50 l0 26 l18 -18" />
        <path className="stroke-berry" d="M206 36 l2 26 l16 -20" />
        <path className="stroke-ochre" d="M252 26 l4 26 l14 -22" />
        <path className="stroke-ink" d="M298 30 l6 24 l12 -22" />
      </g>
      {/* ballons */}
      <g strokeWidth="1.6">
        <path className="stroke-berry" d="M254 108 c0 -22 14 -36 30 -36 c16 0 28 14 28 34 c0 22 -16 40 -30 40 c-14 0 -28 -16 -28 -38 Z" />
        <path className="stroke-berry" d="M274 86 q-8 6 -8 18" opacity=".5" />
        <path className="stroke-pencil" d="M282 146 l-4 6 l8 0 Z M282 152 c-8 18 10 30 -2 52" strokeWidth="1.2" />
        <path className="stroke-ink" d="M204 124 c0 -18 12 -30 26 -30 c14 0 24 12 24 28 c0 18 -14 34 -26 34 c-12 0 -24 -14 -24 -32 Z" />
        <path className="stroke-pencil" d="M229 156 l-3 5 l7 0 Z M229 161 c6 16 -8 24 4 44" strokeWidth="1.2" />
        <path className="stroke-ochre" d="M312 150 c0 -16 10 -26 22 -26 c12 0 20 10 20 24 c0 16 -12 28 -22 28 c-10 0 -20 -12 -20 -26 Z" />
      </g>
      {/* confettis */}
      <g strokeWidth="1.6">
        <path className="stroke-holly" d="M150 120 l6 4 M120 160 l3 7 M176 180 l7 -2" />
        <path className="stroke-berry" d="M100 110 l5 -5 M160 150 q4 4 8 0 M70 140 l2 6" />
        <path className="stroke-ochre" d="M130 130 l6 2 M190 100 l2 7 M84 182 l6 -3" />
      </g>
    </Sketch>
  );
}
