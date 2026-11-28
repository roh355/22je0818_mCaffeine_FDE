import type { HealthResponse } from '@po/contracts';
import { Check, Database, FileBox, LoaderCircle, RefreshCw, Server, X } from 'lucide-react';

interface Props {
  report?: HealthResponse;
  failed: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

export function HealthReport({ report, failed, refreshing, onRefresh }: Props) {
  const rows = [
    {
      label: 'API',
      detail: 'Application service',
      icon: Server,
      state: failed ? 'down' : report ? 'up' : undefined,
    },
    {
      label: 'Database',
      detail: 'Purchase order records',
      icon: Database,
      state: failed ? undefined : report?.checks.database.status,
    },
    {
      label: 'Object storage',
      detail: 'Original purchase order files',
      icon: FileBox,
      state: failed ? undefined : report?.checks.objectStorage.status,
    },
  ];
  const message = failed
    ? 'Unable to reach the API'
    : report?.status === 'ok'
      ? 'All systems operational'
      : report
        ? 'A service needs attention'
        : 'Checking services';
  return (
    <section className="health-panel" aria-labelledby="health-title">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">SERVICE STATUS</span>
          <h2 id="health-title" aria-live="polite">
            {message}
          </h2>
        </div>
        <button type="button" className="button" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={14} className={refreshing ? 'spinning' : ''} aria-hidden="true" />
          {refreshing ? 'Checking' : 'Check now'}
        </button>
      </div>
      <div className="service-list">
        {rows.map(({ label, detail, icon: Icon, state }) => (
          <div className="service-row" key={label}>
            <div className="service-name">
              <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
              <div>
                <h3>{label}</h3>
                <p>{detail}</p>
              </div>
            </div>
            <span className={`status ${state ?? 'unknown'}`}>
              {state === 'up' ? (
                <Check size={13} aria-hidden="true" />
              ) : state === 'down' ? (
                <X size={13} aria-hidden="true" />
              ) : (
                <LoaderCircle size={13} aria-hidden="true" />
              )}
              {state === 'up' ? 'Operational' : state === 'down' ? 'Unavailable' : 'Not verified'}
            </span>
          </div>
        ))}
      </div>
      <div className="panel-footer">
        <span>Checks run every 10 seconds</span>
        <span>
          {report && !failed
            ? `Checked ${new Date(report.checkedAt).toLocaleTimeString('en-IN')}`
            : 'Waiting for a response'}
        </span>
      </div>
    </section>
  );
}
