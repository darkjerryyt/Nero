import React from 'react';
import { chartToSvg } from '@nero/platform';
import { assetUrl } from '../assets';
import type { AssetMap, InkElement, MediaElement, ShapeElement, SlideElement, SlideTheme, TableElement, TextElement } from '../types';

export function displayText(text: string, bullets: boolean): string {
  if (!bullets) return text;
  return text
    .split('\n')
    .map((line) => (line.trim() ? `• ${line}` : ''))
    .join('\n');
}

export function shapeStyle(el: ShapeElement): { radius: string; color: string; stroke: string; sw: number } {
  const sw = el.strokeWidth || 0;
  const stroke = el.stroke && el.stroke !== 'transparent' ? el.stroke : 'transparent';
  const radius = el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? `${Math.min(el.w, el.h) * 0.12}px` : '0';
  return { radius, color: el.fill || 'transparent', stroke, sw };
}

function starPoints(w: number, h: number): string {
  const cx = w / 2;
  const cy = h / 2;
  const outerX = w / 2;
  const outerY = h / 2;
  const inner = 0.42;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 1 : inner;
    pts.push(`${(cx + outerX * r * Math.cos(angle)).toFixed(2)},${(cy + outerY * r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export function ShapeContent({ el }: { el: ShapeElement }) {
  const { radius, color, stroke, sw } = shapeStyle(el);
  const w = Math.max(1, el.w);
  const h = Math.max(1, el.h);

  if (el.shape === 'line') {
    const th = Math.max(1, sw || 2);
    const lineColor = stroke !== 'transparent' ? stroke : el.fill !== 'transparent' ? el.fill : '#00ff00';
    return (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: h / 2 - th / 2,
          width: '100%',
          height: th,
          background: lineColor,
          borderRadius: th,
        }}
      />
    );
  }
  if (el.shape === 'arrow') {
    const arrowColor = stroke !== 'transparent' && sw > 0 ? stroke : el.fill !== 'transparent' ? el.fill : '#00ff00';
    const swVal = Math.max(2, sw || 4);
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        <line
          x1={0}
          y1={h / 2}
          x2={Math.max(1, w - swVal * 3)}
          y2={h / 2}
          stroke={arrowColor}
          strokeWidth={swVal}
          strokeLinecap="round"
        />
        <polygon
          points={`${w},${h / 2} ${Math.max(0, w - swVal * 4)},${h / 2 - swVal * 2.4} ${Math.max(0, w - swVal * 4)},${h / 2 + swVal * 2.4}`}
          fill={arrowColor}
        />
      </svg>
    );
  }
  if (el.shape === 'triangle') {
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        <polygon points={`${w / 2},0 ${w},${h} 0,${h}`} fill={color} stroke={stroke} strokeWidth={sw} />
      </svg>
    );
  }
  if (el.shape === 'diamond') {
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} fill={color} stroke={stroke} strokeWidth={sw} />
      </svg>
    );
  }
  if (el.shape === 'star') {
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        <polygon points={starPoints(w, h)} fill={color} stroke={stroke} strokeWidth={sw} />
      </svg>
    );
  }
  if (el.shape === 'callout') {
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
        <path
          d={`M${Math.min(30, w * 0.14)} 0 H${w - Math.min(30, w * 0.14)} Q${w} 0 ${w} ${Math.min(30, h * 0.2)} V${h * 0.72} Q${w} ${h * 0.86} ${w - Math.min(30, w * 0.14)} ${h * 0.86} H${w * 0.34} L${w * 0.2} ${h} L${w * 0.22} ${h * 0.86} H${Math.min(30, w * 0.14)} Q0 ${h * 0.86} 0 ${h * 0.72} V${Math.min(30, h * 0.2)} Q0 0 ${Math.min(30, w * 0.14)} 0 Z`}
          fill={color}
          stroke={stroke}
          strokeWidth={sw}
        />
      </svg>
    );
  }
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: color,
        border: sw > 0 && stroke !== 'transparent' ? `${sw}px solid ${stroke}` : 'none',
        borderRadius: radius,
        boxSizing: 'border-box',
      }}
    />
  );
}

function TableContent({ el }: { el: TableElement }) {
  return (
    <div style={{ width: '100%', height: '100%', overflow: 'hidden' }}>
      <table
        style={{
          width: '100%',
          height: '100%',
          borderCollapse: 'collapse',
          tableLayout: 'fixed',
          fontSize: el.fontSize,
          color: el.color,
          fontFamily: 'inherit',
          lineHeight: 1.3,
        }}
      >
        <tbody>
          {el.rows.map((row, ri) => {
            const isHeader = el.headerRow && ri === 0;
            return (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    style={{
                      border: `1px solid ${el.borderColor}`,
                      padding: '4px 8px',
                      textAlign: 'left',
                      verticalAlign: 'middle',
                      wordBreak: 'break-word',
                      background: isHeader ? el.headerBg : 'transparent',
                      fontWeight: isHeader ? 700 : 400,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function InkContent({ el }: { el: InkElement }) {
  const pts = el.points || [];
  if (!pts.length) return <div style={{ width: '100%', height: '100%' }} />;
  const w = Math.max(1, el.w);
  const h = Math.max(1, el.h);
  const pointsStr = pts.map((p) => `${(p.x * w).toFixed(2)},${(p.y * h).toFixed(2)}`).join(' ');
  return (
    <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} style={{ overflow: 'visible', display: 'block', pointerEvents: 'none' }}>
      {pts.length === 1 ? (
        <circle cx={pts[0].x * w} cy={pts[0].y * h} r={Math.max(1, (el.strokeWidth || 6) / 2)} fill={el.color} />
      ) : (
        <polyline
          points={pointsStr}
          fill="none"
          stroke={el.color}
          strokeWidth={Math.max(1, el.strokeWidth || 6)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function MediaContent({
  el,
  theme,
  assets,
  interactive = false,
}: {
  el: MediaElement;
  theme: SlideTheme;
  assets: AssetMap;
  interactive?: boolean;
}) {
  const url = assetUrl(assets, el.assetId);
  const isVideo = el.mediaType === 'video';
  if (!url) {
    return (
      <div className="el-missing" style={{ color: theme.muted, borderColor: theme.muted }}>
        {isVideo ? 'Video fehlt' : 'Audio fehlt'}
      </div>
    );
  }
  if (interactive) {
    if (isVideo) {
      return (
        <video
          src={url}
          controls
          autoPlay
          playsInline
          style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000', display: 'block' }}
        />
      );
    }
    return <audio src={url} controls autoPlay style={{ width: '100%', height: 54 }} />;
  }
  if (isVideo) {
    return (
      <div className="el-media-placeholder" style={{ borderColor: theme.accent, color: theme.text, background: theme.panel }}>
        <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="22" fill="none" stroke={theme.accent} strokeWidth="2.5" />
          <polygon points="19,14 35,24 19,34" fill={theme.accent} />
        </svg>
        <span>Video · {el.assetId.replace(/^media-[^-]+-/, '')}</span>
      </div>
    );
  }
  return (
    <div className="el-media-placeholder audio" style={{ borderColor: theme.accent, color: theme.text, background: theme.panel }}>
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" fill={theme.accent} />
        <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke={theme.accent} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <span>Audio · {el.assetId.replace(/^media-[^-]+-/, '')}</span>
    </div>
  );
}

export function TextContent({ el, theme }: { el: TextElement; theme: SlideTheme }) {
  const justify = el.valign === 'middle' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start';
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: justify,
        fontFamily: el.fontFamily || theme.bodyFont,
        fontSize: el.fontSize,
        lineHeight: 1.25,
        color: el.color,
        fontWeight: el.bold ? 700 : 400,
        fontStyle: el.italic ? 'italic' : 'normal',
        textDecoration: el.underline ? 'underline' : 'none',
        textAlign: el.align,
        padding: '6px 8px',
        boxSizing: 'border-box',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        overflowWrap: 'anywhere',
      }}
    >
      {displayText(el.text, el.bullets)}
    </div>
  );
}

export function ElementContent({
  el,
  theme,
  assets,
  interactive = false,
}: {
  el: SlideElement;
  theme: SlideTheme;
  assets: AssetMap;
  interactive?: boolean;
}) {
  if (el.kind === 'text') return <TextContent el={el} theme={theme} />;
  if (el.kind === 'shape') return <ShapeContent el={el} />;
  if (el.kind === 'image') {
    const url = assetUrl(assets, el.assetId);
    if (!url) {
      return (
        <div className="el-missing" style={{ color: theme.muted, borderColor: theme.muted }}>
          Bild fehlt
        </div>
      );
    }
    return (
      <img
        src={url}
        alt=""
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: el.fit, display: 'block', pointerEvents: 'none' }}
      />
    );
  }
  if (el.kind === 'chart') {
    const svg = chartToSvg(el.spec, {
      width: Math.max(120, Math.round(el.w)),
      height: Math.max(80, Math.round(el.h)),
      textColor: theme.text,
      background: 'transparent',
    });
    return (
      <div
        style={{ width: '100%', height: '100%', overflow: 'hidden' }}
        // chartToSvg erzeugt reines, escaptes SVG-Markup aus geprüften Daten.
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  }
  if (el.kind === 'ink') return <InkContent el={el} />;
  if (el.kind === 'media') return <MediaContent el={el} theme={theme} assets={assets} interactive={interactive} />;
  return <TableContent el={el} />;
}
