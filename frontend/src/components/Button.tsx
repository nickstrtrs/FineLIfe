// "3D" buttons from the style guide (§4): a solid bottom shadow that the button
// sinks into when pressed. Real <button>/<a> only; icon-only buttons need a label.

import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "info";

const base =
  "inline-flex items-center justify-center gap-2 rounded-tile font-bold min-h-[var(--target-min)] min-w-[var(--target-min)] " +
  "transition-[transform,box-shadow,filter] duration-150 ease-out select-none no-underline " +
  "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

const pressable = "hover:brightness-105 active:translate-y-1 active:shadow-none";

const variants: Record<ButtonVariant, string> = {
  primary: `bg-btn text-btn-ink shadow-[0_4px_0_var(--btn-shadow)] ${pressable}`,
  secondary: `bg-surface text-ink border-2 border-line-strong shadow-[0_4px_0_var(--border-strong)] ${pressable}`,
  info: `bg-blue text-blue-ink shadow-[0_4px_0_var(--blue-600)] ${pressable}`,
  danger: `bg-error text-white shadow-[0_4px_0_#7a1a14] ${pressable}`,
  ghost: "bg-transparent text-ink hover:bg-sunken",
};

const disabled =
  "disabled:bg-disabled-bg disabled:text-disabled disabled:shadow-[0_4px_0_var(--disabled-shadow)] disabled:border-transparent " +
  "disabled:active:translate-y-0 disabled:hover:brightness-100";

export function buttonClass({ variant = "primary", block = false, compact = false }: { variant?: ButtonVariant; block?: boolean; compact?: boolean } = {}) {
  return [base, variants[variant], disabled, compact ? "px-3 py-2" : "px-6 py-3", block ? "w-full" : ""].join(" ");
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; block?: boolean; compact?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, block, compact, className = "", type = "button", ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={`${buttonClass({ variant, block, compact })} ${className}`} {...rest} />;
});

/** A link that looks like a button (navigation, not an action). */
export function ButtonLink({ variant, block, compact, className = "", ...rest }: LinkProps & { variant?: ButtonVariant; block?: boolean; compact?: boolean }) {
  return <Link className={`${buttonClass({ variant, block, compact })} ${className}`} {...rest} />;
}

/** An external or file link that looks like a button. */
export function ButtonA({ variant, block, compact, className = "", ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: ButtonVariant; block?: boolean; compact?: boolean }) {
  return <a className={`${buttonClass({ variant, block, compact })} ${className}`} {...rest} />;
}

/** Square icon button; `label` is required (it is the accessible name). */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: ButtonVariant }>(
  function IconButton({ label, variant = "ghost", className = "", type = "button", children, ...rest }, ref) {
    return (
      <button ref={ref} type={type} aria-label={label} title={label} className={`${buttonClass({ variant, compact: true })} ${className}`} {...rest}>
        {children}
      </button>
    );
  },
);
