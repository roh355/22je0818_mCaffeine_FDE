import { PO_TABS, poTabSchema, type PoTab, type Role } from '@po/contracts';
import { ClipboardCheck, Files, Inbox, UserRound } from 'lucide-react';
import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/auth-context.js';

const tabIcons = { ALL: Files, MINE: UserRound, PENDING_REVIEW: Inbox, REVIEWED: ClipboardCheck };

export function resolvePoTab(roles: readonly Role[], value: string | null): PoTab | null {
  if (value === null) return PO_TABS.find((tab) => roles.includes(tab.role))?.key ?? null;
  const parsed = poTabSchema.safeParse(value);
  return parsed.success &&
    PO_TABS.some((tab) => tab.key === parsed.data && roles.includes(tab.role))
    ? parsed.data
    : null;
}

export function WorkspaceTabs({
  selected,
  search,
}: {
  selected: PoTab | null;
  search?: ReactNode;
}) {
  const { session } = useAuth();
  const roles = session?.user.roles ?? [];
  const visibleTabs = PO_TABS.filter((tab) => roles.includes(tab.role));
  const tabs = visibleTabs.length ? (
    <nav className="workspace-tabs" aria-label="Workspace views">
      {visibleTabs.map((tab) => {
        const Icon = tabIcons[tab.key];
        return (
          <Link
            key={tab.key}
            to={`/?tab=${tab.key}`}
            aria-current={selected === tab.key ? 'page' : undefined}
          >
            <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  ) : null;
  if (!visibleTabs.length && !search) return null;
  return search ? (
    <div className="workspace-tabs-row">
      {tabs}
      {search}
    </div>
  ) : (
    tabs
  );
}
