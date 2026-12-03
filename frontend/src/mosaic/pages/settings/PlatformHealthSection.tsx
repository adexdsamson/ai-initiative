import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  apiErrorMessage,
  getToolsHealth,
  type ToolHealth,
  type ToolHealthStatus,
  type ToolsHealthResponse,
} from '../../../api/mosaic';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import type { Tone } from '../../../design-system/tokens';
import { Panel } from '../../ui/Panel';
import { SettingsFlash } from './SettingsLayout';
import { SettingsIntro } from './components/SettingsList';

const STATUS_CHIP: Record<ToolHealthStatus, { label: string; tone: Tone }> = {
  ok: { label: 'Live', tone: 'success' },
  degraded: { label: 'Degraded', tone: 'warn' },
  down: { label: 'Down', tone: 'danger' },
  skipped: { label: 'Off', tone: 'neutral' },
};

const PLACEHOLDER_KEYS = ['mongodb', 'sterling_email'] as const;

function placeholders(loading: boolean): ToolHealth[] {
  return PLACEHOLDER_KEYS.map((key) => ({
    key,
    label: key === 'sterling_email' ? 'Sterling email' : key,
    live: false,
    status: 'down',
    reason: loading ? 'Checking…' : 'No status yet.',
  }));
}

export default function PlatformHealthSection() {
  const [data, setData] = useState<ToolsHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getToolsHealth());
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load platform health.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tools = (data?.tools?.length ? data.tools : placeholders(loading)).filter(
    (tool) => tool.key !== 'weaviate',
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SettingsIntro>
          Live checks for MongoDB and Sterling email. Failures show a short
          summary under the tool; full details are in the server logs.
        </SettingsIntro>
        <Button type="button" variant="secondary" size="sm" onClick={load} disabled={loading} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          {loading ? 'Checking…' : 'Refresh'}
        </Button>
      </div>

      <SettingsFlash error={error} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {tools.map((tool) => {
          const chip = STATUS_CHIP[tool.status] || STATUS_CHIP.down;
          const showReason = Boolean(tool.reason) && (tool.status !== 'ok' || !tool.live);
          return (
            <Panel key={tool.key} texture={false} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-fg">{tool.label}</div>
                  {typeof tool.durationMs === 'number' && tool.durationMs >= 0 && !loading && (
                    <div className="mt-0.5 font-mono text-[11px] text-fg-subtle">{tool.durationMs}ms</div>
                  )}
                </div>
                <Chip tone={chip.tone}>{chip.label}</Chip>
              </div>
              {showReason && (
                <p className="mt-3 text-[12.5px] leading-relaxed text-fg-muted">{tool.reason}</p>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
