import { useState } from 'react';
import { Activity, Check, Copy, Server, Terminal } from 'lucide-react';
import { getProxyBaseUrl } from '../lib/format';

export type NavTab = 'overview' | 'providers' | 'logs';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  providerCount: number;
  activeFailoverCount: number;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  providerCount,
  activeFailoverCount,
}: SidebarProps) {
  const [copied, setCopied] = useState(false);
  const autoUrl = getProxyBaseUrl('auto');

  const handleCopyAuto = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(autoUrl).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Activity; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'providers', label: 'Providers', icon: Server, count: providerCount },
    { id: 'logs', label: 'Logs', icon: Terminal },
  ];

  return (
    <>
      {/* Desktop Fixed Left Sidebar (220px) */}
      <aside className="hidden lg:flex lg:w-[220px] lg:shrink-0 lg:flex-col lg:justify-between lg:sticky lg:top-0 lg:h-screen bg-surface-card border-r border-border p-4">
        <div className="flex flex-col gap-5">
          {/* Brand Header */}
          <div className="flex items-center gap-2.5 px-1 pt-1">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
              <rect
                x="2"
                y="2"
                width="20"
                height="20"
                rx="5"
                className="stroke-border-strong fill-surface-elevated"
                strokeWidth="1.5"
              />
              <path
                d="M7.5 12H16.5M12 7.5V16.5"
                className="stroke-on-surface-muted"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="2.5" className="fill-emerald" />
            </svg>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-on-surface leading-tight whitespace-nowrap">
                AI Quota Hub
              </span>
              <span className="font-mono text-[11px] text-on-surface-muted tabular-nums whitespace-nowrap">
                Local Proxy
              </span>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Primary Navigation" className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative flex items-center justify-between w-full px-3 py-2 rounded-sm text-left transition-colors duration-100 whitespace-nowrap ${
                    isActive
                      ? 'bg-surface-elevated text-on-surface border border-border'
                      : 'text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated/60 border border-transparent'
                  }`}
                >
                  {isActive && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-emerald"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-2">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-surface-card border border-border text-[11px] font-mono text-on-surface-muted tabular-nums">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Pinned Auto-Failover Utility Box */}
        <div className="bg-surface-elevated border border-border rounded-md p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                  activeFailoverCount > 0 ? 'bg-emerald' : 'bg-on-surface-muted'
                }`}
                aria-hidden="true"
              />
              <span className="text-[11px] font-semibold text-on-surface-muted whitespace-nowrap">
                Auto-Failover
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyAuto}
              aria-label="Copy auto-failover endpoint URL"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-surface-card border border-border text-on-surface-muted hover:text-on-surface hover:border-border-strong transition-colors duration-100 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <Check className="w-3 h-3 text-emerald" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              <span className="text-[11px] font-medium">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <code className="font-mono text-[11px] text-on-surface break-all tabular-nums">
            /proxy/auto/v1
          </code>
          <span className="text-[11px] text-on-surface-muted tabular-nums">
            {activeFailoverCount} ready {activeFailoverCount === 1 ? 'route' : 'routes'}
          </span>
        </div>
      </aside>

      {/* Mobile Top Brand Strip (< lg) */}
      <div className="flex lg:hidden items-center justify-between gap-2 px-4 py-3 bg-surface-card border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
            <rect
              x="2"
              y="2"
              width="20"
              height="20"
              rx="5"
              className="stroke-border-strong fill-surface-elevated"
              strokeWidth="1.5"
            />
            <path
              d="M7.5 12H16.5M12 7.5V16.5"
              className="stroke-on-surface-muted"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="2.5" className="fill-emerald" />
          </svg>
          <span className="text-sm font-semibold text-on-surface whitespace-nowrap">
            AI Quota Hub
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopyAuto}
          aria-label="Copy auto-failover endpoint"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface whitespace-nowrap shrink-0"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="font-mono text-[11px]">{copied ? 'Copied' : '/proxy/auto/v1'}</span>
        </button>
      </div>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-card border-t border-border grid grid-cols-3"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors duration-100 whitespace-nowrap ${
                isActive
                  ? 'text-emerald border-t-2 border-emerald'
                  : 'text-on-surface-muted hover:text-on-surface border-t-2 border-transparent'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span className="tabular-nums">
                {item.id === 'providers' && typeof item.count === 'number'
                  ? `Providers (${item.count})`
                  : item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
