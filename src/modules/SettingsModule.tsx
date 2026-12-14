import { Cloud, Download, LogOut, Shield, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { deleteAllUserData, exportAllUserData } from '../services/firestoreService';
import { WORLD_CATEGORIES } from '../types/nexus';

export function SettingsModule() {
  const { user, isGuest, profile, updateProfileSettings, signInWithGoogle, signingIn, authError, signOutUser, refreshProfile } =
    useAuth();
  const { setActiveContextSummary, notify } = useNexus();

  const [displayName, setDisplayName] = useState(profile?.displayName || 'Thinker');
  const [preferredCategories, setPreferredCategories] = useState<string[]>(
    profile?.preferredCategories || ['World affairs', 'Science', 'Technology', 'Business', 'Singapore'],
  );
  const [saving, setSaving] = useState(false);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setActiveContextSummary('Module: Settings & Architecture — Workspace preferences, export, and system information.');
  }, [setActiveContextSummary]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || 'Thinker');
      if (profile.preferredCategories?.length) {
        setPreferredCategories(profile.preferredCategories);
      }
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfileSettings({ displayName, preferredCategories });
      notify('Preferences saved.', 'success');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    const data = await exportAllUserData(user.uid);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported your workspace data.', 'success');
  };

  const handleDeleteWorkspace = async () => {
    setDeleting(true);
    try {
      await deleteAllUserData(user.uid);
      if (isGuest) {
        await refreshProfile();
        setConfirmDeleteStep(false);
        setDeleting(false);
        notify('Local workspace data cleared.', 'success');
      } else {
        await signOutUser();
        setConfirmDeleteStep(false);
        setDeleting(false);
        notify('Account cloud data cleared and returned to local mode.', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to clear workspace data.', 'error');
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      <header className="border-b border-[#1d222b] pb-5">
        <h1 className="font-editorial text-3xl font-medium text-white">Workspace &amp; Preferences</h1>
        <p className="text-sm text-[#95a0b2] mt-1">
          Customise your profile, news briefing topics, data export, and optional cloud sync.
        </p>
      </header>

      <form onSubmit={(e) => void handleSave(e)} className="bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium text-[#9aa3b2]">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-[#9aa3b2]">Workspace Storage</label>
            <input
              type="text"
              value={isGuest ? 'Local Browser Storage (Direct Access)' : user.email || 'Connected Cloud Account'}
              disabled
              className="mt-1 w-full rounded-lg bg-[#0d1015]/60 border border-[#1f2531] px-3 py-2 text-sm text-[#8b95a7]"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-[#9aa3b2]">Default Intelligence Categories</label>
          <div className="flex flex-wrap gap-1.5">
            {WORLD_CATEGORIES.map((cat) => {
              const active = preferredCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() =>
                    setPreferredCategories((prev) =>
                      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat],
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-[#252d3d] text-white border border-[#3a4761]'
                      : 'bg-[#0d1015] text-[#8c95a6] border border-[#1f2531]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium cursor-pointer"
        >
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </form>

      {/* Privacy, Export, Optional Sync */}
      <section className="bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Shield className="w-5 h-5 text-[#748ffc] shrink-0 mt-0.5" />
          <div>
            <h2 className="font-editorial text-lg font-medium text-white">Privacy &amp; Data Control</h2>
            <p className="text-xs text-[#9aa3b2] mt-1 leading-relaxed">
              Your workspace saves tasks, research, notes, debates, and preferences privately in your browser with no
              sign-in required. You can optionally connect a Google account below if you want encrypted cloud sync
              across devices.
            </p>
          </div>
        </div>

        {authError && (
          <div className="p-3 rounded-lg bg-[#2a1518] border border-[#5a262c] text-xs text-[#f3a6ad]">
            {authError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#748ffc]" />
            <span>Export Workspace Data (JSON)</span>
          </button>

          {isGuest ? (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#d4dae4] cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5 text-[#748ffc]" />
              <span>{signingIn ? 'Connecting...' : 'Optional: Connect Google Cloud Sync'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#d4dae4] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Disconnect Google Sync</span>
            </button>
          )}
        </div>

        <div className="pt-4 border-t border-[#1d222c] space-y-2">
          {!confirmDeleteStep ? (
            <button
              type="button"
              onClick={() => setConfirmDeleteStep(true)}
              className="inline-flex items-center gap-1.5 text-xs text-[#e0828b] hover:underline cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear All Workspace Data</span>
            </button>
          ) : (
            <div className="p-4 rounded-lg bg-[#291518] border border-[#5a262c] space-y-3">
              <p className="text-xs text-[#f5b4ba]">
                This permanently deletes all tasks, research reports, debates, Entrepreneur Studio projects, Knowledge
                Vault entries, and assistant conversations in this workspace. This action cannot be undone.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDeleteWorkspace()}
                  className="px-3.5 py-1.5 rounded-md bg-[#c92a2a] hover:bg-[#a61e1e] text-white text-xs font-medium cursor-pointer"
                >
                  {deleting ? 'Clearing...' : 'Confirm Permanent Deletion'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteStep(false)}
                  className="px-3.5 py-1.5 rounded-md bg-[#1a202c] text-xs text-[#cfd5df] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Help & Architecture */}
      <section className="bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-3 text-xs text-[#9aa3b2] leading-relaxed">
        <h2 className="font-editorial text-lg font-medium text-white">Help &amp; Architecture Notes</h2>
        <p>
          <strong className="text-white">News &amp; Research Grounding:</strong> Daily Briefing and World Intelligence
          pull live articles from The Straits Times, Lianhe Zaobao, CNA, Mothership, and Reuters, paired with Gemini
          synthesis and interactive story discussions.
        </p>
        <p>
          <strong className="text-white">Music &amp; Focus Audio:</strong> Built-in Web Audio soundscapes work offline
          across every tab alongside official YouTube and Spotify embed players.
        </p>
        <p>
          <strong className="text-white">Chrome New Tab Extension:</strong> A standalone Manifest V3 extension is
          included in the repository&apos;s <span className="font-mono text-[#cfd5df]">chrome-extension/</span> folder
          for loading unpacked in Chrome without storing credentials.
        </p>
      </section>
    </div>
  );
}
