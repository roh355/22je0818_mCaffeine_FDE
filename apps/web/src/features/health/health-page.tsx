import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ReceiptText } from 'lucide-react';
import { getHealth } from '../../lib/api.js';
import { HealthReport } from './health-report.js';

export function HealthPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    refetchInterval: 10_000,
    retry: false,
  });
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-icon">
            <ReceiptText size={18} strokeWidth={1.5} />
          </span>
          <span>PO WORKSPACE</span>
        </a>
        <span className="topbar-label">INTERNAL OPERATIONS</span>
      </header>
      <main>
        <div className="page-kicker">
          <span className="tiny-square" /> WORKSPACE / SYSTEM HEALTH
        </div>
        <div className="page-heading">
          <div>
            <h1>A clear view of your systems.</h1>
            <p>Live availability of the services behind purchase order approvals.</p>
          </div>
          <a className="endpoint-link" href="/health" target="_blank" rel="noreferrer">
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
          Purchase order uploads and approval workflows are being built next.
        </p>
      </main>
      <footer className="site-footer">
        <span>PO WORKSPACE</span>
        <span>Rohan Sony / 22je0818</span>
      </footer>
    </>
  );
}
