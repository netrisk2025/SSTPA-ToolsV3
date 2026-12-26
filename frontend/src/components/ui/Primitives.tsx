import { Check, ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

export type StatusTone = "neutral" | "accent" | "success" | "warning" | "error" | "info";

export function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).join(" ");
}

/* ----------------------------------------------------------------- button */

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: LucideIcon;
  /** Disables the button and marks it busy. */
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = "secondary", size = "md", icon: Icon, busy, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx("ui-button", `ui-button-${variant}`, `ui-button-${size}`, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {Icon && <Icon size={14} strokeWidth={1.5} aria-hidden="true" />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: LucideIcon;
  /** Accessible name and tooltip. */
  label: string;
  pressed?: boolean;
  /** Count or dot in the corner. */
  indicator?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon: Icon, label, pressed, indicator, className, type = "button", title, ...rest }: IconButtonProps) {
  return (
    <button type={type} className={cx("ui-icon-button", className)} aria-label={label} aria-pressed={pressed} title={title ?? label} {...rest}>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
      {indicator}
    </button>
  );
}

/* ------------------------------------------------------ segmented control */

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  options: Array<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({ label, options, value, onChange, size = "md", disabled }: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div className={cx("ui-segmented", size === "sm" && "ui-segmented-sm")} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className="ui-segment" title={option.title}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={disabled || option.disabled}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ badge */

export interface BadgeProps {
  tone?: StatusTone;
  /** Monospace, for HIDs, stereotypes and codes. */
  mono?: boolean;
  outline?: boolean;
  title?: string;
  children: ReactNode;
}

export function Badge({ tone = "neutral", mono, outline, title, children }: BadgeProps) {
  return (
    <span className={cx("ui-badge", `ui-tone-${tone}`, mono && "ui-mono", outline && "ui-badge-outline")} title={title}>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------ form fields */

interface FieldChrome {
  label?: string;
  /** Short constraint or unit; not explanatory prose. */
  hint?: string;
  error?: string | null;
}

function Field({ id, label, hint, error, children }: FieldChrome & { id: string; children: ReactNode }) {
  return (
    <div className="ui-field">
      {label && (
        <label className="ui-label" htmlFor={id}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <span className="ui-field-error" id={`${id}-note`} role="alert">
          {error}
        </span>
      ) : (
        hint && (
          <span className="ui-field-hint" id={`${id}-note`}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}

const noteFor = (id: string, { hint, error }: FieldChrome) => (hint || error ? `${id}-note` : undefined);

export interface InputProps extends InputHTMLAttributes<HTMLInputElement>, FieldChrome {
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ label, hint, error, mono, className, id: givenId, ...rest }: InputProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        className={cx("ui-input", mono && "ui-mono", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteFor(id, { hint, error })}
        {...rest}
      />
    </Field>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement>, FieldChrome {
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  ref?: Ref<HTMLSelectElement>;
}

export function Select({ label, hint, error, options, className, id: givenId, ...rest }: SelectProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        className={cx("ui-input", "ui-select", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteFor(id, { hint, error })}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>, FieldChrome {
  mono?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({ label, hint, error, mono, className, rows = 3, id: givenId, ...rest }: TextareaProps) {
  const ownId = useId();
  const id = givenId ?? ownId;
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        rows={rows}
        className={cx("ui-input", "ui-textarea", mono && "ui-mono", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteFor(id, { hint, error })}
        {...rest}
      />
    </Field>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  label: ReactNode;
  indeterminate?: boolean;
  onChange?: (checked: boolean) => void;
}

export function Checkbox({ label, indeterminate = false, onChange, className, ...rest }: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className={cx("ui-checkbox", className)}>
      <input ref={input} type="checkbox" onChange={(event) => onChange?.(event.target.checked)} {...rest} />
      <span>{label}</span>
    </label>
  );
}

/* ------------------------------------------------------------------ modal */

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** `false` keeps Escape, backdrop and Close from dismissing, e.g. mid-commit. */
  dismissible?: boolean;
  /** Content padding off, for tables and code. */
  flush?: boolean;
}

export function Modal({ open, title, onClose, children, footer, size = "md", dismissible = true, flush }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element || element.open) return;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    // showModal focuses the first control (Close), and React's autoFocus runs
    // while the dialog is still hidden, so place focus explicitly.
    const preferred =
      element.querySelector<HTMLElement>("[data-autofocus]") ??
      element.querySelector<HTMLElement>(".ui-modal-body :is(input, select, textarea, button):not(:disabled)");
    preferred?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      className={cx("ui-modal", `ui-modal-${size}`)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (dismissible) onClose();
      }}
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
      // Keys pressed in a dialog must not reach canvas or workspace shortcuts.
      onKeyDown={(event) => {
        event.stopPropagation();
        // Chromium closes on a second Escape without a cancel event.
        if (event.key === "Escape") {
          event.preventDefault();
          if (dismissible) onClose();
        }
      }}
    >
      <div className="ui-modal-frame">
        <header className="ui-modal-header">
          <h2 id={titleId}>{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} disabled={!dismissible} />
        </header>
        <div className={cx("ui-modal-body", flush && "ui-modal-flush")}>{children}</div>
        {footer && <footer className="ui-modal-footer">{footer}</footer>}
      </div>
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = "Cancel", danger, busy, confirmDisabled, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      size="sm"
      onClose={onCancel}
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onCancel} disabled={busy} data-autofocus={danger || undefined}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} busy={busy} disabled={confirmDisabled} data-autofocus={!danger || undefined}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message}
    </Modal>
  );
}

/* ------------------------------------------------------------ empty state */

export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="ui-empty">
      <p>{title}</p>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ menus */

export type MenuItem =
  | { type: "separator"; id: string }
  | { type: "heading"; id: string; label: string }
  | {
      type?: "item";
      id: string;
      label: string;
      /** Right-aligned monospace detail: HID or shortcut. */
      detail?: string;
      icon?: LucideIcon;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      title?: string;
      onSelect: () => void;
    };

export interface ContextMenuProps {
  open: boolean;
  /** Viewport pixels. */
  x: number;
  y: number;
  label: string;
  items: MenuItem[];
  onClose: () => void;
  /** Aligns the right edge to `x`. */
  alignEnd?: boolean;
  /** Button that owns the menu; pressing it is left to its own handler. */
  trigger?: RefObject<HTMLElement | null>;
}

export function ContextMenu({ open, x, y, label, items, onClose, alignEnd, trigger }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    if (!open || !menu.current) {
      setPosition(null);
      return;
    }
    const { offsetWidth, offsetHeight } = menu.current;
    const margin = 8;
    setPosition({
      left: Math.max(margin, Math.min(alignEnd ? x - offsetWidth : x, window.innerWidth - offsetWidth - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - offsetHeight - margin)),
    });
  }, [open, x, y, alignEnd, items.length]);

  useEffect(() => {
    if (!open) return;
    const returnFocus = document.activeElement as (Element & { focus?: () => void }) | null;
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger?.current?.contains(target)) close.current();
    };
    const dismissNow = () => close.current();
    document.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("resize", dismissNow);
    window.addEventListener("blur", dismissNow);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("resize", dismissNow);
      window.removeEventListener("blur", dismissNow);
      // Leave focus alone if the chosen action already moved it.
      if (!document.activeElement || document.activeElement === document.body) returnFocus?.focus?.();
    };
  }, [open, trigger]);

  if (!open) return null;

  const handleKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
      return;
    }
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "ArrowDown"
        ? (current + 1) % buttons.length
        : event.key === "ArrowUp"
          ? (current - 1 + buttons.length) % buttons.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    buttons[next].focus();
  };

  const hasLeading = items.some((item) => (item.type === undefined || item.type === "item") && (item.icon || item.checked !== undefined));

  return (
    <div
      ref={menu}
      className="ui-menu"
      role="menu"
      aria-label={label}
      style={position ?? { left: x, top: y, visibility: "hidden" }}
      onKeyDown={handleKey}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => {
        if (item.type === "separator") return <div key={item.id} className="ui-menu-separator" role="separator" />;
        if (item.type === "heading") {
          return (
            <div key={item.id} className="ui-menu-heading" role="presentation">
              {item.label}
            </div>
          );
        }
        const Icon = item.checked ? Check : item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            className={cx("ui-menu-item", item.danger && "ui-menu-danger")}
            disabled={item.disabled}
            title={item.title}
            onPointerEnter={(event) => event.currentTarget.focus()}
            onClick={(event) => {
              event.stopPropagation();
              onClose();
              item.onSelect();
            }}
          >
            {hasLeading && (
              <span className="ui-menu-leading">{Icon && <Icon size={14} strokeWidth={1.5} aria-hidden="true" />}</span>
            )}
            <span className="ui-menu-label">{item.label}</span>
            {item.detail && <span className="ui-menu-detail">{item.detail}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Tracks an anchored menu for a trigger button. */
export function useAnchoredMenu(alignEnd = false) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = () => {
    const rect = trigger.current?.getBoundingClientRect();
    setAnchor(anchor || !rect ? null : { x: alignEnd ? rect.right : rect.left, y: rect.bottom + 4 });
  };
  return {
    trigger,
    triggerProps: { "aria-haspopup": "menu" as const, "aria-expanded": anchor !== null, onClick: toggle },
    menuProps: { open: anchor !== null, x: anchor?.x ?? 0, y: anchor?.y ?? 0, onClose: close, alignEnd, trigger },
  };
}

/* ----------------------------------------------------------------- toasts */

export interface Toast {
  id: string;
  kind: "success" | "info" | "warning" | "error";
  message: string;
  detail?: string;
}

const TOAST_ICON = { success: CircleCheck, info: Info, warning: TriangleAlert, error: CircleAlert };
const TOAST_LIFETIME = 6000;

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const [held, setHeld] = useState(false);
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => {
    dismiss.current = onDismiss;
  });
  // Errors and warnings stay until dismissed.
  const expires = toast.kind === "success" || toast.kind === "info";
  useEffect(() => {
    if (!expires || held) return;
    const timer = setTimeout(() => dismiss.current(toast.id), TOAST_LIFETIME);
    return () => clearTimeout(timer);
  }, [expires, held, toast.id]);
  const Icon = TOAST_ICON[toast.kind];
  return (
    <div
      className={cx("ui-toast", `ui-tone-${toast.kind}`)}
      role={toast.kind === "error" ? "alert" : "status"}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <Icon className="ui-toast-icon" size={16} strokeWidth={1.5} aria-hidden="true" />
      <div className="ui-toast-text">
        <strong>{toast.message}</strong>
        {toast.detail && <span>{toast.detail}</span>}
      </div>
      <IconButton icon={X} label="Dismiss" onClick={() => onDismiss(toast.id)} />
    </div>
  );
}

export function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return (
    <div className="ui-toasts">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------- layout behaviour */

export interface DisclosureProps {
  title: ReactNode;
  count?: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Header row with a chevron; children mount only while open. */
export function Disclosure({ title, count, open, onToggle, actions, children, className }: DisclosureProps) {
  const id = useId();
  return (
    <section className={cx("ui-disclosure", className)}>
      <div className="ui-disclosure-header">
        <button type="button" className="ui-disclosure-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onToggle(!open)}>
          <ChevronRight className="ui-chevron" size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="ui-disclosure-title">{title}</span>
          {count !== undefined && <span className="ui-count">{count}</span>}
        </button>
        {actions}
      </div>
      {open && (
        <div className="ui-disclosure-body" id={id}>
          {children}
        </div>
      )}
    </section>
  );
}

export interface ResizeHandleProps {
  label: string;
  /** Current size of the panel being resized, in pixels. */
  size: number;
  min: number;
  max: number;
  /** Edge of the panel the handle sits on. */
  edge: "left" | "right";
  onResize: (size: number) => void;
}

export function ResizeHandle({ label, size, min, max, edge, onResize }: ResizeHandleProps) {
  const start = useRef<{ x: number; size: number } | null>(null);
  const direction = edge === "right" ? 1 : -1;
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)));
  const finish = (event: ReactPointerEvent<HTMLDivElement>) => {
    start.current = null;
    event.currentTarget.removeAttribute("data-active");
  };
  return (
    <div
      className={cx("ui-resize", `ui-resize-${edge}`)}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.setAttribute("data-active", "");
        start.current = { x: event.clientX, size };
      }}
      onPointerMove={(event) => {
        if (start.current) onResize(clamp(start.current.size + (event.clientX - start.current.x) * direction));
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        onResize(clamp(size + step * direction));
      }}
    />
  );
}

export interface SplitPaneProps {
  primary: ReactNode;
  /** Omit to show the primary pane alone; the primary stays mounted. */
  secondary?: ReactNode;
  /** Primary share, 0–1. */
  ratio: number;
  onRatioChange: (ratio: number) => void;
}

export function SplitPane({ primary, secondary, ratio, onRatioChange }: SplitPaneProps) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const split = Boolean(secondary);
  return (
    <div className="ui-split" ref={container}>
      <div className="ui-split-pane" style={split ? { flex: `0 0 ${ratio * 100}%` } : undefined}>
        {primary}
        {split && width > 0 && (
          <ResizeHandle
            label="Resize split"
            edge="right"
            size={Math.round(width * ratio)}
            min={Math.round(width * 0.2)}
            max={Math.round(width * 0.8)}
            onResize={(size) => onRatioChange(size / width)}
          />
        )}
      </div>
      {split && <div className="ui-split-pane">{secondary}</div>}
    </div>
  );
}
