import { LayoutDashboard } from 'lucide-react';

const AppLoader: React.FC = () => (
  <div
    className="fixed inset-0 z-overlay grid place-items-center bg-canvas"
    role="status"
    aria-live="polite"
    aria-label="Loading application"
  >
    <div className="flex flex-col items-center gap-3">
      <div className="app-loader-mark grid h-14 w-14 place-items-center rounded-2xl bg-brand text-brand-fg shadow-e2">
        <LayoutDashboard className="h-6 w-6" strokeWidth={2.4} />
      </div>
      <div className="text-center">
        <div className="text-sm font-semibold tracking-header text-fg">Mosaic</div>
        <div className="font-mono text-[10px] uppercase leading-data tracking-caps text-fg-subtle">
          Prioritization
        </div>
      </div>
    </div>
  </div>
);

export default AppLoader;
