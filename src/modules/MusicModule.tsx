import { ExternalLink, Music as MusicIcon, Pause, Play, Plus, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { AMBIENT_PRESETS, useNexus } from '../context/NexusContext';
import { createMusicItem, deleteMusicItem, listMusicItems } from '../services/firestoreService';
import type { MusicCollectionItem } from '../types/nexus';

// Verified permanent uploaded YouTube videos (not ephemeral livestreams) so embeds remain reliably playable
const PRELOADED_YOUTUBE_TRACKS: Array<MusicCollectionItem> = [
  {
    id: 'preset_lofi_study',
    ownerId: 'preset',
    title: '1 A.M Study Session — Lofi Hip Hop',
    artist: 'Lofi Girl (YouTube)',
    provider: 'youtube',
    embedUrl: 'https://www.youtube.com/embed/lTRiuFIWV54?rel=0',
    externalUrl: 'https://www.youtube.com/watch?v=lTRiuFIWV54',
    collection: 'Focus',
  },
  {
    id: 'preset_classical_piano',
    ownerId: 'preset',
    title: 'Beethoven — Moonlight Sonata (Full)',
    artist: 'Classical Piano (YouTube)',
    provider: 'youtube',
    embedUrl: 'https://www.youtube.com/embed/4Tr0otuiQuU?rel=0',
    externalUrl: 'https://www.youtube.com/watch?v=4Tr0otuiQuU',
    collection: 'Classical',
  },
  {
    id: 'preset_rain_window',
    ownerId: 'preset',
    title: 'Rain Sound on Window — Steady Ambience',
    artist: 'Ambient Soundscape (YouTube)',
    provider: 'youtube',
    embedUrl: 'https://www.youtube.com/embed/mPZkdNFkNps?rel=0',
    externalUrl: 'https://www.youtube.com/watch?v=mPZkdNFkNps',
    collection: 'Ambient',
  },
  {
    id: 'preset_peaceful_piano_water',
    ownerId: 'preset',
    title: 'Peaceful Piano & Water Sounds for Deep Work',
    artist: 'Soothing Relaxation (YouTube)',
    provider: 'youtube',
    embedUrl: 'https://www.youtube.com/embed/77ZozI0rw7w?rel=0',
    externalUrl: 'https://www.youtube.com/watch?v=77ZozI0rw7w',
    collection: 'Deep Work',
  },
  {
    id: 'preset_meditation_ambient',
    ownerId: 'preset',
    title: 'Calm Instrumental Horizon — Meditation & Study',
    artist: 'Ambient Focus (YouTube)',
    provider: 'youtube',
    embedUrl: 'https://www.youtube.com/embed/1ZYbU82GVz4?rel=0',
    externalUrl: 'https://www.youtube.com/watch?v=1ZYbU82GVz4',
    collection: 'Deep Work',
  },
];

function parseMusicUrl(raw: string): {
  provider: 'youtube' | 'spotify' | 'external';
  embedUrl: string;
  externalUrl: string;
} | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const videoId = parsed.searchParams.get('v');
      const listId = parsed.searchParams.get('list');
      const pathMatch = parsed.pathname.match(/^\/(?:live|embed|shorts|v)\/([a-zA-Z0-9_-]{6,20})/);
      const resolvedId = videoId || pathMatch?.[1];

      if (resolvedId && /^[a-zA-Z0-9_-]{6,20}$/.test(resolvedId)) {
        return {
          provider: 'youtube',
          embedUrl: `https://www.youtube.com/embed/${resolvedId}?rel=0`,
          externalUrl: `https://www.youtube.com/watch?v=${resolvedId}`,
        };
      }
      if (listId && /^[a-zA-Z0-9_-]{8,64}$/.test(listId)) {
        return {
          provider: 'youtube',
          embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(listId)}`,
          externalUrl: parsed.toString(),
        };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return {
          provider: 'youtube',
          embedUrl: `https://www.youtube.com/embed/${id}?rel=0`,
          externalUrl: `https://www.youtube.com/watch?v=${id}`,
        };
      }
    }

    if (host === 'open.spotify.com') {
      const match = parsed.pathname.match(/^\/(track|album|playlist|episode)\/([a-zA-Z0-9]+)/);
      if (match) {
        return {
          provider: 'spotify',
          embedUrl: `https://open.spotify.com/embed/${match[1]}/${match[2]}?theme=0`,
          externalUrl: parsed.toString(),
        };
      }
    }

    return { provider: 'external', embedUrl: '', externalUrl: parsed.toString() };
  } catch {
    return null;
  }
}

export function MusicModule() {
  const { user } = useAuth();
  const {
    activeMusic,
    setActiveMusic,
    ambientPreset,
    ambientPlaying,
    ambientVolume,
    playAmbient,
    stopAmbient,
    setAmbientVolume,
    setActiveContextSummary,
  } = useNexus();

  const [items, setItems] = useState<MusicCollectionItem[]>([]);
  const [filterCollection, setFilterCollection] = useState<string>('All');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [collectionName, setCollectionName] = useState('Focus');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setActiveContextSummary(
      `Module: Music — Built-in soundscapes & YouTube/Spotify embeds.${activeMusic ? ` Selected: ${activeMusic.title}.` : ''}${ambientPlaying ? ` Ambient: ${ambientPreset}.` : ''}`,
    );
  }, [activeMusic, ambientPlaying, ambientPreset, setActiveContextSummary]);

  const loadItems = async () => {
    if (!user) return;
    const list = await listMusicItems(user.uid);
    setItems(list);
  };

  useEffect(() => {
    void loadItems();
  }, [user]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !urlInput.trim()) return;
    const parsed = parseMusicUrl(urlInput);
    if (!parsed) {
      setFormError('Please enter a valid https:// YouTube or Spotify URL.');
      return;
    }
    setFormError(null);
    const resolvedTitle =
      title.trim() ||
      (parsed.provider === 'youtube'
        ? 'Linked YouTube Audio'
        : parsed.provider === 'spotify'
          ? 'Linked Spotify Audio'
          : 'Linked Audio');

    const newItemData = {
      title: resolvedTitle,
      artist: artist.trim(),
      provider: parsed.provider,
      embedUrl: parsed.embedUrl,
      externalUrl: parsed.externalUrl,
      collection: collectionName.trim() || 'Focus',
    };

    const id = await createMusicItem(user.uid, newItemData);
    setActiveMusic({ id, ownerId: user.uid, ...newItemData });
    setTitle('');
    setArtist('');
    setUrlInput('');
    await loadItems();
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    await deleteMusicItem(user.uid, id);
    if (activeMusic?.id === id) setActiveMusic(null);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const combinedItems = [...items, ...PRELOADED_YOUTUBE_TRACKS];
  const collections = ['All', ...Array.from(new Set(combinedItems.map((i) => i.collection)))];
  const visible =
    filterCollection === 'All'
      ? combinedItems
      : combinedItems.filter((i) => i.collection === filterCollection);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <section className="relative rounded-2xl overflow-hidden border border-[#212733] h-48 flex items-end p-6">
        <img
          src={SCENERY.vaultForest}
          alt="Quiet twilight forest atmosphere"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/65 to-transparent" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 w-full">
          <div>
            <h1 className="font-editorial text-3xl font-medium text-white">Music &amp; Soundscapes</h1>
            <p className="text-sm text-[#b5bece] mt-1">
              Built-in white noise &amp; ambient synthesis, preloaded YouTube music, and personal YouTube/Spotify links.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs shrink-0">
            <a
              href="https://www.youtube.com/results?search_query=peaceful+instrumental+focus+music"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#161b24]/90 border border-[#2b3344] text-[#d8dee9] hover:text-white whitespace-nowrap"
            >
              <span>Browse YouTube</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://open.spotify.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#161b24]/90 border border-[#2b3344] text-[#d8dee9] hover:text-white whitespace-nowrap"
            >
              <span>Spotify</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </section>

      {/* Built-in White Noise & Peaceful Soundscapes */}
      <section className="bg-[#12151b] border border-[#212733] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl font-medium text-white">Built-in White Noise &amp; Ambient Audio</h2>
            <p className="text-sm text-[#8a94a6] mt-0.5">
              Synthesized directly in your browser — works offline and keeps playing as you navigate modules.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Volume2 className="w-4 h-4 text-[#8b95a7]" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ambientVolume}
              onChange={(e) => setAmbientVolume(Number(e.target.value))}
              aria-label="Ambient volume"
              className="w-28 accent-[#4c6ef5]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {AMBIENT_PRESETS.map((preset) => {
            const isActive = ambientPlaying && ambientPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => (isActive ? stopAmbient() : playAmbient(preset.id))}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                  isActive
                    ? 'bg-[#1c2436] border-[#4c6ef5] text-white'
                    : 'bg-[#0e1116] border-[#1f2531] hover:border-[#2e3646] text-[#d4dae4]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{preset.title}</p>
                  <p className="text-xs text-[#808a9c] mt-0.5">{preset.subtitle}</p>
                </div>
                <span className="p-1.5 rounded-md bg-[#181e29] text-[#748ffc] shrink-0">
                  {isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Embed Player */}
      {activeMusic && (
        <section className="bg-[#12151b] border border-[#242c3a] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-[#8b95a7]">Embedded Player · {activeMusic.provider}</p>
              <h2 className="font-editorial text-xl font-medium text-white truncate">
                {activeMusic.title}
                {activeMusic.artist ? ` — ${activeMusic.artist}` : ''}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeMusic.externalUrl && (
                <a
                  href={activeMusic.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] border border-[#2a3242] text-xs font-medium text-[#d4dae4] hover:text-white whitespace-nowrap"
                >
                  <span>Open in YouTube / Provider</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setActiveMusic(null)}
                className="px-3 py-1.5 rounded-lg bg-[#161a22] hover:bg-[#1e2430] text-xs text-[#9aa3b2] hover:text-white cursor-pointer whitespace-nowrap"
              >
                Close Player
              </button>
            </div>
          </div>

          {activeMusic.embedUrl ? (
            <div className="rounded-xl overflow-hidden border border-[#1f2531] bg-black">
              <iframe
                key={activeMusic.embedUrl}
                src={activeMusic.embedUrl}
                title={activeMusic.title}
                className={activeMusic.provider === 'spotify' ? 'w-full h-[152px]' : 'w-full aspect-video max-h-[400px]'}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          ) : (
            <p className="text-sm text-[#8c95a6]">
              External link selected. Use &ldquo;Open in YouTube / Provider&rdquo; to play directly on the host service.
            </p>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Link YouTube / Spotify */}
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="lg:col-span-5 bg-[#12151b] border border-[#212733] rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-editorial text-xl font-medium text-white">Link YouTube or Spotify</h2>
          <p className="text-sm text-[#8a94a6] leading-relaxed">
            Paste any YouTube video, livestream, playlist, or Spotify link below to save and play it immediately.
          </p>

          <div className="space-y-3">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
              required
              className="w-full rounded-xl bg-[#0d1015] border border-[#242a36] px-3.5 py-2.5 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (optional — e.g. Peaceful Piano)"
              className="w-full rounded-xl bg-[#0d1015] border border-[#242a36] px-3.5 py-2.5 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <input
              type="text"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="Artist / Channel (optional)"
              className="w-full rounded-xl bg-[#0d1015] border border-[#242a36] px-3.5 py-2.5 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <input
              type="text"
              value={collectionName}
              onChange={(e) => setCollectionName(e.target.value)}
              placeholder="Collection (Focus, Classical, Ambient...)"
              className="w-full rounded-xl bg-[#0d1015] border border-[#242a36] px-3.5 py-2.5 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
          </div>

          {formError && <p className="text-xs text-[#f2a2aa]">{formError}</p>}

          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-xl bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Save &amp; Play Link</span>
          </button>
        </form>

        {/* Preloaded & Saved Collection */}
        <section className="lg:col-span-7 bg-[#12151b] border border-[#212733] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-editorial text-xl font-medium text-white">Preloaded &amp; Saved Music</h2>
            <div className="flex flex-wrap gap-1.5">
              {collections.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setFilterCollection(col)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    filterCollection === col
                      ? 'bg-[#252d3d] text-white'
                      : 'text-[#8c95a6] hover:text-white bg-[#161a22]'
                  }`}
                >
                  {col}
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <MusicIcon className="w-6 h-6 text-[#687182] mx-auto" />
              <p className="text-sm text-[#8a94a6]">No tracks in this collection.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#1b2029]">
              {visible.map((item) => {
                const isPreset = item.ownerId === 'preset';
                const isPlaying = activeMusic?.id === item.id;
                return (
                  <div key={item.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{item.title}</p>
                      <p className="text-xs text-[#808a9c] truncate mt-0.5">
                        {item.artist ? `${item.artist} · ` : ''}
                        {item.collection}
                        {isPreset ? ' · Preloaded' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveMusic(item)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
                          isPlaying
                            ? 'bg-[#222a3b] border-[#4c6ef5] text-white'
                            : 'bg-[#1a202c] hover:bg-[#232b3a] border-[#2b3344] text-white'
                        }`}
                      >
                        <Play className="w-3 h-3 text-[#748ffc]" />
                        <span>{isPlaying ? 'Loaded' : 'Play'}</span>
                      </button>
                      {!isPreset && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          aria-label="Delete music item"
                          className="p-1.5 text-[#757f90] hover:text-[#f08c8c] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
