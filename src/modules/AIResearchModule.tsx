import { BookMarked, Compass, ExternalLink, Lightbulb, Scale, Search, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { streamAISSE } from '../services/aiClient';
import {
  deleteResearchReport,
  listResearchReports,
  saveResearchReport,
  updateResearchReport,
} from '../services/firestoreService';
import type { GroundedSource, ResearchReport } from '../types/nexus';

export function AIResearchModule() {
  const { user } = useAuth();
  const {
    pendingHandoff,
    clearPendingHandoff,
    setActiveContextSummary,
    handoffSaveToVault,
    handoffToDebate,
    handoffToEntrepreneur,
  } = useNexus();

  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [activeReport, setActiveReport] = useState<ResearchReport | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [followUpInput, setFollowUpInput] = useState('');
  const [depth, setDepth] = useState<'standard' | 'deep'>('standard');

  const [streaming, setStreaming] = useState(false);
  const [streamContent, setStreamContent] = useState('');
  const [streamSources, setStreamSources] = useState<GroundedSource[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadReports = async () => {
    if (!user) return;
    const list = await listResearchReports(user.uid);
    setReports(list);
    if (!activeReport && list.length > 0) {
      setActiveReport(list[0]);
    }
  };

  useEffect(() => {
    void loadReports();
  }, [user]);

  useEffect(() => {
    if (pendingHandoff.researchQuery) {
      setQueryInput(pendingHandoff.researchQuery);
      clearPendingHandoff();
    }
  }, [pendingHandoff.researchQuery, clearPendingHandoff]);

  useEffect(() => {
    setActiveContextSummary(
      activeReport
        ? `Module: AI Research\nActive Query: ${activeReport.query}\nSummary Excerpt: ${activeReport.fullReport.slice(0, 1200)}`
        : 'Module: AI Research — Ready for grounded multi-source investigation.',
    );
  }, [activeReport, setActiveContextSummary]);

  const runResearch = async (topic: string, followUp?: string) => {
    if (!user || !topic.trim() || streaming) return;
    setErrorMsg(null);
    setStreaming(true);
    setStreamContent('');
    setStreamSources([]);

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    let collectedSources: GroundedSource[] = [];

    await streamAISSE(
      '/api/ai/research/stream',
      {
        query: topic.trim(),
        followUpQuestion: followUp?.trim() || undefined,
        previousSummary: followUp && activeReport ? activeReport.fullReport.slice(0, 6000) : undefined,
        depth,
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamContent(accumulated);
        },
        onSources: (sources) => {
          collectedSources = sources;
          setStreamSources(sources);
        },
        onDone: async () => {
          setStreaming(false);
          if (!accumulated.trim()) return;
          if (followUp && activeReport) {
            const combinedReport = `${activeReport.fullReport}\n\n---\n\n### Follow-up: ${followUp.trim()}\n\n${accumulated}`;
            const mergedSources = [...activeReport.sources, ...collectedSources].slice(0, 20);
            await updateResearchReport(user.uid, activeReport.id, {
              fullReport: combinedReport,
              sources: mergedSources,
            });
            setActiveReport({ ...activeReport, fullReport: combinedReport, sources: mergedSources });
            setFollowUpInput('');
          } else {
            const id = await saveResearchReport(user.uid, {
              query: topic.trim(),
              executiveSummary: accumulated.slice(0, 1800),
              fullReport: accumulated,
              sources: collectedSources,
            });
            const created: ResearchReport = {
              id,
              ownerId: user.uid,
              query: topic.trim(),
              executiveSummary: accumulated.slice(0, 1800),
              fullReport: accumulated,
              sources: collectedSources,
              savedToVault: false,
            };
            setActiveReport(created);
          }
          setStreamContent('');
          await loadReports();
        },
        onError: (msg) => {
          setStreaming(false);
          setErrorMsg(msg);
        },
      },
      controller.signal,
    );
  };

  const handleSaveToVault = async (report: ResearchReport) => {
    if (!user) return;
    await handoffSaveToVault({
      title: `Research: ${report.query}`,
      itemType: 'research',
      collection: 'Research Reports',
      tags: ['ai-research'],
      content:
        report.fullReport +
        (report.sources.length > 0
          ? '\n\n### Sources\n' + report.sources.map((s) => `- [${s.title}](${s.url}) (${s.publisher})`).join('\n')
          : ''),
      sourceModule: 'research',
      sourceId: report.id,
    });
    await updateResearchReport(user.uid, report.id, { savedToVault: true });
    setActiveReport((prev) => (prev && prev.id === report.id ? { ...prev, savedToVault: true } : prev));
  };

  const displayReport = streaming ? streamContent : activeReport?.fullReport || '';
  const displaySources = streaming ? streamSources : activeReport?.sources || [];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <section className="relative rounded-xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.worldHorizon}
          alt="Ocean horizon at twilight"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/80 to-[#0b0d10]/50" />

        <div className="relative z-10 space-y-4 max-w-3xl">
          <div className="space-y-1">
            <h1 className="font-editorial text-3xl font-medium text-white">AI Research</h1>
            <p className="text-sm text-[#aeb7c4]">
              Source-grounded investigation separating verified findings, opposing perspectives, and open uncertainties.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runResearch(queryInput);
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#757f90] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Enter a complex topic, question, or hypothesis to investigate..."
                className="w-full rounded-lg bg-[#0d1015]/95 border border-[#293140] pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#6d7687] focus:outline-none focus:border-[#4c6ef5]"
              />
            </div>
            <select
              value={depth}
              onChange={(e) => setDepth(e.target.value as 'standard' | 'deep')}
              className="rounded-lg bg-[#0d1015]/95 border border-[#293140] px-3 py-2.5 text-xs text-[#dce1ea]"
            >
              <option value="standard">Standard Synthesis</option>
              <option value="deep">Deep Reasoning</option>
            </select>
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-2.5 rounded-lg bg-[#2d1c23] border border-[#5f3542] text-xs font-medium text-[#f3a6ad] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!queryInput.trim()}
                className="px-5 py-2.5 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                <span>Investigate</span>
              </button>
            )}
          </form>
        </div>
      </section>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-[#291518] border border-[#5a262c] text-xs text-[#f2a2aa]">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Saved Research History */}
        <aside className="lg:col-span-4 bg-[#12151b] border border-[#212733] rounded-xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white px-1">Research Archive</h2>
          {reports.length === 0 ? (
            <p className="text-xs text-[#7c8596] px-1 py-4">Investigations you run are saved privately here.</p>
          ) : (
            <div className="space-y-1 max-h-[540px] overflow-y-auto">
              {reports.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs transition-colors ${
                    activeReport?.id === r.id ? 'bg-[#1c2330] text-white' : 'text-[#aeb7c4] hover:bg-[#171c25]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveReport(r)}
                    className="flex-1 text-left truncate cursor-pointer"
                  >
                    {r.query}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!user) return;
                      await deleteResearchReport(user.uid, r.id);
                      if (activeReport?.id === r.id) setActiveReport(null);
                      await loadReports();
                    }}
                    className="p-1 text-[#757f90] hover:text-[#f08c8c] cursor-pointer shrink-0"
                    title="Delete report"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Active Report Workspace */}
        <section className="lg:col-span-8 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-5 min-h-[420px]">
          {!displayReport && !streaming ? (
            <div className="py-16 text-center space-y-2">
              <Compass className="w-7 h-7 text-[#6d7687] mx-auto" />
              <p className="text-sm text-[#aeb7c4]">Enter a research question above to generate a structured briefing.</p>
              <p className="text-xs text-[#7c8596]">
                Every report links directly to grounded web sources without fabricated citations.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1d222c] pb-4">
                <h2 className="font-editorial text-xl font-medium text-white">
                  {streaming ? queryInput : activeReport?.query}
                </h2>
                {activeReport && !streaming && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveToVault(activeReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#e2e7f0] cursor-pointer"
                    >
                      <BookMarked className="w-3.5 h-3.5 text-[#748ffc]" />
                      <span>{activeReport.savedToVault ? 'Saved in Vault' : 'Save to Vault'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handoffToDebate(activeReport.query)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs text-[#cfd5df] cursor-pointer"
                    >
                      <Scale className="w-3.5 h-3.5 text-[#748ffc]" />
                      <span>Debate Topic</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handoffToEntrepreneur(activeReport.query, activeReport.executiveSummary)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs text-[#cfd5df] cursor-pointer"
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-[#748ffc]" />
                      <span>Explore Venture</span>
                    </button>
                  </div>
                )}
              </div>

              <MarkdownView content={displayReport} />

              {displaySources.length > 0 && (
                <div className="pt-4 border-t border-[#1d222c] space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#9aa3b2] uppercase tracking-wider">
                    Verified Web Sources
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {displaySources.map((src, idx) => (
                      <a
                        key={idx}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-lg bg-[#0d1015] border border-[#1f2531] hover:border-[#344057] flex items-start justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#dce1ea] truncate">{src.title}</p>
                          <p className="text-[11px] text-[#7c8596] truncate">
                            {src.publisher}
                            {src.publishedAt ? ` · ${src.publishedAt}` : ''}
                          </p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-[#748ffc] shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {activeReport && !streaming && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runResearch(activeReport.query, followUpInput);
                  }}
                  className="pt-4 border-t border-[#1d222c] flex gap-2"
                >
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    placeholder="Ask a follow-up question to deepen this report..."
                    className="flex-1 rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
                  />
                  <button
                    type="submit"
                    disabled={!followUpInput.trim()}
                    className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                  >
                    Follow Up
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
