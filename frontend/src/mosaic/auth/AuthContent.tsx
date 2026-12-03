import type { ReactNode } from 'react';
import { ArrowLeftRight, CheckCircle2 } from 'lucide-react';
import { getVersion1Url } from '../../config/env';
import { Button, type ButtonProps } from '../ui/Button';
import { cn } from '../utils/cn';

export function AuthDivider({ label = 'Or continue with' }: { label?: string }) {
  return (
    <div className="relative my-6">
      <div className="absolute inset-0 flex items-center">
        <div className="w-full border-t border-line-strong" />
      </div>
      <div className="relative flex justify-center text-sm">
        <span className="bg-surface px-4 text-caption font-semibold uppercase tracking-wider text-fg-subtle">
          {label}
        </span>
      </div>
    </div>
  );
}

export function AuthNotice({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'danger' | 'success';
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border px-4 py-3 text-body leading-relaxed',
        tone === 'neutral' && 'border-line bg-raised text-fg-muted',
        tone === 'danger' && 'border-danger/25 bg-danger/5 text-danger',
        tone === 'success' && 'border-success/25 bg-success-soft text-success',
      )}
    >
      {children}
    </div>
  );
}

export function AuthFooter({
  prompt,
  action,
}: {
  prompt: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mt-6 space-y-3 text-center text-body-xl text-fg-muted">
      <p>{prompt}</p>
      {action}
    </div>
  );
}

export function SwitchToVersion1Button({
  variant = 'ghost',
  size = 'sm',
  className,
  block,
  onClick,
}: {
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  block?: boolean;
  onClick?: () => void;
}) {
  const version1Url = getVersion1Url();
  if (!version1Url) return null;

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      block={block}
      className={cn('h-auto min-h-8 whitespace-normal text-left leading-snug', className)}
      aria-label="Switch to AI initiatives"
      icon={<ArrowLeftRight className="h-4 w-4" />}
      onClick={() => {
        onClick?.();
        window.location.assign(version1Url);
      }}
    >
      Switch to AI initiatives
    </Button>
  );
}

/**
 * Version selector for the top of the sign-in card. This app is the non-AI portal,
 * so that tab is active; the other tab opens the AI initiatives portal.
 * Renders nothing when no Version 1 address is configured.
 */
export function VersionTabs({ className }: { className?: string }) {
  const version1Url = getVersion1Url();
  if (!version1Url) return null;

  const tabs = [
    { id: 'v1', label: 'AI initiatives' },
    { id: 'v2', label: 'Non-AI initiatives' },
  ];

  return (
    <div
      role="tablist"
      aria-label="Choose AI or non-AI initiatives"
      className={cn('mb-6 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-raised p-1', className)}
    >
      {tabs.map((tab) => {
        const active = tab.id === 'v2';
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-current={active ? 'page' : undefined}
            onClick={active ? undefined : () => window.location.assign(version1Url)}
            className={cn(
              'rounded-xl px-2.5 py-2 text-center text-[12.5px] font-semibold leading-snug transition-colors duration-150 ease-premium',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
              active
                ? 'cursor-default bg-surface text-brand-ink shadow-e1 ring-1 ring-brand/25'
                : 'text-fg-muted hover:bg-surface/70 hover:text-fg',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function AuthChecklist({ items }: { items: string[] }) {
  return (
    <div className="grid gap-2">
      {items.map((item) => (
        <div key={item} className="flex items-start gap-3 rounded-2xl border border-line bg-raised/80 px-4 py-3">
          <div className="mt-0.5 rounded-full bg-brand-soft p-1 text-brand-ink">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.25} />
          </div>
          <p className="text-body leading-relaxed text-fg-muted">{item}</p>
        </div>
      ))}
    </div>
  );
}
