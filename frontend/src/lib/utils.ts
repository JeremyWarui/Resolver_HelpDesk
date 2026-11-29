import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The type sizes `index.css` adds, so `text-ui` and a text colour are not taken for each other. */
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["micro", "ui", "detail", "title", "stat", "tag", "lead", "phone-title", "brand", "hero", "score"] } },
});

/** Merge Tailwind class names, last conflicting utility winning.
 *
 *  Lives here because `@/lib/utils` is the path shadcn components import,
 *  and every caller in this app followed them. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
