import { cva } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Class helpers with no client code, so server components (the landing page) can use them too. */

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
