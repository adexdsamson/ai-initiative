import { useEffect, useState } from 'react';
import { apiErrorMessage, getCaseAnalytics } from '../../api/mosaic';
import type { AnalyticsFilters, CaseAnalyticsPayload } from '../../api/mosaicTypes';

export function useCaseAnalytics(
  filters: AnalyticsFilters,
  mode: 'requests' | 'queue' | 'portfolio',
  enabled = true
) {
  const [data, setData] = useState<CaseAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      const payload = await getCaseAnalytics(filters, mode);
      setData(payload);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load analytics'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [enabled, mode, JSON.stringify(filters)]);

  return { data, loading, error, reload: load };
}