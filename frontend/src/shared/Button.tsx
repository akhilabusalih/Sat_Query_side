import { cva } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { ComponentProps } from 'react'

const styles = cva('inline-flex items-center justify-center gap-2 rounded-xl transition-colors disabled:opacity-40', {
  variants: { variant: {
    icon: 'size-10 hover:bg-[var(--hover)]',
    action: 'size-10 rounded-full bg-[var(--accent)] text-[var(--bg)]',
    chip: 'rounded-full border border-[var(--line)] px-4 py-2 text-sm hover:bg-[var(--hover)]',
  }},
  defaultVariants: {variant: 'icon'}
})

export function Button({variant, className, ...props}: ComponentProps<'button'> & {variant?: 'icon'|'action'|'chip'}) {
  return <button type="button" className={twMerge(styles({variant}), className)} {...props}/>
}
