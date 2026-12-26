export function HeroIllustration() {
  return (
    <div className="viz" aria-hidden="true">
      <svg viewBox="0 0 640 340" className="viz-svg" role="presentation">
        <defs>
          <radialGradient id="vizGlow" cx="52%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#c8f565" stopOpacity="0.16" />
            <stop offset="55%" stopColor="#2f7f62" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#07100d" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="vizPitch" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#123527" />
            <stop offset="100%" stopColor="#0a1e16" />
          </linearGradient>
          <linearGradient id="vizLime" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#9fe04a" />
            <stop offset="100%" stopColor="#e2ffab" />
          </linearGradient>
          <filter id="vizGlowFilter" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="4.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="vizSoft" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
        </defs>

        <rect width="640" height="340" fill="url(#vizGlow)" />

        {/* Radar rings and measurement grid */}
        <g stroke="#c8f565" strokeOpacity="0.09" fill="none">
          <circle cx="418" cy="168" r="72" />
          <circle cx="418" cy="168" r="122" strokeDasharray="2 7" />
          <circle cx="418" cy="168" r="174" strokeDasharray="2 10" />
          <path d="M0 168h640M418 0v340" strokeOpacity="0.05" />
        </g>

        {/* Ground plane and pitch */}
        <polygon points="14,286 628,212 640,298 0,320" fill="url(#vizPitch)" opacity="0.86" />
        <polygon points="148,287 604,234 622,280 92,307" fill="#c8f565" opacity="0.075" />
        <g stroke="#eef6e8" strokeOpacity="0.28" strokeWidth="1.5" fill="none">
          <path d="M92 307 148 287" />
          <path d="M516 245 548 286" />
          <path d="M548 241 580 280" />
        </g>

        {/* Stumps at the far end */}
        <g stroke="#eef6e8" strokeWidth="3" strokeLinecap="round" opacity="0.82">
          <path d="M548 177v66M559 176v66M570 175v66" />
        </g>
        <g stroke="#c8f565" strokeWidth="2.4" strokeLinecap="round">
          <path d="M547 174.5h11M560 173.5h11" />
        </g>

        {/* Bowler shadow */}
        <ellipse cx="288" cy="301" rx="164" ry="15" fill="#030906" opacity="0.55" filter="url(#vizSoft)" />

        {/* Dotted ball flight path */}
        <path
          className="viz-trail"
          d="M334 17C420 25 548 70 568 168"
          fill="none"
          stroke="#ff9a5c"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray="2 10"
        />
        <circle cx="568" cy="168" r="4" fill="#ff9a5c" opacity="0.9" />

        {/* Pose skeleton */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Torso and frame */}
          <path d="M269 112 266 203" stroke="#eef6e8" strokeOpacity="0.86" strokeWidth="3.6" />
          <path d="M247 115 289 112" stroke="#eef6e8" strokeOpacity="0.72" strokeWidth="3" />
          <path d="M251 203 281 205" stroke="#eef6e8" strokeOpacity="0.72" strokeWidth="3" />

          {/* Non-bowling arm */}
          <path d="M247 115 214 147 186 134" stroke="#eef6e8" strokeOpacity="0.5" strokeWidth="3.4" />

          {/* Back leg */}
          <path d="M251 203 215 252 158 285 137 294" stroke="#eef6e8" strokeOpacity="0.5" strokeWidth="3.4" />

          {/* Front leg */}
          <path
            d="M281 205 324 235 377 270 399 274"
            stroke="#7fe7ff"
            strokeWidth="4.6"
            filter="url(#vizGlowFilter)"
          />

          {/* Bowling arm */}
          <path
            d="M289 112 318 84 322 28"
            stroke="url(#vizLime)"
            strokeWidth="5.4"
            filter="url(#vizGlowFilter)"
          />
        </g>

        {/* Head */}
        <g>
          <circle cx="270" cy="81" r="19" fill="#0b1a14" stroke="#eef6e8" strokeWidth="2.8" />
          <circle cx="278" cy="77" r="2" fill="#eef6e8" opacity="0.8" />
        </g>

        {/* Joints */}
        <g fill="#07100d" stroke="#eef6e8" strokeWidth="2">
          <circle cx="247" cy="115" r="5" />
          <circle cx="251" cy="203" r="5" />
          <circle cx="214" cy="147" r="4.5" />
          <circle cx="186" cy="134" r="4.5" />
          <circle cx="215" cy="252" r="4.5" />
          <circle cx="158" cy="285" r="4.5" />
        </g>
        <g fill="#07100d" strokeWidth="2.4">
          <circle cx="289" cy="112" r="6" stroke="#c8f565" />
          <circle cx="318" cy="84" r="6" stroke="#c8f565" />
          <circle cx="322" cy="28" r="6.5" stroke="#c8f565" />
          <circle cx="281" cy="205" r="5.5" stroke="#7fe7ff" />
          <circle cx="324" cy="235" r="5.5" stroke="#7fe7ff" />
          <circle cx="377" cy="270" r="5.5" stroke="#7fe7ff" />
        </g>

        {/* Ball at release */}
        <circle cx="322" cy="18" r="10" fill="#c8f565" opacity="0.32" filter="url(#vizGlowFilter)" />
        <circle cx="322" cy="18" r="5.8" fill="#c8f565" filter="url(#vizGlowFilter)" />

        {/* Pitch measurement bracket */}
        <g stroke="#c8f565" strokeOpacity="0.55" strokeWidth="1.3" fill="none">
          <path d="M206 327 604 291" />
          <path d="M206 320v14M604 284v14" />
        </g>
        {/* Labels sit in HTML chips above the illustration. */}
      </svg>

      <span className="viz-tag">Example report</span>
      <div className="viz-chip viz-chip-elbow">
        <span className="viz-chip-label">Elbow</span>
        <span className="viz-chip-value">168°</span>
      </div>
      <div className="viz-chip viz-chip-form">
        <span className="viz-chip-label">Form</span>
        <span className="viz-chip-value">86<span>/100</span></span>
      </div>
      <div className="viz-chip viz-chip-pace">
        <span className="viz-chip-label">Pace</span>
        <span className="viz-chip-value">132<span> km/h</span></span>
      </div>
    </div>
  );
}
