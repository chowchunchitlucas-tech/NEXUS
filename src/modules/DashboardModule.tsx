import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  ChevronRight,
  Compass,
  ExternalLink,
  FileText,
  Globe,
  Lightbulb,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Scale,
  Square,
  Timer,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { NewsDiscussionPanel } from '../components/NewsDiscussionPanel';
import { getTimeAwareDashboardScenery } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { postAIJson, streamAISSE } from '../services/aiClient';
import {
  getOrCreateDailySnapshot,
  listDebates,
  listEntrepreneurProjects,
  listResearchReports,
  listVaultItems,
  subscribeTasks,
  updateDailySnapshot,
} from '../services/firestoreService';
import type {
  DailySnapshot,
  DebateSession,
  EntrepreneurProject,
  FocusTask,
  GroundedSource,
  KnowledgeVaultItem,
  ResearchReport,
  WorldStory,
} from '../types/nexus';

type DashboardFocusTab = 'briefing' | 'discuss' | 'challenge';
type StoryDetailTab = 'analysis' | 'discuss';

const HEADLINES_CACHE_TTL_MS = 10 * 60 * 1000;

export function DashboardModule() {
  const { user, profile } = useAuth();
  const {
    setActiveModule,
    setAssistantOpen,
    setActiveContextSummary,
    handoffSaveToVault,
    handoffToDebate,
    handoffToResearch,
  } = useNexus();

  const [activeTab, setActiveTab] = useState<DashboardFocusTab>('briefing');
  const [snapshot, setSnapshot] = useState<DailySnapshot | null>(null);

  // At-a-glance headlines state
  const [headlines, setHeadlines] = useState<WorldStory[]>([]);
  const [headlinesLoading, setHeadlinesLoading] = useState(false);
  const [headlinesError, setHeadlinesError] = useState<string | null>(null);

  // Selected story detail drawer/view inside Daily Briefing
  const [selectedStory, setSelectedStory] = useState<WorldStory | null>(null);
  const [storyDetailTab, setStoryDetailTab] = useState<StoryDetailTab>('analysis');
  const [storyAnalysis, setStoryAnalysis] = useState('');
  const [storySources, setStorySources] = useState<GroundedSource[]>([]);
  const [storyLoading, setStoryLoading] = useState(false);
  const storyAbortRef = useRef<AbortController | null>(null);

  // Optional executive synthesis view
  const [showSynthesis, setShowSynthesis] = useState(false);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  // Daily Intellectual Challenge state
  const [challengeAnswer, setChallengeAnswer] = useState('');
  const [challengeLoading, setChallengeLoading] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<FocusTask[]>([]);
  const [recentResearch, setRecentResearch] = useState<ResearchReport[]>([]);
  const [recentDebates, setRecentDebates] = useState<DebateSession[]>([]);
  const [projects, setProjects] = useState<EntrepreneurProject[]>([]);
  const [vaultItems, setVaultItems] = useState<KnowledgeVaultItem[]>([]);

  const heroImage = getTimeAwareDashboardScenery();
  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const preferredCategories = useMemo(
    () =>
      profile?.preferredCategories?.length
        ? profile.preferredCategories
        : ['World affairs', 'Singapore', 'Science', 'Technology', 'Business'],
    [profile?.preferredCategories],
  );

  const loadHeadlines = useCallback(
    async (bypassCache = false) => {
      if (!user) return;
      const cacheKey = `nexus_glance_headlines_v2_${user.uid}`;
      if (!bypassCache) {
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as { ts: number; stories: WorldStory[] };
            if (Date.now() - parsed.ts < HEADLINES_CACHE_TTL_MS && Array.isArray(parsed.stories) && parsed.stories.length > 0) {
              setHeadlines(parsed.stories);
              return;
            }
          }
        } catch {
          // Ignore cache error
        }
      }

      setHeadlinesLoading(true);
      setHeadlinesError(null);
      try {
        const res = await postAIJson<{ stories: WorldStory[] }>('/api/ai/briefing/headlines', {
          categories: preferredCategories,
        });
        setHeadlines(res.stories || []);
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), stories: res.stories || [] }));
        } catch {
          // Ignore cache write error
        }
      } catch (err) {
        setHeadlinesError(err instanceof Error ? err.message : 'Unable to load latest headlines.');
      } finally {
        setHeadlinesLoading(false);
      }
    },
    [user, preferredCategories],
  );

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeTasks(user.uid, setTasks);
    void Promise.all([
      getOrCreateDailySnapshot(user.uid),
      listResearchReports(user.uid),
      listDebates(user.uid),
      listEntrepreneurProjects(user.uid),
      listVaultItems(user.uid),
    ]).then(([snap, res, deb, proj, vault]) => {
      setSnapshot(snap);
      setChallengeAnswer(snap.challengeAnswer || '');
      setRecentResearch(res.slice(0, 3));
      setRecentDebates(deb.slice(0, 3));
      setProjects(proj.slice(0, 3));
      setVaultItems(vault.slice(0, 4));
    });
    void loadHeadlines(false);
    return unsub;
  }, [user, loadHeadlines]);

  useEffect(() => {
    const openTasks = tasks.filter((t) => !t.completed).slice(0, 5).map((t) => t.title);
    setActiveContextSummary(
      selectedStory
        ? `Dashboard · Viewing News Story: ${selectedStory.headline} (${selectedStory.publisher})\nSummary: ${selectedStory.description}`
        : `Dashboard Command Centre (${todayLabel})\nDaily Challenge: ${snapshot?.challengeQuestion || ''}\nOpen Tasks: ${openTasks.join('; ') || 'None'}\nActive Projects: ${projects.map((p) => p.title).join(', ') || 'None'}`,
    );
  }, [todayLabel, selectedStory, snapshot?.challengeQuestion, tasks, projects, setActiveContextSummary]);

  const runStoryAnalysis = useCallback(async (story: WorldStory) => {
    setStoryAnalysis('');
    setStorySources([]);
    setStoryLoading(true);

    storyAbortRef.current?.abort();
    const controller = new AbortController();
    storyAbortRef.current = controller;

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
          setStoryAnalysis(accumulated);
        },
        onSources: (sources) => setStorySources(sources),
        onDone: () => setStoryLoading(false),
        onError: (msg) => {
          setStoryLoading(false);
          setBriefingError(msg);
        },
      },
      controller.signal,
    );
  }, []);

  const openStoryDetail = (story: WorldStory, tab: StoryDetailTab = 'analysis') => {
    setSelectedStory(story);
    setStoryDetailTab(tab);
    setBriefingError(null);
    if (tab === 'analysis') {
      void runStoryAnalysis(story);
    } else {
      storyAbortRef.current?.abort();
      setStoryAnalysis('');
      setStorySources([]);
      setStoryLoading(false);
    }
  };

  const generateSynthesis = useCallback(async () => {
    if (!user || !snapshot) return;
    setShowSynthesis(true);
    setBriefingLoading(true);
    setBriefingError(null);
    try {
      const openTasksSummary = tasks
        .filter((t) => !t.completed)
        .slice(0, 6)
        .map((t) => `- ${t.title} (${t.priority})`)
        .join('\n');

      const data = await postAIJson<{ briefingMarkdown: string; sources: GroundedSource[] }>(
        '/api/ai/briefing',
        {
          categories: preferredCategories,
          tasksSummary: openTasksSummary,
          dateLabel: todayLabel,
        },
      );

      setSnapshot((prev) =>
        prev ? { ...prev, briefingMarkdown: data.briefingMarkdown, sources: data.sources } : prev,
      );
      try {
        await updateDailySnapshot(user.uid, snapshot.dateKey, {
          briefingMarkdown: data.briefingMarkdown,
          sources: data.sources,
        });
      } catch (persistErr) {
        console.warn('Could not persist daily briefing snapshot:', persistErr);
      }
    } catch (err) {
      setBriefingError(err instanceof Error ? err.message : 'Could not load daily briefing.');
    } finally {
      setBriefingLoading(false);
    }
  }, [user, snapshot, tasks, preferredCategories, todayLabel]);

  const handleChallengeAction = async (action: 'challenge' | 'opposing_views') => {
    if (!user || !snapshot || !challengeAnswer.trim()) return;
    setChallengeLoading(true);
    setChallengeError(null);
    try {
      const res = await postAIJson<{ critique: string }>('/api/ai/challenge', {
        question: snapshot.challengeQuestion,
        userAnswer: challengeAnswer.trim(),
        action,
      });
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              challengeAnswer: challengeAnswer.trim(),
              challengeCritique: res.critique,
            }
          : prev,
      );
      try {
        await updateDailySnapshot(user.uid, snapshot.dateKey, {
          challengeAnswer: challengeAnswer.trim(),
          challengeCritique: res.critique,
        });
      } catch (persistErr) {
        console.warn('Could not persist challenge critique:', persistErr);
      }
    } catch (err) {
      setChallengeError(err instanceof Error ? err.message : 'Unable to evaluate response.');
    } finally {
      setChallengeLoading(false);
    }
  };

  const handleSaveChallengeToVault = async () => {
    if (!snapshot) return;
    const content = [
      `### Daily Intellectual Challenge (${snapshot.dateKey})`,
      `**Question:** ${snapshot.challengeQuestion}`,
      challengeAnswer ? `**My Position:**\n${challengeAnswer}` : '',
      snapshot.challengeCritique ? `**AI Examination:**\n${snapshot.challengeCritique}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await handoffSaveToVault({
      title: `Daily Challenge — ${snapshot.dateKey}`,
      itemType: 'reflection',
      collection: 'Intellectual Challenges',
      tags: ['daily-challenge'],
      content,
      sourceModule: 'dashboard',
      sourceId: snapshot.dateKey,
    });
  };

  const handleSaveStoryOrDiscussionToVault = async (extraDiscussion?: string) => {
    if (!selectedStory) return;
    const content = [
      `**Publisher:** ${selectedStory.publisher} (${selectedStory.publishedAt})`,
      selectedStory.url ? `**Original Link:** ${selectedStory.url}` : '',
      `**Overview:** ${selectedStory.description}`,
      storyAnalysis ? `---\n\n${storyAnalysis}` : '',
      extraDiscussion ? `---\n\n## AI News Discussion\n\n${extraDiscussion}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await handoffSaveToVault({
      title: selectedStory.headline,
      itemType: 'news',
      collection: 'Daily Briefing Stories',
      tags: [selectedStory.category.toLowerCase()],
      content,
      sourceUrl: selectedStory.url,
      sourceModule: 'dashboard',
    });
  };

  const handleSaveNewsDiscussionToVault = async (transcriptMarkdown: string) => {
    const dateKey = snapshot?.dateKey || new Date().toISOString().slice(0, 10);
    await handoffSaveToVault({
      title: `News Discussion — ${dateKey}`,
      itemType: 'news',
      collection: 'News Discussions',
      tags: ['daily-briefing', 'news-discussion'],
      content: transcriptMarkdown,
      sourceModule: 'dashboard',
      sourceId: dateKey,
    });
  };

  const newsDiscussionSummary = useMemo(() => {
    const parts: string[] = [];
    if (snapshot?.briefingMarkdown) {
      parts.push(snapshot.briefingMarkdown.slice(0, 5000));
    }
    if (headlines.length > 0) {
      parts.push(
        'Live Headlines from The Straits Times, Lianhe Zaobao, CNA, Mothership & Reuters:\n' +
          headlines
            .map((h) => `- [${h.publisher} · ${h.category}] ${h.headline}: ${h.description}`)
            .join('\n'),
      );
    }
    return (
      parts.join('\n\n') ||
      `Daily news briefing for ${todayLabel} covering Singapore and world affairs from The Straits Times, Lianhe Zaobao, CNA, Mothership, and Reuters.`
    );
  }, [snapshot?.briefingMarkdown, headlines, todayLabel]);

  const openTasks = tasks.filter((t) => !t.completed);

  return (
    <div className="relative min-h-[calc(100vh-4rem)]">
      {/* Full-Dashboard Atmospheric Background */}
      <div className="fixed inset-0 lg:left-64 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
        <img
          src={heroImage}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center scale-[1.02]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0d10]/38 via-[#0b0d10]/65 to-[#0b0d10]/90" />
      </div>

      {/* Foreground Workspace */}
      <div className="relative z-10 max-w-5xl mx-auto space-y-8 pb-16 pt-2">
        {/* Unboxed Scenic Header */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pt-4 pb-2">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-[#d8e0ec] tracking-wide drop-shadow">
              {todayLabel} · Private Workspace
            </p>
            <h1 className="font-editorial text-4xl sm:text-5xl font-medium text-white tracking-tight drop-shadow-sm">
              Welcome back, {profile?.displayName?.split(' ')[0] || 'Thinker'}
            </h1>
            <p className="text-base text-[#dfe6f1] drop-shadow-sm">Think bigger. Understand more.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setActiveModule('focus')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0e1218]/75 hover:bg-[#161c26]/90 backdrop-blur-md border border-white/15 text-xs font-medium text-white cursor-pointer whitespace-nowrap transition-colors"
            >
              <Timer className="w-3.5 h-3.5 text-[#91a7ff]" />
              <span>Start Focus</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModule('research')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0e1218]/75 hover:bg-[#161c26]/90 backdrop-blur-md border border-white/15 text-xs font-medium text-white cursor-pointer whitespace-nowrap transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#91a7ff]" />
              <span>AI Research</span>
            </button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#4c6ef5] hover:bg-[#3b5bdb] text-xs font-medium text-white cursor-pointer whitespace-nowrap shadow-lg shadow-black/25 transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Open NEXUS AI</span>
            </button>
          </div>
        </header>

        {/* Focused Workspace Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Dashboard workspace sections"
            className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#0e1218]/80 backdrop-blur-md border border-white/10"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'briefing'}
              onClick={() => setActiveTab('briefing')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'briefing'
                  ? 'bg-[#222a3a] text-white shadow-sm'
                  : 'text-[#b5bfd0] hover:text-white'
              }`}
            >
              <Newspaper className="w-4 h-4 text-[#91a7ff]" />
              <span>News At a Glance</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'discuss'}
              onClick={() => setActiveTab('discuss')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'discuss'
                  ? 'bg-[#222a3a] text-white shadow-sm'
                  : 'text-[#b5bfd0] hover:text-white'
              }`}
            >
              <MessageSquare className="w-4 h-4 text-[#91a7ff]" />
              <span>Discuss News with AI</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'challenge'}
              onClick={() => setActiveTab('challenge')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'challenge'
                  ? 'bg-[#222a3a] text-white shadow-sm'
                  : 'text-[#b5bfd0] hover:text-white'
              }`}
            >
              <Scale className="w-4 h-4 text-[#91a7ff]" />
              <span>Daily Challenge</span>
            </button>
          </div>
        </div>

        {/* Tab 1: News At a Glance + Click-into Story Details */}
        {activeTab === 'briefing' && (
          <section className="bg-[#0e1218]/84 backdrop-blur-md border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl shadow-black/30">
            {selectedStory ? (
              /* Story Detail View when user clicks into a headline */
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      storyAbortRef.current?.abort();
                      setSelectedStory(null);
                      setStoryAnalysis('');
                      setStorySources([]);
                      setStoryLoading(false);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#161c26] hover:bg-[#1f2735] border border-white/15 text-xs font-medium text-[#e2e7f0] cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Headlines</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {storyLoading && (
                      <button
                        type="button"
                        onClick={() => storyAbortRef.current?.abort()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2d1c23] border border-[#5f3542] text-xs text-[#f3a6ad] cursor-pointer"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSaveStoryOrDiscussionToVault()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#161c26] hover:bg-[#202836] border border-white/15 text-xs font-medium text-white cursor-pointer"
                    >
                      <BookMarked className="w-3.5 h-3.5 text-[#91a7ff]" />
                      <span>Save to Vault</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handoffToResearch(selectedStory.headline)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#161c26] hover:bg-[#202836] border border-white/15 text-xs font-medium text-[#d6dce8] cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#91a7ff]" />
                      <span>Deep Research</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3 max-w-3xl">
                  <p className="text-xs font-medium text-[#9aa4b6]">
                    {selectedStory.publisher} · {selectedStory.category} · {selectedStory.publishedAt}
                  </p>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-white leading-snug">
                    {selectedStory.headline}
                  </h2>
                  {selectedStory.description && (
                    <p className="text-[15.5px] text-[#d2d8e4] leading-relaxed">{selectedStory.description}</p>
                  )}
                  {selectedStory.url && (
                    <a
                      href={selectedStory.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-[#8da4ff] hover:text-[#b2c2ff]"
                    >
                      <span>Read Full Article on {selectedStory.publisher}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#0b0e14] border border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setStoryDetailTab('analysis');
                      if (!storyAnalysis && !storyLoading) {
                        void runStoryAnalysis(selectedStory);
                      }
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      storyDetailTab === 'analysis' ? 'bg-[#222a3a] text-white' : 'text-[#9aa4b6] hover:text-white'
                    }`}
                  >
                    <FileText className="w-4 h-4 text-[#91a7ff]" />
                    <span>Full Details &amp; AI Analysis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoryDetailTab('discuss')}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      storyDetailTab === 'discuss' ? 'bg-[#222a3a] text-white' : 'text-[#9aa4b6] hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4 text-[#91a7ff]" />
                    <span>Discuss This Story with AI</span>
                  </button>
                </div>

                {storyDetailTab === 'analysis' ? (
                  <div className="space-y-6 pt-1">
                    {storyAnalysis ? (
                      <MarkdownView content={storyAnalysis} />
                    ) : (
                      <p className="text-base text-[#a6b0c2] py-6">
                        Expanding full background, key stakeholders, and downstream implications...
                      </p>
                    )}

                    {storySources.length > 0 && (
                      <div className="pt-4 border-t border-white/10 space-y-2.5">
                        <p className="text-xs font-medium text-[#9aa4b6]">Corroborating Coverage</p>
                        <div className="flex flex-wrap gap-x-5 gap-y-2">
                          {storySources.map((s, idx) => (
                            <a
                              key={idx}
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
                  <NewsDiscussionPanel
                    headline={selectedStory.headline}
                    publisher={selectedStory.publisher}
                    summary={
                      storyAnalysis
                        ? `${selectedStory.description}\n\nBackground Analysis:\n${storyAnalysis.slice(0, 5000)}`
                        : selectedStory.description
                    }
                    url={selectedStory.url}
                    onSaveToVault={(transcript) => handleSaveStoryOrDiscussionToVault(transcript)}
                    onSendToDebate={(topic) => handoffToDebate(topic)}
                  />
                )}
              </div>
            ) : (
              /* Scannable At-a-Glance Headlines Feed */
              <>
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                  <div>
                    <h2 className="font-editorial text-2xl font-medium text-white">Today&apos;s News at a Glance</h2>
                    <p className="text-sm text-[#a6b0c2] mt-1">
                      The Straits Times · Lianhe Zaobao · CNA · Mothership · Reuters — Click any headline for details
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!snapshot?.briefingMarkdown && !briefingLoading) {
                          void generateSynthesis();
                        } else {
                          setShowSynthesis((v) => !v);
                        }
                      }}
                      disabled={briefingLoading || !snapshot}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1a2232] hover:bg-[#232d42] border border-[#32405c] text-xs font-medium text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#91a7ff]" />
                      <span>
                        {briefingLoading
                          ? 'Synthesising...'
                          : showSynthesis
                            ? 'Hide AI Synthesis'
                            : snapshot?.briefingMarkdown
                              ? 'View AI Synthesis'
                              : 'Executive AI Synthesis'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadHeadlines(true)}
                      disabled={headlinesLoading}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#161c26] hover:bg-[#202836] border border-white/15 text-xs font-medium text-[#e2e7f0] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${headlinesLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh News</span>
                    </button>
                  </div>
                </div>

                {(headlinesError || briefingError) && (
                  <div className="p-4 rounded-xl bg-[#291518]/90 border border-[#5a262c] text-sm text-[#f2a2aa]">
                    {headlinesError || briefingError}
                  </div>
                )}

                {/* Optional Executive AI Synthesis Drawer */}
                {showSynthesis && (
                  <div className="p-6 rounded-xl bg-[#0b0e14]/90 border border-[#2c364d] space-y-4">
                    <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                      <p className="text-sm font-medium text-[#dce2ec]">
                        Executive Daily Synthesis · Straits Times, Lianhe Zaobao, CNA, Mothership &amp; Reuters
                      </p>
                      <button
                        type="button"
                        onClick={() => void generateSynthesis()}
                        disabled={briefingLoading}
                        className="text-xs text-[#8da4ff] hover:text-white cursor-pointer"
                      >
                        {briefingLoading ? 'Refreshing...' : 'Regenerate'}
                      </button>
                    </div>
                    {briefingLoading && !snapshot?.briefingMarkdown ? (
                      <p className="text-sm text-[#a6b0c2] py-4">
                        Synthesising top developments across your priorities...
                      </p>
                    ) : snapshot?.briefingMarkdown ? (
                      <MarkdownView content={snapshot.briefingMarkdown} />
                    ) : null}
                  </div>
                )}

                {/* Scannable Headline Cards */}
                {headlinesLoading && headlines.length === 0 ? (
                  <div className="py-12 text-center text-base text-[#b8c1d0]">
                    Loading latest headlines from Straits Times, Lianhe Zaobao, CNA, Mothership &amp; Reuters...
                  </div>
                ) : headlines.length === 0 ? (
                  <div className="py-10 space-y-3">
                    <p className="text-base text-[#c5ccd8]">No headlines loaded yet.</p>
                    <button
                      type="button"
                      onClick={() => void loadHeadlines(true)}
                      className="px-4 py-2 rounded-xl bg-[#4c6ef5] text-white text-sm font-medium cursor-pointer"
                    >
                      Load Headlines
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {headlines.map((story, idx) => (
                      <article
                        key={idx}
                        role="button"
                        tabIndex={0}
                        onClick={() => openStoryDetail(story, 'analysis')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openStoryDetail(story, 'analysis');
                          }
                        }}
                        className="group p-5 rounded-xl bg-[#0b0f15]/75 hover:bg-[#141a25]/95 border border-white/[0.08] hover:border-[#3d4d70] transition-colors cursor-pointer flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-[#95a0b3]">
                            {story.publisher} · {story.category} · {story.publishedAt}
                          </p>
                          <h3 className="font-editorial text-lg font-medium text-white group-hover:text-[#dce5ff] leading-snug">
                            {story.headline}
                          </h3>
                          <p className="text-sm text-[#b3bccb] leading-relaxed line-clamp-2">{story.description}</p>
                        </div>

                        <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8da4ff] group-hover:text-[#b2c2ff]">
                            <span>Read details</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openStoryDetail(story, 'discuss');
                              }}
                              className="inline-flex items-center gap-1 text-xs text-[#cfd6e3] hover:text-white cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3 text-[#8da4ff]" />
                              <span>Discuss</span>
                            </button>
                            {story.url && (
                              <a
                                href={story.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-xs text-[#8b95a7] hover:text-white"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-5 text-sm">
                  <button
                    type="button"
                    onClick={() => setActiveTab('discuss')}
                    className="inline-flex items-center gap-2 text-[#91a7ff] hover:text-white font-medium cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Discuss All Today&apos;s News with AI</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModule('world')}
                    className="inline-flex items-center gap-2 text-[#c2cbd9] hover:text-white cursor-pointer"
                  >
                    <Globe className="w-4 h-4 text-[#91a7ff]" />
                    <span>Open Full World Intelligence Feed</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {/* Tab 2: Discuss Today's News with AI */}
        {activeTab === 'discuss' && (
          <section className="bg-[#0e1218]/84 backdrop-blur-md border border-white/10 rounded-2xl p-6 sm:p-8 space-y-5 shadow-2xl shadow-black/30">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h2 className="font-editorial text-2xl font-medium text-white">Discuss Today&apos;s News with AI</h2>
                <p className="text-sm text-[#a6b0c2] mt-1">
                  Grounded in live reporting from The Straits Times, Lianhe Zaobao, CNA, Mothership &amp; Reuters
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('briefing')}
                className="px-3.5 py-2 rounded-lg bg-[#161c26] hover:bg-[#202836] border border-white/15 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
              >
                Browse Headlines
              </button>
            </div>

            <NewsDiscussionPanel
              headline={`Daily News Briefing — ${todayLabel}`}
              publisher="Straits Times, Lianhe Zaobao, CNA, Mothership & Reuters"
              summary={newsDiscussionSummary}
              starterPrompts={[
                'Which headline today has the biggest long-term impact?',
                'What are the key Singapore and regional takeaways from today’s news?',
                'Give me the strongest counterarguments or overlooked angles in today’s news.',
                'Connect today’s technology and global developments to venture opportunities.',
              ]}
              onSaveToVault={handleSaveNewsDiscussionToVault}
              onSendToDebate={(topicText) => handoffToDebate(topicText)}
            />
          </section>
        )}

        {/* Tab 3: Daily Intellectual Challenge */}
        {activeTab === 'challenge' && (
          <section className="bg-[#0e1218]/84 backdrop-blur-md border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl shadow-black/30">
            <div className="border-b border-white/10 pb-4">
              <h2 className="font-editorial text-2xl font-medium text-white">Daily Intellectual Challenge</h2>
              <p className="text-sm text-[#a6b0c2] mt-1">
                Examine a foundational question and test your reasoning without distraction
              </p>
            </div>

            <p className="font-editorial text-xl sm:text-2xl text-[#f5f7fb] leading-relaxed max-w-3xl">
              {snapshot?.challengeQuestion || 'Loading today’s question...'}
            </p>

            <textarea
              value={challengeAnswer}
              onChange={(e) => setChallengeAnswer(e.target.value)}
              rows={5}
              placeholder="Articulate your position and supporting reasoning..."
              className="w-full rounded-xl bg-[#0b0e14]/90 border border-white/15 p-4 text-[15.5px] leading-relaxed text-white placeholder-[#727c8f] focus:outline-none focus:border-[#4c6ef5]"
            />

            {challengeError && (
              <div className="p-4 rounded-xl bg-[#291518]/90 border border-[#5a262c] text-sm text-[#f2a2aa]">
                {challengeError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!challengeAnswer.trim() || challengeLoading || !snapshot}
                onClick={() => void handleChallengeAction('challenge')}
                className="px-4 py-2.5 rounded-xl bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white text-sm font-medium cursor-pointer whitespace-nowrap"
              >
                {challengeLoading ? 'Analysing...' : 'Challenge My Answer'}
              </button>
              <button
                type="button"
                disabled={!challengeAnswer.trim() || challengeLoading || !snapshot}
                onClick={() => void handleChallengeAction('opposing_views')}
                className="px-4 py-2.5 rounded-xl bg-[#1a2232] hover:bg-[#232d42] border border-[#2f3b52] disabled:opacity-40 text-sm font-medium text-[#e2e7f0] cursor-pointer whitespace-nowrap"
              >
                Opposing Viewpoints
              </button>
              <button
                type="button"
                disabled={!snapshot}
                onClick={() => snapshot && handoffToDebate(snapshot.challengeQuestion)}
                className="px-3.5 py-2.5 rounded-xl text-sm text-[#b7c1d1] hover:text-white cursor-pointer whitespace-nowrap"
              >
                Move to Debate Arena
              </button>
            </div>

            {snapshot?.challengeCritique && (
              <div className="pt-5 border-t border-white/10 space-y-4">
                <MarkdownView content={snapshot.challengeCritique} />
                <button
                  type="button"
                  onClick={() => void handleSaveChallengeToVault()}
                  className="inline-flex items-center gap-2 text-sm text-[#8da4ff] hover:text-[#b2c2ff] cursor-pointer"
                >
                  <BookMarked className="w-4 h-4" />
                  <span>Save Discussion to Knowledge Vault</span>
                </button>
              </div>
            )}
          </section>
        )}

        {/* Quick Access & Personal Activity */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {/* Tasks */}
          <div className="bg-[#0e1218]/78 backdrop-blur-md border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Priority Tasks</h3>
              <button
                type="button"
                onClick={() => setActiveModule('focus')}
                className="text-xs text-[#8da4ff] hover:underline cursor-pointer"
              >
                Open Focus
              </button>
            </div>
            {openTasks.length === 0 ? (
              <p className="text-sm text-[#9aa4b6]">No open tasks yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {openTasks.slice(0, 4).map((t) => (
                  <li key={t.id} className="text-sm text-[#dce2ec] flex items-center justify-between gap-2">
                    <span className="truncate">{t.title}</span>
                    <span className="text-xs text-[#8b95a7] shrink-0">{t.priority}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Recent Research */}
          <div className="bg-[#0e1218]/78 backdrop-blur-md border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Recent Research</h3>
              <button
                type="button"
                onClick={() => setActiveModule('research')}
                className="text-xs text-[#8da4ff] hover:underline cursor-pointer"
              >
                Investigate
              </button>
            </div>
            {recentResearch.length === 0 ? (
              <p className="text-sm text-[#9aa4b6]">No saved reports yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {recentResearch.map((r) => (
                  <li key={r.id} className="text-sm text-[#dce2ec] truncate">
                    {r.query}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Studio & Debates */}
          <div className="bg-[#0e1218]/78 backdrop-blur-md border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Studio &amp; Debates</h3>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveModule('entrepreneur')}
                  className="text-xs text-[#8da4ff] hover:text-white cursor-pointer"
                  title="Entrepreneur Studio"
                >
                  <Lightbulb className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveModule('debate')}
                  className="text-xs text-[#8da4ff] hover:text-white cursor-pointer"
                  title="Debate Arena"
                >
                  <Scale className="w-4 h-4" />
                </button>
              </div>
            </div>
            {projects.length === 0 && recentDebates.length === 0 ? (
              <p className="text-sm text-[#9aa4b6]">Start a venture idea or debate.</p>
            ) : (
              <ul className="space-y-2.5">
                {projects.slice(0, 2).map((p) => (
                  <li key={p.id} className="text-sm text-[#dce2ec] flex items-center justify-between gap-2">
                    <span className="truncate">{p.title}</span>
                    <span className="text-xs text-[#8b95a7] shrink-0">{p.stage}</span>
                  </li>
                ))}
                {recentDebates.slice(0, 2).map((d) => (
                  <li key={d.id} className="text-sm text-[#c5ccd8] truncate">
                    Debate: {d.topic}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Knowledge Vault */}
          <div className="bg-[#0e1218]/78 backdrop-blur-md border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Knowledge Vault</h3>
              <button
                type="button"
                onClick={() => setActiveModule('vault')}
                className="text-xs text-[#8da4ff] hover:underline cursor-pointer"
              >
                View All
              </button>
            </div>
            {vaultItems.length === 0 ? (
              <p className="text-sm text-[#9aa4b6]">Save research, debates, and notes.</p>
            ) : (
              <ul className="space-y-2.5">
                {vaultItems.slice(0, 4).map((v) => (
                  <li key={v.id} className="text-sm text-[#dce2ec] flex items-center justify-between gap-2">
                    <span className="truncate">{v.title}</span>
                    <span className="text-xs text-[#8b95a7] shrink-0">{v.itemType}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
