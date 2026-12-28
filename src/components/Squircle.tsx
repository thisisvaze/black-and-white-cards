import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

let cachedSupportsSquircle: boolean | null = null;

function supportsNativeSquircle(): boolean {
  if (cachedSupportsSquircle !== null) return cachedSupportsSquircle;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    cachedSupportsSquircle = CSS.supports('corner-shape', 'squircle');
  } else {
    cachedSupportsSquircle = false;
  }
  return cachedSupportsSquircle;
}

/**
 * Generates an Apple-style G2 continuous superellipse (n=5) SVG path
 * for a rectangle of size (w, h) with corner radius r and optional stroke inset.
 */
function buildSquirclePath(w: number, h: number, radius: number, inset: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = Math.max(inset, w - inset);
  const y1 = Math.max(inset, h - inset);
  const rw = (x1 - x0) / 2;
  const rh = (y1 - y0) / 2;
  const r = Math.max(0, Math.min(radius - inset, rw, rh));

  if (r <= 0.5) {
    return `M${x0},${y0} H${x1} V${y1} H${x0} Z`;
  }

  const p = 2 / 5; // n = 5 superellipse
  const steps = 10;
  const pts: string[] = [];

  const pushPt = (x: number, y: number, cmd: 'M' | 'L' = 'L') => {
    pts.push(`${cmd}${x.toFixed(2)},${y.toFixed(2)}`);
  };

  // Top-left corner: (x0, y0 + r) -> (x0 + r, y0)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    const x = x0 + r * (1 - Math.pow(Math.cos(t), p));
    const y = y0 + r * (1 - Math.pow(Math.sin(t), p));
    pushPt(x, y, i === 0 ? 'M' : 'L');
  }

  // Top-right corner: (x1 - r, y0) -> (x1, y0 + r)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    const x = x1 - r + r * Math.pow(Math.sin(t), p);
    const y = y0 + r * (1 - Math.pow(Math.cos(t), p));
    pushPt(x, y);
  }

  // Bottom-right corner: (x1, y1 - r) -> (x1 - r, y1)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    const x = x1 - r * (1 - Math.pow(Math.cos(t), p));
    const y = y1 - r + r * Math.pow(Math.sin(t), p);
    pushPt(x, y);
  }

  // Bottom-left corner: (x0 + r, y1) -> (x0, y1 - r)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    const x = x0 + r * (1 - Math.pow(Math.sin(t), p));
    const y = y1 - r * (1 - Math.pow(Math.cos(t), p));
    pushPt(x, y);
  }

  pts.push('Z');
  return pts.join(' ');
}

export interface SquircleProps {
  radius?: number;
  borderWidth?: number;
  borderColor?: string;
  dashed?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function Squircle({
  radius = 22,
  borderWidth = 2,
  borderColor = 'var(--fg)',
  dashed = false,
  className = '',
  style,
  children,
}: SquircleProps) {
  const native = supportsNativeSquircle();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    if (native) return;
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width * 10) / 10;
      const h = Math.round(rect.height * 10) / 10;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [native]);

  const paths = useMemo(() => {
    if (native || size.w <= 0 || size.h <= 0) return null;
    const fillPath = buildSquirclePath(size.w, size.h, radius, 0);
    const strokePath =
      borderWidth > 0 ? buildSquirclePath(size.w, size.h, radius, borderWidth / 2) : null;
    return { fillPath, strokePath };
  }, [native, size.w, size.h, radius, borderWidth]);

  const hostStyle: CSSProperties = native
    ? {
        borderRadius: radius,
        ...({ cornerShape: 'squircle' } as CSSProperties),
        border: borderWidth > 0 ? `${borderWidth}px ${dashed ? 'dashed' : 'solid'} ${borderColor}` : undefined,
        ...style,
      }
    : {
        borderRadius: radius,
        clipPath: paths ? `path('${paths.fillPath}')` : undefined,
        WebkitClipPath: paths ? `path('${paths.fillPath}')` : undefined,
        ...style,
      };

  return (
    <div ref={hostRef} className={`squircle-host ${className}`} style={hostStyle}>
      {children}
      {!native && paths?.strokePath && borderWidth > 0 && (
        <svg
          aria-hidden="true"
          className="squircle-svg"
          viewBox={`0 0 ${size.w} ${size.h}`}
          preserveAspectRatio="none"
        >
          <path
            d={paths.strokePath}
            fill="none"
            stroke={borderColor}
            strokeWidth={borderWidth}
            strokeDasharray={dashed ? '6 5' : undefined}
          />
        </svg>
      )}
    </div>
  );
}
