import type { ReactNode } from 'react';
import { Activity, Building2, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { cn } from '../utils/cn';
import { VersionTabs } from '../auth/AuthContent';

const defaultHighlights = [
  {
    icon: Activity,
    label: 'Operational clarity',
    description: 'Track intake, reviews, and approvals in one decision workspace.',
  },
  {
    icon: ShieldCheck,
    label: 'Governed workflow',
    description: 'Keep reviews aligned with role-based controls and auditable steps.',
  },
  {
    icon: Building2,
    label: 'Enterprise context',
    description: 'Work across organizations, departments, and portfolio priorities.',
  },
];

export function AuthShell({
  title,
  subtitle,
  children,
  className,
  islandClassName,
  leftTitle = 'Submit, review, and track initiatives in one place.',
  leftSubtitle = 'Mosaic brings intake, review, and portfolio visibility into one workspace.',
  eyebrow = 'Mosaic workspace',
  showVersionTabs = false,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
  islandClassName?: string;
  leftTitle?: string;
  leftSubtitle?: string;
  eyebrow?: string;
  /** Sign-in pages only: tabs to switch between Version 1 and Version 2. */
  showVersionTabs?: boolean;
}) {
  return (
    <div className={cn('min-h-screen bg-canvas text-fg', className)}>
      <div className="grid min-h-screen lg:grid-cols-[minmax(360px,1.05fr)_minmax(420px,0.95fr)]">
        <aside className="relative hidden overflow-hidden border-r border-line bg-[radial-gradient(circle_at_top_left,rgb(var(--brand)/0.16),transparent_42%),linear-gradient(180deg,rgb(var(--surface)),rgb(var(--raised)))] lg:flex">
          <div className="absolute inset-0 bg-[linear-gradient(135deg,transparent_0%,rgb(var(--brand)/0.04)_100%)]" />
          <div className="relative flex w-full flex-col justify-between px-12 py-12 xl:px-16 xl:py-14">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand text-brand-fg shadow-e2">
                <LayoutDashboard className="h-5 w-5" strokeWidth={2.4} />
              </div>
              <div>
                <div className="text-caption font-semibold uppercase tracking-[0.18em] text-fg-subtle">
                  {eyebrow}
                </div>
                <div className="mt-1 text-lg font-semibold tracking-header text-fg">Mosaic</div>
                <div className="font-mono text-meta font-semibold leading-snug text-brand-ink">Non-AI initiatives (version 2)</div>
              </div>
            </div>

            <div className="max-w-xl">
              <div className="mb-5 inline-flex items-center rounded-full border border-brand/20 bg-brand-soft px-3 py-1 font-mono text-caption text-brand-ink">
                Portfolio intelligence platform
              </div>
              <h2 className="max-w-lg text-[2.6rem] font-semibold leading-[1.05] tracking-tight text-fg">
                {leftTitle}
              </h2>
              <p className="mt-5 max-w-xl text-body-xl leading-7 text-fg-muted">{leftSubtitle}</p>
            </div>

            <div className="space-y-3">
              {defaultHighlights.map((item) => (
                <div
                  key={item.label}
                  className="flex items-start gap-4 rounded-3xl border border-line bg-surface/80 px-5 py-4 shadow-e1 backdrop-blur-sm"
                >
                  <div className="mt-0.5 rounded-2xl bg-brand-soft p-2 text-brand-ink">
                    <item.icon className="h-4 w-4" strokeWidth={2.2} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold tracking-header text-fg">{item.label}</div>
                    <p className="mt-1 text-body leading-6 text-fg-muted">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:px-6 lg:px-10">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgb(var(--brand)/0.08),transparent_32%),linear-gradient(180deg,rgb(var(--canvas)),rgb(var(--surface)))]"
          />

          <div className="relative z-10 w-full max-w-[480px]">
            <div className="mb-6 flex items-center gap-3 lg:hidden">
              <div className="grid h-10 w-10 place-items-center rounded-2xl bg-brand text-brand-fg shadow-e2">
                <LayoutDashboard className="h-4.5 w-4.5" strokeWidth={2.4} />
              </div>
              <div>
                <div className="font-mono text-micro uppercase tracking-[0.16em] text-fg-subtle">{eyebrow}</div>
                <div className="text-base font-semibold tracking-header text-fg">Mosaic</div>
                <div className="font-mono text-meta font-semibold leading-snug text-brand-ink">Non-AI initiatives (version 2)</div>
              </div>
            </div>

            <section
              className={cn(
                'rounded-[28px] border border-line bg-surface px-6 py-7 shadow-[0_20px_55px_rgba(15,23,42,0.08)] sm:px-8 sm:py-8',
                islandClassName,
              )}
            >
              {showVersionTabs && <VersionTabs />}
              <div className="mb-8">
                <div className="inline-flex items-center rounded-full border border-line bg-raised px-3 py-1 font-mono text-micro uppercase tracking-[0.16em] text-fg-subtle">
                  Secure access
                </div>
                <h1 className="mt-4 font-sans text-[2rem] font-semibold tracking-tight text-fg sm:text-[2.15rem]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-3 max-w-md text-body-xl leading-6 text-fg-muted">{subtitle}</p>
                )}
              </div>
              {children}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
