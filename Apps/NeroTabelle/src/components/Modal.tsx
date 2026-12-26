import React, { useEffect } from 'react';

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="n-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`n-dialog${props.wide ? ' wide' : ''}`} role="dialog" aria-label={props.title}>
        <div className="n-dialog-head">
          <span>{props.title}</span>
          <button className="n-btn icon sm ghost" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>
        <div className="n-dialog-body">{props.children}</div>
        {props.footer ? <div className="n-dialog-foot">{props.footer}</div> : null}
      </div>
    </div>
  );
}
