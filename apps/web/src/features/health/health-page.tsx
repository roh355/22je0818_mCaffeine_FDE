import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { getHealth } from '../../lib/api.js';
import { API_BASE_URL } from '../../lib/http.js';
import { HealthReport } from './health-report.js';

export function HealthPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    refetchInterval: 10_000,
    retry: false,
  });
  return (
    <main>
      <div className="page-kicker">
        <span className="tiny-square" /> WORKSPACE / SYSTEM HEALTH
      </div>
      <div className="page-heading">
        <div>
          <h1>A clear view of your systems.</h1>
          <p>Live availability of the services behind purchase order approvals.</p>
        </div>
        <a
          className="endpoint-link"
          href={`${API_BASE_URL}/health`}
          target="_blank"
          rel="noreferrer"
        >
          Public health endpoint <ArrowUpRight size={14} />
        </a>
      </div>
      <HealthReport
        report={health.data}
        failed={health.isError}
        refreshing={health.isFetching}
        onRefresh={() => void health.refetch()}
      />
      <p className="workspace-note">
        Purchase order entry, PDF text extraction, and approvals are available in the workspace.
      </p>
    </main>
  );
}
