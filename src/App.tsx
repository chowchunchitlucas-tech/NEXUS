import { Music as MusicIcon, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MiniAssistant } from './components/MiniAssistant';
import { Sidebar } from './components/Sidebar';
import { AuthProvider } from './context/AuthContext';
import { NexusProvider, useNexus } from './context/NexusContext';
import { AIResearchModule } from './modules/AIResearchModule';
import { DashboardModule } from './modules/DashboardModule';
import { DebateArenaModule } from './modules/DebateArenaModule';
import { EntrepreneurStudioModule } from './modules/EntrepreneurStudioModule';
import { FocusModule } from './modules/FocusModule';
import { GoogleSearchModule } from './modules/GoogleSearchModule';
import { KnowledgeVaultModule } from './modules/KnowledgeVaultModule';
import { MotivationModule } from './modules/MotivationModule';
import { MusicModule } from './modules/MusicModule';
import { SettingsModule } from './modules/SettingsModule';
import { WorldIntelligenceModule } from './modules/WorldIntelligenceModule';

function ActiveModuleView() {
  const { activeModule } = useNexus();
  switch (activeModule) {
    case 'dashboard':
      return <DashboardModule />;
    case 'search':
      return <GoogleSearchModule />;
    case 'research':
      return <AIResearchModule />;
    case 'music':
      return <MusicModule />;
    case 'focus':
      return <FocusModule />;
    case 'motivation':
      return <MotivationModule />;
    case 'entrepreneur':
      return <EntrepreneurStudioModule />;
    case 'world':
      return <WorldIntelligenceModule />;
    case 'debate':
      return <DebateArenaModule />;
    case 'vault':
      return <KnowledgeVaultModule />;
    case 'settings':
      return <SettingsModule />;
    default:
      return <DashboardModule />;
  }
}

function NexusWorkspace() {
  const {
    activeModule,
    setActiveModule,
    activeMusic,
    setActiveMusic,
    ambientPreset,
    ambientPlaying,
    stopAmbient,
    toasts,
    dismissToast,
  } = useNexus();

  return (
    <div className="min-h-screen bg-[#0b0d10] text-[#eceef2] flex">
      <Sidebar />

      <main className="flex-1 min-w-0 p-4 sm:p-8 pt-14 lg:pt-8 relative">
        {(activeMusic || ambientPlaying) && activeModule !== 'music' && (
          <div className="relative z-10 mb-5 px-4 py-2.5 rounded-xl bg-[#12151b]/90 backdrop-blur-md border border-[#222834] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setActiveModule('music')}
              className="flex items-center gap-2.5 text-xs text-[#dce1ea] hover:text-white truncate cursor-pointer"
            >
              <MusicIcon className="w-4 h-4 text-[#748ffc] shrink-0" />
              <span className="truncate">
                {ambientPlaying ? `Ambient Playing: ${ambientPreset.replace('_', ' ')}` : null}
                {ambientPlaying && activeMusic ? ' · ' : null}
                {activeMusic ? (
                  <>
                    Music Loaded: <strong className="font-medium text-white">{activeMusic.title}</strong>
                  </>
                ) : null}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (ambientPlaying) stopAmbient();
                if (activeMusic) setActiveMusic(null);
              }}
              aria-label="Stop audio"
              className="p-1 text-[#7c8596] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <ActiveModuleView />
      </main>

      <MiniAssistant />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 left-5 z-50 space-y-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 shadow-lg ${
                t.tone === 'error'
                  ? 'bg-[#291518] border-[#5a262c] text-[#f3a6ad]'
                  : t.tone === 'success'
                    ? 'bg-[#13221a] border-[#254935] text-[#a6e3be]'
                    : 'bg-[#151922] border-[#283040] text-[#dce1ea]'
              }`}
            >
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NexusProvider>
          <NexusWorkspace />
        </NexusProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
