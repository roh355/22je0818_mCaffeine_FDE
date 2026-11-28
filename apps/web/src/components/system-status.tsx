import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getHealth } from '../lib/api.js';

export function SystemStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    refetchInterval: 30_000,
    retry: false,
  });
  const state = health.isError
    ? 'unknown'
    : health.data?.status === 'ok'
      ? 'up'
      : health.data
        ? 'down'
        : 'unknown';
  const label = health.isError
    ? 'Status unavailable'
    : health.isPending
      ? 'Checking status'
      : health.data?.status === 'ok'
        ? 'Systems operational'
        : 'Service disruption';
  return (
    <Link
      className={`header-status ${state}`}
      to="/system-health"
      aria-label={`${label}. View system health.`}
    >
      <span aria-hidden="true" />
      {label}
    </Link>
  );
}
