import { Briefcase } from 'lucide-react';
import WorkQueuePage from './WorkQueuePage';

export default function CioDeskPage() {
  return (
    <WorkQueuePage
      fixedType="CIO_DECISION"
      eyebrow="Decisions"
      title="CIO desk"
      subtitle="Cases that have cleared every gate and are waiting on an executive decision, ranked by priority score. Open a row to approve, reject, or send it back for scored rework."
      icon={<Briefcase className="h-4 w-4" strokeWidth={2} />}
      art="decisions"
    />
  );
}
