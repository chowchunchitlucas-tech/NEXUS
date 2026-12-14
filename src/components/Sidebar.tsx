import {
  BookMarked,
  Compass,
  Flame,
  Globe,
  HelpCircle,
  LayoutDashboard,
  Lightbulb,
  Menu,
  Music,
  Scale,
  Search,
  Settings,
  Timer,
  X,
} from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import type { ModuleId } from '../types/nexus';

interface NavItem {
  id: ModuleId;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'search', label: 'Google Search', icon: Search },
  { id: 'research', label: 'AI Research', icon: Compass },
  { id: 'music', label: 'Music', icon: Music },
  { id: 'focus', label: 'Focus', icon: Timer },
  { id: 'motivation', label: 'Motivation', icon: Flame },
  { id: 'entrepreneur', label: 'Entrepreneur Studio', icon: Lightbulb },
  { id: 'world', label: 'World Intelligence', icon: Globe },
  { id: 'debate', label: 'Debate Arena', icon: Scale },
  { id: 'vault', label: 'Knowledge Vault', icon: BookMarked },
];

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function Sidebar() {
  const { activeModule, setActiveModule, isTimerRunning, secondsLeft } = useNexus();
  const { profile, user, isGuest } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const selectModule = (id: ModuleId) => {
    setActiveModule(id);
    setMobileOpen(false);
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#0e1116] border-r border-[#1d222b]">
      <div className="px-5 py-5 border-b border-[#1b2029]">
        <button
          type="button"
          onClick={() => selectModule('dashboard')}
          className="text-left block w-full cursor-pointer"
        >
          <span className="font-editorial text-xl tracking-wide text-white font-medium">NEXUS</span>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Primary navigation">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectModule(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#1a202c] text-white'
                  : 'text-[#9aa3b2] hover:text-[#e4e8ef] hover:bg-[#141820]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#748ffc]' : 'text-[#6c7689]'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'focus' && isTimerRunning && (
                <span className="font-mono text-[11px] text-[#748ffc] tabular-nums shrink-0">
                  {formatClock(secondsLeft)}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-3 py-3 border-t border-[#1b2029] space-y-1">
        <button
          type="button"
          onClick={() => selectModule('settings')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeModule === 'settings'
              ? 'bg-[#1a202c] text-white'
              : 'text-[#9aa3b2] hover:text-[#e4e8ef] hover:bg-[#141820]'
          }`}
        >
          <Settings className="w-4 h-4 shrink-0 text-[#6c7689]" />
          <span>Settings &amp; Preferences</span>
        </button>
        <button
          type="button"
          onClick={() => selectModule('settings')}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs text-[#7c8596] hover:text-[#cfd5df] transition-colors cursor-pointer whitespace-nowrap"
        >
          <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Help &amp; Architecture</span>
        </button>
        <div className="pt-2 px-3 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full bg-[#1e2430] border border-[#2d3442] flex items-center justify-center text-xs font-medium text-[#cfd5df] shrink-0">
            {(profile?.displayName || user?.email || 'N')[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#e4e8ef] truncate">
              {profile?.displayName || user?.displayName || 'Thinker'}
            </p>
            <p className="text-[11px] text-[#757f90] truncate">
              {isGuest ? 'Local Workspace' : user?.email}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop permanent sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0 z-20">{navContent}</aside>

      {/* Mobile trigger button */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="lg:hidden fixed top-3 left-3 z-40 p-2 rounded-lg bg-[#141820]/90 border border-[#262c38] text-[#eceef2] backdrop-blur-sm"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-3 z-20 p-1.5 rounded-md text-[#9aa3b2] hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
            {navContent}
          </div>
        </div>
      )}
    </>
  );
}
