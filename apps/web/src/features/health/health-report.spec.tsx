import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HealthResponse } from '@po/contracts';
import { HealthReport } from './health-report.js';

afterEach(cleanup);
const report: HealthResponse = {
  status: 'ok',
  checkedAt: '2026-11-28T12:00:00.000Z',
  checks: {
    database: { status: 'up', latencyMs: 1 },
    objectStorage: { status: 'up', latencyMs: 2 },
  },
};

describe('health display', () => {
  it('shows all services as operational', () => {
    render(<HealthReport report={report} failed={false} refreshing={false} onRefresh={vi.fn()} />);
    expect(screen.getByText('All systems operational')).toBeDefined();
    expect(screen.getAllByText('Operational')).toHaveLength(3);
  });
  it('distinguishes a database failure from an API outage', () => {
    render(
      <HealthReport
        report={{
          ...report,
          status: 'error',
          checks: { ...report.checks, database: { status: 'down', latencyMs: 2 } },
        }}
        failed={false}
        refreshing={false}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText('A service needs attention')).toBeDefined();
    expect(screen.getAllByText('Operational')).toHaveLength(2);
    expect(screen.getByText('Unavailable')).toBeDefined();
  });
  it('does not show stale dependencies as healthy when the API is unreachable', () => {
    render(<HealthReport report={report} failed={true} refreshing={false} onRefresh={vi.fn()} />);
    expect(screen.getByText('Unable to reach the API')).toBeDefined();
    expect(screen.queryAllByText('Operational')).toHaveLength(0);
    expect(screen.getAllByText('Not verified')).toHaveLength(2);
  });
});
