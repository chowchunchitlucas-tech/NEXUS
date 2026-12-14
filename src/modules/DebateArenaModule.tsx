import { BookMarked, Plus, Scale, Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { postAIJson, streamAISSE } from '../services/aiClient';
import { createDebate, deleteDebate, listDebates, updateDebate } from '../services/firestoreService';
import type { DebateSession } from '../types/nexus';

interface DebateTurn {
  speaker: 'User' | 'NEXUS';
  text: string;
}

function parseTranscript(raw?: string): DebateTurn[] {
  if (!raw?.trim()) return [];
  const blocks = raw.split('\n\n---\n\n');
  return blocks
    .map((block) => {
      if (block.startsWith('**User:**\n')) {
        return { speaker: 'User' as const, text: block.replace('**User:**\n', '') };
      }
      if (block.startsWith('**NEXUS:**\n')) {
        return { speaker: 'NEXUS' as const, text: block.replace('**NEXUS:**\n', '') };
      }
      return { speaker: 'NEXUS' as const, text: block };
    })
    .filter((t) => t.text.trim().length > 0);
}

function serializeTranscript(turns: DebateTurn[]): string {
  return turns.map((t) => `**${t.speaker}:**\n${t.text}`).join('\n\n---\n\n');
}

export function DebateArenaModule() {
  const { user } = useAuth();
  const { pendingHandoff, clearPendingHandoff, setActiveContextSummary, handoffSaveToVault, notify } = useNexus();

  const [debates, setDebates] = useState<DebateSession[]>([]);
  const [activeDebate, setActiveDebate] = useState<DebateSession | null>(null);

  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<DebateSession['mode']>('debate_ai');
  const [userPosition, setUserPosition] = useState('In favour');
  const [aiPosition, setAiPosition] = useState('Opposed');
  const [difficulty, setDifficulty] = useState<DebateSession['difficulty']>('rigorous');
  const [style, setStyle] = useState<DebateSession['style']>('analytical');

  const [argumentInput, setArgumentInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [hideSidebar, setHideSidebar] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadDebates = async (selectId?: string) => {
    if (!user) return;
    const list = await listDebates(user.uid);
    setDebates(list);
    if (selectId) {
      const found = list.find((d) => d.id === selectId);
      if (found) setActiveDebate(found);
    } else if (!activeDebate && list.length > 0) {
      setActiveDebate(list[0]);
    }
  };

  useEffect(() => {
    void loadDebates();
  }, [user]);

  useEffect(() => {
    if (pendingHandoff.debateTopic) {
      setTopic(pendingHandoff.debateTopic);
      setHideSidebar(false);
      clearPendingHandoff();
    }
  }, [pendingHandoff.debateTopic, clearPendingHandoff]);

  useEffect(() => {
    setActiveContextSummary(
      activeDebate
        ? `Module: Debate Arena\nTopic: ${activeDebate.topic}\nMode: ${activeDebate.mode} | Status: ${activeDebate.status}\nRecent Transcript:\n${(activeDebate.transcript || '').slice(-1500)}`
        : 'Module: Debate Arena — Intellectual Gym for rigorous argument testing.',
    );
  }, [activeDebate, setActiveContextSummary]);

  const handleStartDebate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !topic.trim()) return;
    const id = await createDebate(user.uid, {
      topic: topic.trim(),
      mode,
      userPosition: userPosition.trim(),
      aiPosition: aiPosition.trim(),
      difficulty,
      style,
    });
    setTopic('');
    await loadDebates(id);
  };

  const turns = parseTranscript(activeDebate?.transcript);

  const handleSubmitTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeDebate || !argumentInput.trim() || streaming || activeDebate.status === 'reviewed') return;

    const userText = argumentInput.trim();
    setArgumentInput('');

    const nextTurns: DebateTurn[] = [...turns, { speaker: 'User', text: userText }];
    const interimTranscript = serializeTranscript(nextTurns);
    setActiveDebate({ ...activeDebate, transcript: interimTranscript });

    setStreaming(true);
    setStreamDraft('');
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    await streamAISSE(
      '/api/ai/debate/stream',
      {
        topic: activeDebate.topic,
        mode: activeDebate.mode,
        userPosition: activeDebate.userPosition,
        aiPosition: activeDebate.aiPosition,
        difficulty: activeDebate.difficulty,
        style: activeDebate.style,
        message: userText,
        history: turns.map((t) => ({ role: t.speaker === 'User' ? 'user' : 'assistant', content: t.text })),
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamDraft(accumulated);
        },
        onDone: async () => {
          setStreaming(false);
          setStreamDraft('');
          if (!accumulated.trim()) return;
          const finalTurns: DebateTurn[] = [...nextTurns, { speaker: 'NEXUS', text: accumulated.trim() }];
          const finalTranscript = serializeTranscript(finalTurns);
          await updateDebate(user.uid, activeDebate.id, { transcript: finalTranscript });
          setActiveDebate((prev) => (prev ? { ...prev, transcript: finalTranscript } : prev));
        },
        onError: (msg) => {
          setStreaming(false);
          setStreamDraft('');
          notify(msg, 'error');
        },
      },
      controller.signal,
    );
  };

  const handleGenerateReview = async () => {
    if (!user || !activeDebate || !activeDebate.transcript?.trim() || reviewing) return;
    setReviewing(true);
    try {
      const res = await postAIJson<{ review: string }>('/api/ai/debate/review', {
        topic: activeDebate.topic,
        mode: activeDebate.mode,
        transcript: activeDebate.transcript,
      });
      await updateDebate(user.uid, activeDebate.id, {
        review: res.review,
        status: 'reviewed',
      });
      setActiveDebate((prev) => (prev ? { ...prev, review: res.review, status: 'reviewed' } : prev));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to review debate.', 'error');
    } finally {
      setReviewing(false);
    }
  };

  const handleSaveDebateToVault = async () => {
    if (!user || !activeDebate) return;
    const content = [
      `# Debate: ${activeDebate.topic}`,
      `**Mode:** ${activeDebate.mode} · **Style:** ${activeDebate.style} · **Difficulty:** ${activeDebate.difficulty}`,
      activeDebate.transcript ? `## Transcript\n\n${activeDebate.transcript}` : '',
      activeDebate.review ? `## Neutral Adjudication & Review\n\n${activeDebate.review}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await handoffSaveToVault({
      title: `Debate: ${activeDebate.topic}`,
      itemType: 'debate',
      collection: 'Debate Archive',
      tags: [activeDebate.mode, activeDebate.style],
      content,
      sourceModule: 'debate',
      sourceId: activeDebate.id,
    });
    await updateDebate(user.uid, activeDebate.id, { savedToVault: true });
    setActiveDebate((prev) => (prev ? { ...prev, savedToVault: true } : prev));
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <section className="relative rounded-2xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.debateLibrary}
          alt="Quiet intellectual study room"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/80 to-[#0b0d10]/45" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-1.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-white">Debate Arena — Intellectual Gym</h1>
            <p className="text-sm sm:text-base text-[#b9c2d1]">
              Sharpen reasoning across four modes: adversarial debate, balanced exploration, Socratic questioning, and
              critical analysis.
            </p>
          </div>
          {activeDebate && (
            <button
              type="button"
              onClick={() => setHideSidebar((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#161b24]/90 hover:bg-[#1e2532] border border-[#2d3544] text-xs font-medium text-white cursor-pointer whitespace-nowrap"
            >
              {hideSidebar ? 'Show Setup & History' : 'Focus Chamber'}
            </button>
          )}
        </div>
      </section>

      <div className={`grid grid-cols-1 ${hideSidebar ? '' : 'lg:grid-cols-12'} gap-6 items-start`}>
        {/* Left: Configure & History */}
        {!hideSidebar && (
          <aside className="lg:col-span-4 space-y-4">
            <form
              onSubmit={(e) => void handleStartDebate(e)}
              className="bg-[#12151b] border border-[#212733] rounded-2xl p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold text-white">Configure New Session</h2>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Proposition or question..."
                required
                className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2.5 text-sm text-white placeholder-[#687182]"
              />

              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as DebateSession['mode'])}
                className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
              >
                <option value="debate_ai">Mode A: Debate the AI</option>
                <option value="both_sides">Mode B: Explore Both Sides</option>
                <option value="socratic">Mode C: Socratic Challenge</option>
                <option value="critical_thinking">Mode D: Critical Thinking</option>
              </select>

              {mode === 'debate_ai' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={userPosition}
                    onChange={(e) => setUserPosition(e.target.value)}
                    placeholder="Your stance"
                    className="rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={aiPosition}
                    onChange={(e) => setAiPosition(e.target.value)}
                    placeholder="AI stance"
                    className="rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-2 text-xs text-white"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DebateSession['difficulty'])}
                  className="rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-2 text-xs text-white"
                >
                  <option value="measured">Measured</option>
                  <option value="rigorous">Rigorous</option>
                  <option value="adversarial">Adversarial</option>
                </select>
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value as DebateSession['style'])}
                  className="rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-2 text-xs text-white"
                >
                  <option value="analytical">Analytical</option>
                  <option value="philosophical">Philosophical</option>
                  <option value="policy">Policy</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Open Debate Chamber</span>
              </button>
            </form>

            <div className="bg-[#12151b] border border-[#212733] rounded-2xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-[#8b95a7] tracking-wide px-1">Debate History</h3>
              {debates.length === 0 ? (
                <p className="text-xs text-[#7c8596] px-1 py-3">Your debate sessions will appear here.</p>
              ) : (
                <div className="space-y-1 max-h-72 overflow-y-auto">
                  {debates.map((d) => (
                    <div
                      key={d.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs ${
                        activeDebate?.id === d.id ? 'bg-[#1d2433] text-white' : 'text-[#aeb7c4] hover:bg-[#171c25]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveDebate(d)}
                        className="flex-1 text-left truncate cursor-pointer"
                      >
                        <span className="block truncate font-medium">{d.topic}</span>
                        <span className="text-[11px] text-[#7c8596]">
                          {d.mode} · {d.status}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          await deleteDebate(user.uid, d.id);
                          if (activeDebate?.id === d.id) setActiveDebate(null);
                          await loadDebates();
                        }}
                        className="p-1 text-[#757f90] hover:text-[#f08c8c] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Right: Active Chamber */}
        <section
          className={`${
            hideSidebar ? 'max-w-4xl mx-auto w-full' : 'lg:col-span-8'
          } bg-[#12151b] border border-[#212733] rounded-2xl p-6 sm:p-8 space-y-6 min-h-[540px] flex flex-col`}
        >
          {!activeDebate ? (
            <div className="py-20 text-center space-y-2 my-auto">
              <Scale className="w-7 h-7 text-[#6d7687] mx-auto" />
              <p className="text-base text-[#aeb7c4]">Create or choose a debate session to enter the chamber.</p>
            </div>
          ) : (
            <>
              <div className="border-b border-[#1d222c] pb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#808a9c]">
                    {activeDebate.mode} · {activeDebate.difficulty} · {activeDebate.style}
                  </p>
                  <h2 className="font-editorial text-2xl font-medium text-white mt-0.5">{activeDebate.topic}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeDebate.status !== 'reviewed' && turns.length > 0 && (
                    <button
                      type="button"
                      disabled={reviewing || streaming}
                      onClick={() => void handleGenerateReview()}
                      className="px-3.5 py-2 rounded-lg bg-[#252d3d] hover:bg-[#303a4f] text-xs font-medium text-white cursor-pointer"
                    >
                      {reviewing ? 'Adjudicating...' : 'Conclude & Review'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveDebateToVault()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs text-white cursor-pointer"
                  >
                    <BookMarked className="w-3.5 h-3.5 text-[#748ffc]" />
                    <span>{activeDebate.savedToVault ? 'Saved in Vault' : 'Save to Vault'}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto max-h-[580px] pr-1">
                {turns.length === 0 && !streamDraft && (
                  <p className="text-base text-[#8a94a6] py-6">
                    Present your opening argument, proposition, or request to begin.
                  </p>
                )}

                {turns.map((t, i) => (
                  <div key={i} className={t.speaker === 'User' ? 'flex justify-end' : ''}>
                    {t.speaker === 'User' ? (
                      <div className="max-w-[85%] rounded-xl bg-[#1c2331] border border-[#2a3448] px-5 py-3.5 text-[15px] leading-relaxed text-[#eef1f6] whitespace-pre-wrap">
                        {t.text}
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#0e1116] border border-[#1f2531] px-6 py-4">
                        <MarkdownView content={t.text} />
                      </div>
                    )}
                  </div>
                ))}

                {streamDraft && (
                  <div className="rounded-xl bg-[#0e1116] border border-[#263044] px-6 py-4">
                    <MarkdownView content={streamDraft} />
                  </div>
                )}

                {activeDebate.review && (
                  <div className="mt-4 p-6 rounded-xl bg-[#141923] border border-[#2c3548] space-y-2">
                    <p className="text-xs font-semibold tracking-wide text-[#91a7ff]">
                      Post-Debate Adjudication
                    </p>
                    <MarkdownView content={activeDebate.review} />
                  </div>
                )}
              </div>

              {activeDebate.status !== 'reviewed' ? (
                <form onSubmit={(e) => void handleSubmitTurn(e)} className="pt-3 border-t border-[#1d222c] flex gap-2.5">
                  <textarea
                    rows={2}
                    value={argumentInput}
                    onChange={(e) => setArgumentInput(e.target.value)}
                    placeholder="Present your argument or rebuttal..."
                    className="flex-1 resize-none rounded-xl bg-[#0d1015] border border-[#242a36] px-4 py-3 text-[15px] text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
                  />
                  {streaming ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="px-4 rounded-xl bg-[#2d1c23] border border-[#5f3542] text-[#f3a6ad] cursor-pointer"
                    >
                      <Square className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!argumentInput.trim()}
                      className="px-4 rounded-xl bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </form>
              ) : (
                <p className="text-sm text-[#7c8596] border-t border-[#1d222c] pt-3">
                  This debate has been reviewed and locked. Start a new session to continue sparring.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
