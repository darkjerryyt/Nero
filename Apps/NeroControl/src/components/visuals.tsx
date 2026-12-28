import type { PadSnapshot } from '../core/control';

export function StickPad({
  label,
  x,
  y,
  deadzone,
  outerDeadzone = 100,
  trail = [],
  color = '#00FF00',
  size = 250,
  simulated = false,
  caption,
  empty = false,
}: {
  label: string;
  x: number;
  y: number;
  deadzone: number;
  outerDeadzone?: number;
  trail?: { x: number; y: number }[];
  color?: string;
  size?: number;
  simulated?: boolean;
  caption?: string;
  empty?: boolean;
}) {
  const cx = 100;
  const cy = 100;
  const R = 82;
  const px = cx + Math.max(-1, Math.min(1, x)) * R;
  const py = cy + Math.max(-1, Math.min(1, y)) * R;
  const trailPoints = trail
    .slice(-90)
    .map((p) => `${(cx + Math.max(-1, Math.min(1, p.x)) * R).toFixed(2)},${(cy + Math.max(-1, Math.min(1, p.y)) * R).toFixed(2)}`)
    .join(' ');
  return (
    <div className="nc-stick-wrap" style={{ width: size }}>
      <div className="nc-stick-head">
        <strong>{label}</strong>
        {simulated && <span className="nc-sim-chip">SIMULATION</span>}
      </div>
      <div className="nc-stick-svg">
        <svg viewBox="0 0 200 200" width="100%" height="100%" role="img" aria-label={`${label}: X ${x.toFixed(3)}, Y ${y.toFixed(3)}`}>
          <defs>
            <radialGradient id={`nc-bg-${label.replace(/[^a-z0-9]/gi, '')}`} cx="50%" cy="40%" r="70%">
              <stop offset="0" stopColor="#13201d" />
              <stop offset="1" stopColor="#080c0b" />
            </radialGradient>
          </defs>
          <circle cx={cx} cy={cy} r={R + 8} fill={`url(#nc-bg-${label.replace(/[^a-z0-9]/gi, '')})`} stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" />
          <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <line x1={cx + R * 0.707} y1={cy - R * 0.707} x2={cx - R * 0.707} y2={cy + R * 0.707} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
          <line x1={cx - R * 0.707} y1={cy - R * 0.707} x2={cx + R * 0.707} y2={cy + R * 0.707} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
          <circle cx={cx} cy={cy} r={R} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1.4" />
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(1, Math.min(1, deadzone) * R)}
            fill="rgba(0,255,0,0.045)"
            stroke="rgba(0,255,0,0.55)"
            strokeWidth="1.4"
            strokeDasharray="4 4"
          />
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(1, Math.min(1, outerDeadzone / 100) * R)}
            fill="none"
            stroke="rgba(255,176,32,0.4)"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          {trailPoints && <polyline points={trailPoints} fill="none" stroke={color} strokeOpacity="0.4" strokeWidth="1.6" strokeLinejoin="round" />}
          {!empty && (
            <>
              <circle cx={cx} cy={cy} r="3" fill="rgba(255,255,255,0.4)" />
              <circle cx={px} cy={py} r="15" fill={color} fillOpacity="0.12" />
              <circle cx={px} cy={py} r="7.5" fill={color} stroke="#04130b" strokeWidth="1.6" />
              <line x1={cx} y1={cy} x2={px} y2={py} stroke={color} strokeOpacity="0.6" strokeWidth="1.6" />
            </>
          )}
        </svg>
      </div>
      <div className="nc-stick-values g-mono">
        {empty ? (
          <span className="g-muted">—</span>
        ) : (
          <>
            <span>X {x >= 0 ? '+' : ''}{x.toFixed(3)}</span>
            <span>Y {y >= 0 ? '+' : ''}{y.toFixed(3)}</span>
            <span>|r| {Math.hypot(x, y).toFixed(3)}</span>
          </>
        )}
      </div>
      {caption && <div className="nc-stick-caption g-small g-muted">{caption}</div>}
    </div>
  );
}

export function TriggerBar({
  label,
  value,
  deadzone = 0,
  color = '#00FF00',
  corrected,
  simulated = false,
}: {
  label: string;
  value: number;
  deadzone?: number;
  color?: string;
  corrected?: number;
  simulated?: boolean;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="nc-trigger-row">
      <div className="nc-trigger-head">
        <span>
          {label} {simulated && <span className="nc-sim-chip">SIMULATION</span>}
        </span>
        <span className="g-mono">{pct}%</span>
      </div>
      <div className="nc-trigger-track" aria-label={`${label} ${pct}%`}>
        <div className="nc-trigger-fill" style={{ width: `${pct}%`, background: color }} />
        {deadzone > 0 && <div className="nc-trigger-zone" style={{ width: `${Math.min(100, deadzone * 100)}%` }} />}
      </div>
      {corrected !== undefined && (
        <div className="nc-trigger-sub g-small g-muted g-mono">
          korrigiert: {Math.round(Math.max(0, Math.min(1, corrected)) * 100)} %
        </div>
      )}
    </div>
  );
}

export function ControllerSchematic({
  snapshot,
  labels,
  showLabels = true,
}: {
  snapshot: PadSnapshot | null;
  labels: string[];
  showLabels?: boolean;
}) {
  const btn = (i: number) => snapshot?.buttons[i] ?? { pressed: false, value: 0 };
  const on = (i: number) => btn(i).pressed || btn(i).value > 0.1;
  const val = (i: number) => Math.max(0, Math.min(1, btn(i).value));
  const lx = snapshot?.axes[0] ?? 0;
  const ly = snapshot?.axes[1] ?? 0;
  const rx = snapshot?.axes[2] ?? 0;
  const ry = snapshot?.axes[3] ?? 0;
  const accent = '#00FF00';
  const dim = '#1b2523';
  const stroke = 'rgba(255,255,255,0.18)';
  const fillFor = (active: boolean, strength = 1) => (active ? accent : dim);
  const opacityFor = (active: boolean, strength = 1) => (active ? 0.55 + 0.45 * strength : 1);
  const face = [
    { i: 3, x: 478, y: 108, letter: 'Y', color: '#f5d142' },
    { i: 2, x: 446, y: 142, letter: 'X', color: '#5db6ff' },
    { i: 1, x: 510, y: 142, letter: 'B', color: '#ff6b6b' },
    { i: 0, x: 478, y: 176, letter: 'A', color: '#59e37a' },
  ];
  const dpad = [
    { i: 12, x: 152, y: 120, w: 30, h: 14 },
    { i: 13, x: 152, y: 156, w: 30, h: 14 },
    { i: 14, x: 128, y: 142, w: 14, h: 30 },
    { i: 15, x: 166, y: 142, w: 14, h: 30 },
  ];
  return (
    <div className="nc-schematic">
      <svg viewBox="0 0 620 290" width="100%" role="img" aria-label="Controller-Testansicht">
        <path
          d="M170 94 C190 62 235 56 310 56 C385 56 430 62 450 94 C482 112 512 172 500 224 C492 256 456 262 428 236 C410 220 392 198 372 190 L248 190 C228 198 210 220 192 236 C164 262 128 256 120 224 C108 172 138 112 170 94 Z"
          fill="rgba(255,255,255,0.025)"
          stroke={stroke}
          strokeWidth="1.6"
        />
        {/* Trigger */}
        <rect x="146" y="20" width="74" height="34" rx="11" fill={fillFor(val(6) > 0.05)} fillOpacity={opacityFor(val(6) > 0.05, val(6))} stroke={stroke} />
        <rect x="400" y="20" width="74" height="34" rx="11" fill={fillFor(val(7) > 0.05)} fillOpacity={opacityFor(val(7) > 0.05, val(7))} stroke={stroke} />
        <text x="183" y="42" textAnchor="middle" className="nc-svg-label">LT {Math.round(val(6) * 100)}%</text>
        <text x="437" y="42" textAnchor="middle" className="nc-svg-label">RT {Math.round(val(7) * 100)}%</text>
        {/* Bumper */}
        <rect x="150" y="62" width="76" height="24" rx="9" fill={fillFor(on(4))} stroke={stroke} />
        <rect x="394" y="62" width="76" height="24" rx="9" fill={fillFor(on(5))} stroke={stroke} />
        <text x="188" y="78" textAnchor="middle" className="nc-svg-label">LB</text>
        <text x="432" y="78" textAnchor="middle" className="nc-svg-label">RB</text>
        {/* D-Pad */}
        {dpad.map((d) => (
          <rect key={d.i} x={d.x} y={d.y} width={d.w} height={d.h} rx="5" fill={fillFor(on(d.i))} stroke={stroke} />
        ))}
        {/* Sticks */}
        <circle cx="218" cy="142" r="34" fill="rgba(0,0,0,0.25)" stroke={fillFor(on(10))} strokeWidth={on(10) ? 3 : 1.6} />
        <circle cx={218 + lx * 16} cy={142 + ly * 16} r="17" fill="rgba(255,255,255,0.06)" stroke={accent} strokeWidth="2" />
        <text x="218" y="200" textAnchor="middle" className="nc-svg-label">Linker Stick</text>
        <circle cx="404" cy="142" r="34" fill="rgba(0,0,0,0.25)" stroke={fillFor(on(11))} strokeWidth={on(11) ? 3 : 1.6} />
        <circle cx={404 + rx * 16} cy={142 + ry * 16} r="17" fill="rgba(255,255,255,0.06)" stroke={accent} strokeWidth="2" />
        <text x="404" y="200" textAnchor="middle" className="nc-svg-label">Rechter Stick</text>
        {/* Face buttons */}
        {face.map((b) => (
          <g key={b.i}>
            <circle cx={b.x} cy={b.y} r="17" fill={fillFor(on(b.i))} stroke={on(b.i) ? accent : b.color} strokeOpacity={on(b.i) ? 0.9 : 0.55} strokeWidth="1.8" />
            <text x={b.x} y={b.y + 4.5} textAnchor="middle" className="nc-svg-label" style={{ fill: on(b.i) ? '#04130b' : '#cfded9', fontWeight: 700 }}>
              {b.letter}
            </text>
          </g>
        ))}
        {/* Center */}
        <rect x="276" y="104" width="24" height="13" rx="5" fill={fillFor(on(8))} stroke={stroke} />
        <rect x="320" y="104" width="24" height="13" rx="5" fill={fillFor(on(9))} stroke={stroke} />
        <circle cx="310" cy="82" r="10" fill={fillFor(on(16))} stroke={stroke} />
        <text x="310" y="86" textAnchor="middle" className="nc-svg-label">N</text>
        {showLabels && (
          <>
            <text x="288" y="128" textAnchor="middle" className="nc-svg-label">Back</text>
            <text x="332" y="128" textAnchor="middle" className="nc-svg-label">Start</text>
          </>
        )}
      </svg>
      <div className="nc-schematic-legend g-small g-muted">
        {labels.slice(0, 4).map((l, i) => (
          <span key={i} className={on(i) ? 'active' : ''}>{l}</span>
        ))}
      </div>
    </div>
  );
}
