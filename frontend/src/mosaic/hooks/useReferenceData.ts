import { useEffect, useState } from 'react';
import { getReferenceData } from '../../api/mosaic';
import type { ReferenceData } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';

/**
 * The organisation's reference lists (Group/Division, platform, project type, ...), for filter
 * options. Quietly returns null until loaded or if it cannot be read; callers fall back to the
 * values found in their own data, so a filter is never blocked on this.
 */
export function useReferenceData(): ReferenceData | null {
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization?._id;
  const [loaded, setLoaded] = useState<{ organizationId: string; data: ReferenceData } | null>(null);

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    getReferenceData()
      .then((data) => {
        if (!cancelled) setLoaded({ organizationId, data });
      })
      .catch(() => {
        /* options fall back to what the data contains */
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  // A list loaded for another organisation must never leak into this one's filters.
  return loaded && loaded.organizationId === organizationId ? loaded.data : null;
}
