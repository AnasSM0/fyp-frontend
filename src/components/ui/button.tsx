import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "plain";
type Size = "sm" | "md" | "lg";

export type ButtonProps = {
  variant?: Variant;
  size?: Size;
  href?: string;
  loading?: boolean;
  children?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>;

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3.5 text-[13px]",
  md: "h-10 px-5 text-[15px]",
  lg: "h-12 px-6 text-[17px]",
};

const VARIANT: Record<Variant, string> = {
  primary: "bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]",
  secondary:
    "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)]",
  plain: "text-[var(--color-accent-ink)] hover:underline underline-offset-4",
};

/** Apple-style pill button. Renders a Next Link when `href` is set. Press feedback is built in. */
export function Button({
  variant = "primary",
  size = "md",
  href,
  loading = false,
  disabled,
  className,
  children,
  type,
  ...rest
}: ButtonProps) {
  const classes = cn(
    "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium",
    "transition-[transform,background-color,color,box-shadow] duration-150 ease-out active:scale-[0.97]",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    variant === "plain" ? "h-auto px-0 text-[inherit]" : cn("rounded-full", SIZE[size]),
    VARIANT[variant],
    className
  );
  const content = (
    <>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden /> : null}
      {children}
      {variant === "plain" ? <ChevronRight className="h-[1em] w-[1em] shrink-0" strokeWidth={2} aria-hidden /> : null}
    </>
  );

  if (href) {
    const inert = disabled || loading;
    return (
      <Link
        href={href}
        className={classes}
        data-ui="button"
        data-variant={variant}
        aria-disabled={inert || undefined}
        tabIndex={inert ? -1 : undefined}
        onClick={rest.onClick as never}
        id={rest.id}
        aria-label={rest["aria-label"]}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type={type ?? "button"}
      className={classes}
      data-ui="button"
      data-variant={variant}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {content}
    </button>
  );
}
