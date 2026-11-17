import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleX, Copy, Info, LoaderCircle, TriangleAlert, X } from 'lucide-react';

export function Card({ title, subtitle, right, children, flush, fill, className = '', ...rest }) {
  return (
    <section className={`card ${className}`} {...rest}>
      {(title || right) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {right && <div className="right">{right}</div>}
        </header>
      )}
      <div className={`card-body${flush ? ' flush' : ''}${fill ? ' fill' : ''}`}>{children}</div>
    </section>
  );
}

export function Button({ variant = '', size = '', icon: Icon, children, className = '', type = 'button', busy, disabled, ...rest }) {
  const cls = ['btn', variant, size, !children ? 'icon' : '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || busy} {...rest}>
      {busy ? <LoaderCircle size={15} className="spin" /> : Icon ? <Icon size={15} strokeWidth={2.2} /> : null}
      {children}
    </button>
  );
}

export function PageHead({ title, subtitle, crumb, children }) {
  return (
    <div className="page-head">
      <div>
        {crumb}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="actions no-print">{children}</div>}
    </div>
  );
}

export function Field({ label, hint, error, htmlFor, className = '', children }) {
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Notice({ tone = '', title, children, icon: Icon }) {
  const Ico = Icon || (tone === 'bad' ? CircleX : tone === 'warn' ? TriangleAlert : Info);
  return (
    <div className={`notice ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Ico size={16} />
      <div>
        {title && <strong>{title} </strong>}
        {children}
      </div>
    </div>
  );
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="empty">
      {Icon && <Icon size={30} strokeWidth={1.6} />}
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function Spinner() {
  return (
    <div className="spinner" role="status" aria-label="Loading">
      <LoaderCircle size={26} className="spin" />
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <Notice tone="bad" title="Could not load this.">
      {error.message}{' '}
      {onRetry && (
        <button className="btn sm" onClick={onRetry} style={{ marginLeft: 6 }}>
          Try again
        </button>
      )}
    </Notice>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count !== undefined && <span className="n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ options, value, onChange, label }) {
  return (
    <div className="toggle" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.icon && <o.icon size={13} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pager">
      <span>
        {from}–{to} of {total}
      </span>
      <span className="spacer" />
      <Button size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" />
      <span className="num">
        Page {page} of {pages}
      </span>
      <Button size="sm" icon={ChevronRight} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" />
    </div>
  );
}

export function HashBox({ value, label = 'SHA-256 fingerprint' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className="hash">
      <code aria-label={label}>{value}</code>
      <Button size="sm" variant="ghost" icon={copied ? Check : Copy} onClick={copy} aria-label="Copy fingerprint">
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const first = ref.current && ref.current.querySelector('textarea, input, select, button.primary');
    if (first) first.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <Button variant="ghost" icon={X} onClick={onClose} aria-label="Close" />
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">{footer}</div>
      </div>
    </div>
  );
}

/* ---- toasts ---- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, tone = '') => {
    const id = Math.random().toString(36).slice(2);
    setItems((list) => [...list, { id, message, tone }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.tone === 'bad' ? <CircleX size={17} /> : <Check size={17} />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---- data loading: keeps the previous result on screen while refetching ---- */
export function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState((s) => ({ data: s.data, error, loading: false })));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload };
}

export function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([entry]) => setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}
