import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The type sizes `index.css` adds, so `text-ui` and a text colour are not taken for each other. */
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["micro", "ui", "cell", "row", "detail", "title", "stat", "tag", "lead", "value", "phone-title", "brand", "hero", "score"] } },
});

/** Merge Tailwind class names, last conflicting utility winning. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
