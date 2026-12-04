import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('rounded-lg border bg-card text-card-foreground shadow-sm', className)} {...props} />;
}

/** 警告・エラーなどの囲み（shadcn/ui の Alert 相当） */
export function Alert({ className, variant = 'warning', ...props }: ComponentProps<'div'> & { variant?: 'warning' | 'error' }) {
  const tone = variant === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900';
  return <div role="alert" className={cn('rounded-md border p-3 text-xs', tone, className)} {...props} />;
}
