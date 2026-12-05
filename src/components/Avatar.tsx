import { cx, memberColor } from "@/lib/ui";

type Props = { name: string; members: string[]; size?: "sm" | "md" | "lg" | "xl"; ring?: boolean; className?: string };

const SIZES = {
  sm: "h-7 w-7 text-xs",
  md: "h-10 w-10 text-base",
  lg: "h-16 w-16 text-2xl",
  xl: "h-[9vw] w-[9vw] text-[4vw]",
};

export function Avatar({ name, members, size = "md", ring, className }: Props) {
  return (
    <span
      title={name}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold text-white",
        SIZES[size],
        ring && "ring-2 ring-bg",
        className,
      )}
      style={{ background: memberColor(name, members) }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function AvatarStack({ names, members, size = "sm" }: { names: string[]; members: string[]; size?: Props["size"] }) {
  return (
    <span className="inline-flex -space-x-2">
      {names.map((n) => (
        <Avatar key={n} name={n} members={members} size={size} ring />
      ))}
    </span>
  );
}
