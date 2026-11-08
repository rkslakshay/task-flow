"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown, X } from "lucide-react";
import { Checkbox as RCheckbox, Dialog as RDialog, DropdownMenu as RMenu, Popover as RPopover, Select as RSelect, Switch as RSwitch, Tooltip as RTooltip } from "radix-ui";
import { forwardRef, type ComponentProps, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

/** The design-system primitives, in the shadcn/ui style: Radix behaviour, our own Tailwind skin. */

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const buttonStyles = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors select-none disabled:opacity-50 disabled:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-fg hover:bg-accent-strong",
        secondary: "bg-surface-2 text-ink border border-line hover:bg-surface-3",
        ghost: "text-muted hover:bg-surface-2 hover:text-ink",
        danger: "bg-danger/12 text-danger hover:bg-danger/20",
      },
      // Small controls grow on phones: fingers need more room than cursors.
      size: { sm: "h-7 px-2.5 text-xs max-sm:h-9 max-sm:px-3 [&_svg]:size-3.5", md: "h-9 px-3 text-[13px] [&_svg]:size-4", lg: "h-11 px-4 text-sm [&_svg]:size-4", icon: "size-8 max-sm:size-10 [&_svg]:size-4", iconSm: "size-7 max-sm:size-9 [&_svg]:size-3.5" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export const Button = forwardRef<HTMLButtonElement, ComponentProps<"button"> & VariantProps<typeof buttonStyles>>(function Button({ className, variant, size, type = "button", ...props }, ref) {
  return <button ref={ref} type={type} className={cn(buttonStyles({ variant, size }), className)} {...props} />;
});

const fieldClass =
  "w-full rounded-lg border border-line bg-surface-2/60 px-3 text-[13px] text-ink placeholder:text-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none";

export const Input = forwardRef<HTMLInputElement, ComponentProps<"input">>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(fieldClass, "h-9", className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<"textarea">>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(fieldClass, "min-h-20 resize-y py-2 leading-relaxed", className)} {...props} />;
});

/** Use `group` when the field holds buttons or several inputs: a <label> would rename them all to its own text. */
export function Field({ label, error, hint, children, className, group }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string; group?: boolean }) {
  const content = (
    <>
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-danger">{error}</span> : hint ? <span className="mt-1 block text-xs text-faint">{hint}</span> : null}
    </>
  );
  return group ? (
    <div role="group" aria-label={label} className={cn("block", className)}>{content}</div>
  ) : (
    <label className={cn("block", className)}>{content}</label>
  );
}

export function Card({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("card-sheen rounded-xl border border-line", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ title, action, subtitle }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
      <div className="min-w-0">
        <h2 className="text-[13px] font-medium">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-faint">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="relative mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Empty({ icon, title, body, action, className }: { icon: ReactNode; title: string; body?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="mb-3 flex size-11 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted [&_svg]:size-5">{icon}</div>
      <p className="text-sm font-medium">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-[13px] text-muted">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Progress({ value, color, className, label }: { value: number; color?: string; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label} className={cn("h-1.5 overflow-hidden rounded-full bg-surface-3", className)}>
      <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${v}%`, background: color ?? "var(--accent)" }} />
    </div>
  );
}

export function Badge({ color, children, className }: { color?: string; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn("inline-flex max-w-40 items-center gap-1 truncate rounded-md border border-line px-1.5 py-px text-[11px] leading-[18px] text-muted", className)}
      // Text mixes toward the theme's ink: a pure hue is unreadable on at least one theme.
      style={color ? { color: `color-mix(in oklab, ${color} 45%, var(--text))`, borderColor: `${color}55`, background: `${color}14` } : undefined}
    >
      {children}
    </span>
  );
}

export function Dialog({ open, onOpenChange, title, description, children, className, hideTitle }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: string; children: ReactNode; className?: string; hideTitle?: boolean }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="anim-overlay fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
        <RDialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          // Focus the dialog itself rather than ringing its close button; a child with autoFocus still wins.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className={cn(
            "fixed z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden border border-line-strong bg-surface shadow-float focus:outline-none focus-visible:outline-none",
            "anim-sheet inset-x-0 bottom-0 rounded-t-2xl sm:anim-in sm:inset-x-auto sm:bottom-auto sm:top-[10dvh] sm:left-1/2 sm:max-h-[80dvh] sm:max-w-lg sm:-translate-x-1/2 sm:rounded-2xl",
            className,
          )}
        >
          <div className={cn("flex items-center justify-between gap-3 px-5 pt-4 pb-2", hideTitle && "sr-only")}>
            <div className="min-w-0">
              <RDialog.Title className="text-[15px] font-semibold">{title}</RDialog.Title>
              {description ? <RDialog.Description className="mt-0.5 text-[13px] text-muted">{description}</RDialog.Description> : null}
            </div>
            <RDialog.Close asChild>
              <Button variant="ghost" size="iconSm" aria-label="Close">
                <X />
              </Button>
            </RDialog.Close>
          </div>
          {/* The scroll padding keeps focused fields clear of any sticky footer inside. */}
          <div className="min-h-0 flex-1 scroll-pb-16 overflow-y-auto px-5 pb-5 pt-2">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Confirm({ open, onOpenChange, title, body, confirmLabel = "Delete", onConfirm }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; body: string; confirmLabel?: string; onConfirm: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} className="sm:max-w-sm">
      <p className="text-[13px] text-muted">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

export const Menu = RMenu.Root;
export const MenuTrigger = RMenu.Trigger;

export function MenuContent({ className, children, align = "end", ...props }: ComponentProps<typeof RMenu.Content>) {
  return (
    <RMenu.Portal>
      <RMenu.Content align={align} sideOffset={4} collisionPadding={8} className={cn("anim-in z-50 min-w-44 rounded-xl border border-line-strong bg-surface-2 p-1 shadow-float", className)} {...props}>
        {children}
      </RMenu.Content>
    </RMenu.Portal>
  );
}

export function MenuItem({ className, danger, ...props }: ComponentProps<typeof RMenu.Item> & { danger?: boolean }) {
  return (
    <RMenu.Item
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-surface-3 [&_svg]:size-4 [&_svg]:text-muted",
        danger && "text-danger [&_svg]:text-danger",
        className,
      )}
      {...props}
    />
  );
}

export const MenuSeparator = () => <RMenu.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => <RMenu.Label className="px-2.5 py-1 text-[11px] text-faint">{children}</RMenu.Label>;

export const Popover = RPopover.Root;
export const PopoverTrigger = RPopover.Trigger;
export const PopoverClose = RPopover.Close;
export function PopoverContent({ className, children, align = "start", ...props }: ComponentProps<typeof RPopover.Content>) {
  return (
    <RPopover.Portal>
      <RPopover.Content align={align} sideOffset={6} collisionPadding={8} className={cn("anim-in z-50 rounded-xl border border-line-strong bg-surface-2 p-3 shadow-float focus:outline-none", className)} {...props}>
        {children}
      </RPopover.Content>
    </RPopover.Portal>
  );
}

export function Select({ value, onValueChange, options, placeholder, className, ariaLabel }: { value: string; onValueChange: (v: string) => void; options: { value: string; label: string; color?: string }[]; placeholder?: string; className?: string; ariaLabel?: string }) {
  return (
    <RSelect.Root value={value} onValueChange={onValueChange}>
      <RSelect.Trigger aria-label={ariaLabel} className={cn(fieldClass, "flex h-9 items-center justify-between gap-2 text-left data-[placeholder]:text-faint [&>span:first-child]:min-w-0 [&>span:first-child]:truncate", className)}>
        <RSelect.Value placeholder={placeholder} />
        <RSelect.Icon>
          <ChevronDown className="size-3.5 text-faint" />
        </RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content position="popper" sideOffset={4} collisionPadding={8} className="anim-in z-[60] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-line-strong bg-surface-2 shadow-float">
          <RSelect.Viewport className="p-1">
            {options.map((o) => (
              <RSelect.Item key={o.value} value={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-7 pl-2.5 text-[13px] outline-none data-[highlighted]:bg-surface-3 relative">
                {o.color ? <span className="size-2 shrink-0 rounded-full" style={{ background: o.color }} /> : null}
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator className="absolute right-2">
                  <Check className="size-3.5 text-accent" />
                </RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

export function Switch({ checked, onCheckedChange, label }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string }) {
  return (
    <RSwitch.Root aria-label={label} checked={checked} onCheckedChange={onCheckedChange} className="relative h-5 w-9 shrink-0 rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-accent">
      <RSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </RSwitch.Root>
  );
}

export function Checkbox({ checked, onCheckedChange, label, className }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <RCheckbox.Root
      aria-label={label}
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v === true)}
      onClick={(e) => e.stopPropagation()}
      className={cn("flex size-4 shrink-0 items-center justify-center rounded border border-line-strong bg-surface-2 transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent", className)}
    >
      <RCheckbox.Indicator>
        <Check className="size-3 text-accent-fg" strokeWidth={3} />
      </RCheckbox.Indicator>
    </RCheckbox.Root>
  );
}

export function Tip({ label, children, side = "bottom" }: { label: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <RTooltip.Root delayDuration={350}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} className="anim-in z-[70] rounded-md border border-line-strong bg-surface-3 px-2 py-1 text-xs shadow-float">
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export const TooltipProvider = RTooltip.Provider;

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div role="tablist" className={cn("inline-flex rounded-lg border border-line bg-surface-2/60 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors max-sm:py-2", value === o.value ? "bg-surface-3 text-ink shadow-sm" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ColorPicker({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={value === c}
          onClick={() => onChange(c)}
          className={cn("size-6 rounded-full transition-transform hover:scale-110", value === c && "ring-2 ring-ink/70 ring-offset-2 ring-offset-surface")}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

export function Stat({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: string }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{label}</span>
        {icon ? <span className="[&_svg]:size-3.5" style={{ color: tone ?? "var(--faint)" }}>{icon}</span> : null}
      </div>
      <p className="tabular mt-1.5 text-2xl font-semibold tracking-tight" style={tone ? { color: tone } : undefined}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 truncate text-xs text-faint">{hint}</p> : null}
    </Card>
  );
}
