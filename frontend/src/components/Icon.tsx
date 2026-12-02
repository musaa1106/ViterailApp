import type { CSSProperties } from "react";
import layout from "../assets/icons/layout.json";

// Every icon is the exact SVG exported from the Figma icon set (Components page), positioned in its
// 24 px box with the same insets as the design. It's drawn as a CSS mask so it inherits `color`.
const files = import.meta.glob("../assets/icons/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const urlFor = (name: string) => files[`../assets/icons/${name.toLowerCase()}.svg`];

export type IconName = keyof typeof layout | "Menu";

export function Icon({ name, size = 24, color, className, style }: { name: IconName; size?: number; color?: string; className?: string; style?: CSSProperties }) {
  const box = (layout as Record<string, { outer: string; inner: string | null }>)[name] ?? { outer: "0", inner: null };
  const src = urlFor(name);
  return (
    <span className={`icon ${className ?? ""}`} style={{ width: size, height: size, color, ...style }} aria-hidden="true">
      <span style={{ inset: box.outer }}>
        <span style={{ inset: box.inner ?? "0", ["--src" as string]: `url("${src}")` }} />
      </span>
    </span>
  );
}
