import "./landing.css";

/**
 * Moss, the SignMind mascot: a small round listener with leaf ears and big hands. Drawn for this
 * project. The raised hands are a wave and applause, not a sign, so they never stand in for ASL.
 */
export function Mascot({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 300" role="img" aria-label="Moss, the SignMind mascot, waving both hands" className={`mascot ${className}`}>
      <ellipse cx="160" cy="284" rx="86" ry="9" className="fill-ink/10" />
      <g className="mascot-body">
        <path d="M128 74C112 52 114 30 126 16c14 12 22 34 18 56Z" className="fill-mint-deep" />
        <path d="M190 74c18-18 38-20 52-12-8 18-26 30-46 28Z" className="fill-mint-deep" />
        <g className="fill-mint-deep">
          <ellipse cx="126" cy="274" rx="26" ry="13" />
          <ellipse cx="194" cy="274" rx="26" ry="13" />
        </g>
        {/* A soft, scalloped coat. */}
        <path
          d="M160 58c14-8 28-4 34 6 16-2 28 8 30 22 14 6 20 20 16 34 10 12 11 26 2 38 6 14 2 30-10 38 1 16-9 29-24 32-6 15-20 22-34 17-9 9-19 9-28 0-14 5-28-2-34-17-15-3-25-16-24-32-12-8-16-24-10-38-9-12-8-26 2-38-4-14 2-28 16-34 2-14 14-24 30-22 6-10 20-14 34-6Z"
          className="fill-mint"
        />
        <ellipse cx="160" cy="202" rx="50" ry="38" className="fill-paper/55" />
        <path d="M112 104c8-7 18-8 26-3M182 101c8-5 18-4 26 3" fill="none" strokeWidth="5" strokeLinecap="round" className="stroke-slate" />
        <g className="mascot-eyes">
          <circle cx="126" cy="132" r="15" className="fill-slate" />
          <circle cx="194" cy="132" r="15" className="fill-slate" />
          <circle cx="131" cy="126" r="5" className="fill-paper" />
          <circle cx="199" cy="126" r="5" className="fill-paper" />
        </g>
        <path d="M142 158c10 12 26 12 36 0" fill="none" strokeWidth="5" strokeLinecap="round" className="stroke-slate" />
      </g>
      <Hand className="mascot-left" />
      <g transform="translate(320 0) scale(-1 1)">
        <Hand className="mascot-right" />
      </g>
    </svg>
  );
}

function Hand({ className }: { className: string }) {
  return (
    <g className={className}>
      <g transform="translate(-7 4)">
      <path d="M92 196C72 190 60 172 56 148" fill="none" strokeWidth="24" strokeLinecap="round" className="stroke-mint" />
      <g className="stroke-amber" strokeWidth="15" strokeLinecap="round">
        <path d="M34 112 20 78M46 104 42 64M60 104 66 66M72 114 90 84M72 134 96 126" />
      </g>
      <ellipse cx="54" cy="126" rx="26" ry="27" className="fill-amber" />
      </g>
    </g>
  );
}
