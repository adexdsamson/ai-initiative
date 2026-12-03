/**
 * Mosaic Design System — Tailwind theme.
 *
 * Every value here resolves to a CSS custom property declared in
 * src/design-system/tokens.css, so the token file stays the single source of
 * truth and theming happens at runtime rather than build time.
 *
 * Tailwind's own scales are extended, never replaced: `text-sm`, `rounded-xl`,
 * `duration-150` and friends keep their stock values so component code written
 * against the reference design system renders with identical geometry.
 */

/** @type {import('tailwindcss').Config} */
export default {
  // Both selectors are honoured: `.dark` matches the reference design system's
  // markup, `[data-theme='dark']` matches the ThemeProvider already shipping in
  // this app.
  darkMode: [
    'variant',
    [
      '&:where(.dark, .dark *)',
      '&:where([data-theme="dark"], [data-theme="dark"] *)',
    ],
  ],
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: 'var(--font-sans)',
        mono: 'var(--font-mono)',
      },

      colors: {
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        sunken: 'rgb(var(--sunken) / <alpha-value>)',

        line: 'rgb(var(--line) / <alpha-value>)',
        'line-strong': 'rgb(var(--line-strong) / <alpha-value>)',

        fg: 'rgb(var(--fg) / <alpha-value>)',
        'fg-muted': 'rgb(var(--fg-muted) / <alpha-value>)',
        'fg-subtle': 'rgb(var(--fg-subtle) / <alpha-value>)',

        brand: 'rgb(var(--brand) / <alpha-value>)',
        'brand-hover': 'rgb(var(--brand-hover) / <alpha-value>)',
        'brand-active': 'rgb(var(--brand-active) / <alpha-value>)',
        'brand-ink': 'rgb(var(--brand-ink) / <alpha-value>)',
        'brand-fg': 'rgb(var(--brand-fg) / <alpha-value>)',
        'brand-soft': 'rgb(var(--brand-soft) / <alpha-value>)',
        'brand-muted': 'rgb(var(--brand-muted) / <alpha-value>)',
        auth: 'rgb(var(--auth) / <alpha-value>)',
        'auth-hover': 'rgb(var(--auth-hover) / <alpha-value>)',
        'auth-active': 'rgb(var(--auth-active) / <alpha-value>)',
        'auth-ink': 'rgb(var(--auth-ink) / <alpha-value>)',
        'auth-fg': 'rgb(var(--auth-fg) / <alpha-value>)',
        'auth-soft': 'rgb(var(--auth-soft) / <alpha-value>)',
        'brand-accent': 'rgb(var(--brand-accent) / <alpha-value>)',
        'brand-accent-soft': 'rgb(var(--brand-accent-soft) / <alpha-value>)',

        success: 'rgb(var(--success) / <alpha-value>)',
        'success-soft': 'rgb(var(--success-soft) / <alpha-value>)',
        warn: 'rgb(var(--warn) / <alpha-value>)',
        'warn-soft': 'rgb(var(--warn-soft) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
        'danger-soft': 'rgb(var(--danger-soft) / <alpha-value>)',
        info: 'rgb(var(--info) / <alpha-value>)',
        'info-soft': 'rgb(var(--info-soft) / <alpha-value>)',

        glass: 'rgb(var(--glass) / <alpha-value>)',

        band: {
          r1: 'rgb(var(--band-r1) / <alpha-value>)',
          'r1-soft': 'rgb(var(--band-r1-soft) / <alpha-value>)',
          r2: 'rgb(var(--band-r2) / <alpha-value>)',
          'r2-soft': 'rgb(var(--band-r2-soft) / <alpha-value>)',
          p1: 'rgb(var(--band-p1) / <alpha-value>)',
          'p1-soft': 'rgb(var(--band-p1-soft) / <alpha-value>)',
          p2: 'rgb(var(--band-p2) / <alpha-value>)',
          'p2-soft': 'rgb(var(--band-p2-soft) / <alpha-value>)',
          p3: 'rgb(var(--band-p3) / <alpha-value>)',
          'p3-soft': 'rgb(var(--band-p3-soft) / <alpha-value>)',
          p4: 'rgb(var(--band-p4) / <alpha-value>)',
          'p4-soft': 'rgb(var(--band-p4-soft) / <alpha-value>)',
        },

        chart: {
          1: 'rgb(var(--chart-1) / <alpha-value>)',
          2: 'rgb(var(--chart-2) / <alpha-value>)',
          3: 'rgb(var(--chart-3) / <alpha-value>)',
          4: 'rgb(var(--chart-4) / <alpha-value>)',
          5: 'rgb(var(--chart-5) / <alpha-value>)',
          6: 'rgb(var(--chart-6) / <alpha-value>)',
          7: 'rgb(var(--chart-7) / <alpha-value>)',
          8: 'rgb(var(--chart-8) / <alpha-value>)',
          grid: 'rgb(var(--chart-grid) / <alpha-value>)',
          crosshair: 'rgb(var(--chart-crosshair) / <alpha-value>)',
        },
      },

      // Role-named ladder for the data-dense UI. Line-height and tracking are
      // baked in so a single class carries the whole type decision.
      fontSize: {
        badge: ['var(--font-size-badge)', { lineHeight: '1.4', letterSpacing: 'var(--tracking-wide)' }],
        micro: ['var(--font-size-micro)', { lineHeight: 'var(--leading-data)' }],
        eyebrow: ['var(--font-size-eyebrow)', { lineHeight: 'var(--leading-data)', letterSpacing: 'var(--tracking-wide)' }],
        caption: ['var(--font-size-caption)', { lineHeight: '1.45' }],
        meta: ['var(--font-size-meta)', { lineHeight: 'var(--leading-data)' }],
        data: ['var(--font-size-data)', { lineHeight: 'var(--leading-data)' }],
        'data-lg': ['var(--font-size-data-lg)', { lineHeight: 'var(--leading-data)' }],
        body: ['var(--font-size-body)', { lineHeight: 'var(--leading-data)' }],
        'body-lg': ['var(--font-size-body-lg)', { lineHeight: 'var(--leading-data)' }],
        'body-xl': ['var(--font-size-body-xl)', { lineHeight: 'var(--leading-relaxed)' }],
        'title-sm': ['var(--font-size-title-sm)', { lineHeight: 'var(--leading-snug)', letterSpacing: 'var(--tracking-header)' }],
        title: ['var(--font-size-title)', { lineHeight: 'var(--leading-title)', letterSpacing: 'var(--tracking-header)' }],
        'metric-sm': ['var(--font-size-metric-sm)', { lineHeight: 'var(--leading-metric)', letterSpacing: 'var(--tracking-header)' }],
        'display-sm': ['var(--font-size-display-sm)', { lineHeight: 'var(--leading-metric)', letterSpacing: 'var(--tracking-header)' }],
        display: ['var(--font-size-display)', { lineHeight: 'var(--leading-metric)', letterSpacing: 'var(--tracking-header)' }],
        metric: ['var(--font-size-metric)', { lineHeight: 'var(--leading-none)', letterSpacing: 'var(--tracking-header)' }],
        'control-sm': ['var(--font-size-control-sm)', { lineHeight: '1.25rem' }],
        'control-lg': ['var(--font-size-control-lg)', { lineHeight: '1.35rem' }],
      },

      letterSpacing: {
        header: 'var(--tracking-header)',
        caps: 'var(--tracking-caps)',
      },

      lineHeight: {
        data: 'var(--leading-data)',
        metric: 'var(--leading-metric)',
        title: 'var(--leading-title)',
      },

      borderRadius: {
        control: 'var(--radius-control)',
      },

      spacing: {
        control: 'var(--layout-control)',
        meter: 'var(--layout-meter)',
        sidebar: 'var(--layout-sidebar)',
        'sidebar-collapsed': 'var(--layout-sidebar-collapsed)',
        topbar: 'var(--layout-topbar)',
        search: 'var(--layout-search)',
        dropdown: 'var(--layout-dropdown)',
      },

      maxWidth: {
        page: 'var(--layout-page)',
        'page-narrow': 'var(--layout-page-narrow)',
        island: 'var(--layout-island)',
        'island-sm': 'var(--layout-island-sm)',
      },

      minWidth: {
        table: 'var(--layout-table-min)',
      },

      maxHeight: {
        'table-scroll': 'var(--layout-table-scroll)',
        'audit-scroll': 'var(--layout-audit-scroll)',
      },

      width: {
        'table-sticky-col': 'var(--layout-table-sticky-col)',
      },

      zIndex: {
        base: 'var(--z-base)',
        raised: 'var(--z-raised)',
        sticky: 'var(--z-sticky)',
        header: 'var(--z-header)',
        overlay: 'var(--z-overlay)',
        dropdown: 'var(--z-dropdown)',
        modal: 'var(--z-modal)',
        popover: 'var(--z-popover)',
        toast: 'var(--z-toast)',
        tooltip: 'var(--z-tooltip)',
      },

      boxShadow: {
        e1: 'var(--shadow-e1)',
        e2: 'var(--shadow-e2)',
        e3: 'var(--shadow-e3)',
        e4: 'var(--shadow-e4)',
        glow: 'var(--shadow-glow)',
        'inner-error':
          'inset 0 0 0 1px rgb(var(--danger) / 0.5), inset 0 1px 10px rgb(var(--danger) / 0.14)',
        'inner-focus': 'inset 0 0 0 1px rgb(var(--brand) / 0.6)',
      },

      // Opacity modifiers observed across the reference system. Extending the
      // scale is what makes `bg-brand/15` and `border-line/55` legal.
      opacity: {
        2: '0.02',
        4: '0.04',
        6: '0.06',
        8: '0.08',
        15: '0.15',
        35: '0.35',
        45: '0.45',
        55: '0.55',
        65: '0.65',
        85: '0.85',
      },

      transitionTimingFunction: {
        premium: 'var(--ease-premium)',
        smooth: 'var(--ease-out)',
        'in-out': 'var(--ease-in-out)',
      },

      transitionDuration: {
        micro: 'var(--duration-micro)',
        fast: 'var(--duration-fast)',
        base: 'var(--duration-base)',
        slow: 'var(--duration-slow)',
        slower: 'var(--duration-slower)',
        panel: 'var(--duration-panel)',
        chart: 'var(--duration-chart)',
        count: 'var(--duration-count)',
        arc: 'var(--duration-arc)',
        trend: 'var(--duration-trend)',
      },

      backdropBlur: {
        glass: 'var(--glass-blur)',
      },

      // Keys must not reuse a colour token name — `stroke-*` serves both stroke
      // colour and stroke width, so `stroke-line` would be ambiguous.
      strokeWidth: {
        grid: 'var(--chart-grid-width)',
        series: 'var(--chart-line-width)',
        gauge: 'var(--chart-gauge-width)',
        arc: 'var(--chart-arc-width)',
      },

      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'pulse-ring': {
          '0%': { boxShadow: '0 0 0 0 rgb(var(--brand) / 0.45)' },
          '70%': { boxShadow: '0 0 0 8px rgb(var(--brand) / 0)' },
          '100%': { boxShadow: '0 0 0 0 rgb(var(--brand) / 0)' },
        },
        /* Contained urgency pulse — opacity only (no scale / layout shift). */
        'sla-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.72' },
        },
      },

      animation: {
        shimmer: 'shimmer 1.4s var(--ease-premium) infinite',
        'pulse-ring': 'pulse-ring 2s var(--ease-premium) infinite',
        'sla-pulse': 'sla-pulse 1.6s var(--ease-in-out) infinite',
      },
    },
  },
  plugins: [],
}
