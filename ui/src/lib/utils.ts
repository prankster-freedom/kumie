import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** クラス名を結合し、Tailwind の競合する指定は後勝ちにする（shadcn/ui の慣例） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
