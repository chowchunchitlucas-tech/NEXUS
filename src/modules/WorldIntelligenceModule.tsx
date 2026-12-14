import { ArrowLeft, BookMarked, Compass, ExternalLink, FileText, Globe, MessageSquare, RefreshCw, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { NewsDiscussionPanel } from '../components/NewsDiscussionPanel';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { postAIJson, streamAISSE } from '../services/aiClient';
import { WORLD_CATEGORIES, type GroundedSource, type WorldStory } from '../types/nexus';

const CACHE_TTL_MS = 10 * 60 * 1000;

type StoryViewTab = 'brief' | 'discuss';

export function WorldIntelligenceModule() {
  const { user, profile, updateProfileSettings } = useAuth();
  const { setActiveContextSummary, handoffSaveToVault, handoffToResearch, handoffToDebate } = useNexus();

  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    profile?.preferredCategories?.length
      ? profile.preferredCategories
      : ['Singapore', 'World affairs', 'Technology', 'Artificial intelligence', 'Science', 'Business'],
  );
  const [stories, setStories] = useState<WorldStory[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [activeStory, setActiveStory] = useState<WorldStory | null>(null);
  const [storyTab, setStoryTab] = useState<StoryViewTab>('brief');
  const [explanation, setExplanation] = useState('');
  const [explainSources, setExplainSources] = useState<GroundedSource[]>([]);
  const [explaining, setExplaining] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const cacheKey = user ? `nexus_world_feed_v2_${user.uid}_${selectedCategories.slice().sort().join('_')}` : '';

  useEffect(() => {
    setActiveContextSummary(
      activeStory
        ? `Module: World Intelligence\nSelected Story: ${activeStory.headline} (${activeStory.publisher})\nSummary: ${activeStory.description}`
        : `Module: World Intelligence — Categories: ${selectedCategories.join(', ')}`,
    );
  }, [activeStory, selectedCategories, setActiveContextSummary]);

  const fetchFeed = useCallback(
    async (bypassCache = false) => {
      if (!user || selectedCategories.length === 0) return;

      if (!bypassCache && cacheKey) {
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as { ts: number; stories: WorldStory[] };
            if (Date.now() - parsed.ts < CACHE_TTL_MS && Array.isArray(parsed.stories)) {
              setStories(parsed.stories);
              return;
            }
          }
        } catch {
          // Ignore cache read error
        }
      }

      setFeedLoading(true);
      setFeedError(null);
      try {
        const res = await postAIJson<{ stories: WorldStory[] }>('/api/ai/world/feed', {
          categories: selectedCategories,
        });
        setStories(res.stories || []);
        if (cacheKey) {
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), stories: res.stories || [] }));
          } catch {
            // Ignore cache write error
          }
        }
      } catch (err) {
        setFeedError(err instanceof Error ? err.message : 'Could not fetch current world developments.');
      } finally {
        setFeedLoading(false);
      }
    },
    [user, selectedCategories, cacheKey],
  );

  useEffect(() => {
    void fetchFeed(false);
  }, [fetchFeed]);

  const toggleCategory = async (cat: string) => {
    const exists = selectedCategories.includes(cat);
    const next = exists
      ? selectedCategories.length > 1
        ? selectedCategories.filter((c) => c !== cat)
        : selectedCategories
      : [...selectedCategories, cat].slice(0, 11);
    setSelectedCategories(next);
    await updateProfileSettings({ preferredCategories: next });
  };

  const runStoryAnalysis = async (story: WorldStory) => {
    setExplanation('');
    setExplainSources([]);
    setExplaining(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    await streamAISSE(
      '/api/ai/world/explain',
      {
        headline: story.headline,
        publisher: story.publisher,
        url: story.url,
        description: story.description,
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setExplanation(accumulated);
        },
        onSources: (sources) => setExplainSources(sources),
        onDone: () => setExplaining(false),
        onError: (msg) => {
          setExplaining(false);
          setFeedError(msg);
        },
      },
      controller.signal,
    );
  };

  const openStory = (story: WorldStory, initialTab: StoryViewTab) => {
    setActiveStory(story);
    setStoryTab(initialTab);
    setFeedError(null);
    if (initialTab === 'brief') {
      void runStoryAnalysis(story);
    } else {
      abortRef.current?.abort();
      setExplanation('');
      setExplainSources([]);
      setExplaining(false);
    }
  };

  const handleTabSwitch = (nextTab: StoryViewTab) => {
    setStoryTab(nextTab);
    if (nextTab === 'brief' && activeStory && !explanation && !explaining) {
      void runStoryAnalysis(activeStory);
    }
  };

  const handleSaveStoryToVault = async (extraDiscussion?: string) => {
    if (!activeStory) return;
    const content = [
      `**Publisher:** ${activeStory.publisher} (${activeStory.publishedAt})`,
      activeStory.url ? `**Original Link:** ${activeStory.url}` : '',
      `**Overview:** ${activeStory.description}`,
      explanation ? `---\n\n${explanation}` : '',
      extraDiscussion ? `---\n\n## AI News Discussion\n\n${extraDiscussion}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await handoffSaveToVault({
      title: activeStory.headline,
      itemType: 'news',
      collection: 'World Intelligence',
      tags: [activeStory.category.toLowerCase()],
      content,
      sourceUrl: activeStory.url,
      sourceModule: 'world',
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-7 pb-14">
      <section className="relative rounded-2xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.worldHorizon}
          alt="World Intelligence horizon"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/80 to-[#0b0d10]/50" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-white">World Intelligence</h1>
            <p className="text-sm sm:text-base text-[#b8c1d0]">
              Live reporting from The Straits Times, Lianhe Zaobao, CNA, Mothership &amp; Reuters — analysis and AI discussion.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchFeed(true)}
            disabled={feedLoading}
            className="px-4 py-2.5 rounded-xl bg-[#1a202c]/90 hover:bg-[#232b3a] border border-[#2d3544] text-xs font-medium text-white inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Feed</span>
          </button>
        </div>
      </section>

      {feedError && (
        <div className="p-4 rounded-xl bg-[#291518] border border-[#5a262c] text-sm text-[#f2a2aa]">
          {feedError}
        </div>
      )}

      {/* Focused Story View vs Clean 2-Column News Feed */}
      {activeStory ? (
        <section className="bg-[#12151b] border border-[#212733] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1d222c]">
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setActiveStory(null);
                setExplanation('');
                setExplainSources([]);
                setExplaining(false);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#181d27] hover:bg-[#202735] border border-[#293244] text-xs font-medium text-[#dce2ec] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to All Stories</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {explaining && (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2d1c23] border border-[#5f3542] text-xs text-[#f3a6ad] cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveStoryToVault()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-white cursor-pointer"
              >
                <BookMarked className="w-3.5 h-3.5 text-[#748ffc]" />
                <span>Save to Vault</span>
              </button>
              <button
                type="button"
                onClick={() => handoffToResearch(activeStory.headline)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#cfd5df] cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-[#748ffc]" />
                <span>Deep Research</span>
              </button>
            </div>
          </div>

          {/* Story Title & Metadata */}
          <div className="space-y-3 max-w-3xl">
            <p className="text-xs font-medium text-[#8a94a6]">
              {activeStory.category} · {activeStory.publisher} · {activeStory.publishedAt}
            </p>
            <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-white leading-snug">
              {activeStory.headline}
            </h2>
            {activeStory.description && (
              <p className="text-[15.5px] text-[#c5ccd8] leading-relaxed">{activeStory.description}</p>
            )}
            {activeStory.url && (
              <a
                href={activeStory.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-[#8da4ff] hover:text-[#b2c2ff]"
              >
                <span>Read Original Article</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          {/* Clean Tab Switcher: Intelligence Brief vs Discuss with AI */}
          <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#0d1015] border border-[#212733]">
            <button
              type="button"
              onClick={() => handleTabSwitch('brief')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                storyTab === 'brief' ? 'bg-[#222a3a] text-white' : 'text-[#9aa4b6] hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4 text-[#748ffc]" />
              <span>Intelligence Brief</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('discuss')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                storyTab === 'discuss' ? 'bg-[#222a3a] text-white' : 'text-[#9aa4b6] hover:text-white'
              }`}
            >
              <MessageSquare className="w-4 h-4 text-[#748ffc]" />
              <span>Discuss Story with AI</span>
            </button>
          </div>

          {storyTab === 'brief' ? (
            <div className="space-y-6 pt-2">
              {explanation ? (
                <MarkdownView content={explanation} />
              ) : (
                <p className="text-base text-[#9aa4b6] py-8">
                  Synthesising verified reporting, stakeholder context, and perspectives...
                </p>
              )}

              {explainSources.length > 0 && (
                <div className="pt-5 border-t border-[#1d222c] space-y-2.5">
                  <p className="text-xs font-medium text-[#8b95a7]">Corroborating Sources</p>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {explainSources.map((s, i) => (
                      <a
                        key={i}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sm text-[#8da4ff] hover:underline"
                      >
                        <span className="truncate max-w-[280px]">
                          {s.publisher ? `${s.publisher} · ` : ''}
                          {s.title || s.publisher}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="pt-2">
              <NewsDiscussionPanel
                headline={activeStory.headline}
                publisher={activeStory.publisher}
                summary={
                  explanation
                    ? `${activeStory.description}\n\nIntelligence Context:\n${explanation.slice(0, 5000)}`
                    : activeStory.description
                }
                url={activeStory.url}
                onSaveToVault={(transcript) => handleSaveStoryToVault(transcript)}
                onSendToDebate={(topic) => handoffToDebate(topic)}
              />
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Category Filter Buttons */}
          <div className="flex flex-wrap gap-2">
            {WORLD_CATEGORIES.map((cat) => {
              const active = selectedCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => void toggleCategory(cat)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#252d3d] text-white border border-[#3a4761]'
                      : 'bg-[#12151b] text-[#95a0b3] hover:text-white border border-[#1f2531]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {feedLoading && stories.length === 0 ? (
            <div className="bg-[#12151b] border border-[#212733] rounded-2xl p-12 text-center text-base text-[#9aa4b6]">
              Scanning verified reporting across selected categories...
            </div>
          ) : stories.length === 0 ? (
            <div className="bg-[#12151b] border border-[#212733] rounded-2xl p-12 text-center space-y-4">
              <Globe className="w-7 h-7 text-[#6d7687] mx-auto" />
              <p className="text-base text-[#aeb7c4]">No developments loaded yet.</p>
              <button
                type="button"
                onClick={() => void fetchFeed(true)}
                className="px-5 py-2.5 rounded-xl bg-[#4c6ef5] text-white text-sm font-medium cursor-pointer"
              >
                Load Current Feed
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {stories.map((story, idx) => (
                <article
                  key={idx}
                  role="button"
                  tabIndex={0}
                  onClick={() => openStory(story, 'brief')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openStory(story, 'brief');
                    }
                  }}
                  className="group p-6 rounded-2xl bg-[#12151b] border border-[#212733] hover:border-[#3d4d70] hover:bg-[#161b24] transition-colors flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-[#8b95a7]">
                      {story.category} · {story.publisher} · {story.publishedAt}
                    </p>
                    <h2 className="font-editorial text-xl font-medium text-white group-hover:text-[#dce5ff] leading-snug">
                      {story.headline}
                    </h2>
                    <p className="text-[15px] text-[#bcc4d3] leading-relaxed line-clamp-2">{story.description}</p>
                  </div>

                  <div className="pt-3 border-t border-[#1d222c] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8da4ff] group-hover:text-[#b2c2ff]">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Read Details</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openStory(story, 'discuss');
                        }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#dce2ec] hover:text-white cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#8da4ff]" />
                        <span>Discuss with AI</span>
                      </button>
                    </div>
                    {story.url && (
                      <a
                        href={story.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs text-[#8c95a6] hover:text-white"
                      >
                        <span>Source</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
