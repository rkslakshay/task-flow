import {
  BookOpen, Briefcase, Code2, Dumbbell, Flag, Folder, GraduationCap, Heart, Home, Lightbulb, Music, Palette, PenLine, Plane, Repeat, Rocket, ShoppingCart, Sparkles, Star, Target, Droplet, Bed, Brain, Leaf, Coffee,
  type LucideIcon,
} from "lucide-react";

export const ICONS: Record<string, LucideIcon> = {
  folder: Folder, briefcase: Briefcase, rocket: Rocket, code: Code2, book: BookOpen, graduation: GraduationCap, home: Home, heart: Heart, star: Star, target: Target, flag: Flag, lightbulb: Lightbulb, palette: Palette, music: Music, plane: Plane, cart: ShoppingCart, pen: PenLine, sparkles: Sparkles,
  repeat: Repeat, dumbbell: Dumbbell, droplet: Droplet, bed: Bed, brain: Brain, leaf: Leaf, coffee: Coffee,
};

export const PROJECT_ICONS = ["folder", "briefcase", "rocket", "code", "book", "graduation", "home", "heart", "star", "target", "lightbulb", "palette", "music", "plane", "cart", "pen"];
export const HABIT_ICONS = ["repeat", "dumbbell", "droplet", "bed", "brain", "leaf", "coffee", "book", "pen", "heart", "music", "star"];

export function EntityIcon({ name, className, style }: { name: string; className?: string; style?: React.CSSProperties }) {
  const Icon = ICONS[name] ?? Folder;
  return <Icon className={className} style={style} />;
}

export function IconPicker({ value, onChange, icons }: { value: string; onChange: (v: string) => void; icons: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {icons.map((name) => (
        <button
          key={name}
          type="button"
          aria-label={`Icon ${name}`}
          aria-pressed={value === name}
          onClick={() => onChange(name)}
          className={`flex size-8 items-center justify-center rounded-lg border transition-colors ${value === name ? "border-accent bg-surface-3 text-ink" : "border-line text-muted hover:bg-surface-2"}`}
        >
          <EntityIcon name={name} className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M8 11.5h16M8 16.5h9M8 21.5h5" stroke="var(--accent-fg)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="m18 21 2.4 2.4L25 18.8" fill="none" stroke="var(--accent-fg)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
