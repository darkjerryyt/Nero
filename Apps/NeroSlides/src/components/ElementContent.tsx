import React from 'react';
import { chartToSvg } from '@nero/platform';
import { assetUrl } from '../assets';
import type { AssetMap, ShapeElement, SlideElement, SlideTheme, TableElement, TextElement } from '../types';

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
}: {
  el: SlideElement;
  theme: SlideTheme;
  assets: AssetMap;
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
  return <TableContent el={el} />;
}
