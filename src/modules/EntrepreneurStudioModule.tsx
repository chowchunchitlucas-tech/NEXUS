import { BookMarked, CheckSquare, ExternalLink, Lightbulb, Plus, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { streamAISSE } from '../services/aiClient';
import {
  createEntrepreneurProject,
  deleteEntrepreneurProject,
  listEntrepreneurProjects,
  updateEntrepreneurProject,
} from '../services/firestoreService';
import type { EntrepreneurProject, GroundedSource } from '../types/nexus';

type StudioTab =
  | 'overview'
  | 'explore'
  | 'problem_discovery'
  | 'market_research'
  | 'business_model'
  | 'evaluate'
  | 'challenger';

const STUDIO_TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'overview', label: 'Project Dossier' },
  { id: 'explore', label: 'Idea Explorer' },
  { id: 'problem_discovery', label: 'Problem Discovery' },
  { id: 'market_research', label: 'Market Research' },
  { id: 'business_model', label: 'Business Model' },
  { id: 'evaluate', label: 'Idea Evaluation' },
  { id: 'challenger', label: 'AI Challenger' },
];

export function EntrepreneurStudioModule() {
  const { user } = useAuth();
  const {
    pendingHandoff,
    clearPendingHandoff,
    setActiveContextSummary,
    handoffSaveToVault,
    handoffCreateTask,
    notify,
  } = useNexus();

  const [projects, setProjects] = useState<EntrepreneurProject[]>([]);
  const [activeProject, setActiveProject] = useState<EntrepreneurProject | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('overview');

  const [newTitle, setNewTitle] = useState('');
  const [newProblem, setNewProblem] = useState('');

  const [customPrompt, setCustomPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamOutput, setStreamOutput] = useState('');
  const [streamSources, setStreamSources] = useState<GroundedSource[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const loadProjects = async (selectId?: string) => {
    if (!user) return;
    const list = await listEntrepreneurProjects(user.uid);
    setProjects(list);
    if (selectId) {
      const found = list.find((p) => p.id === selectId);
      if (found) setActiveProject(found);
    } else if (!activeProject && list.length > 0) {
      setActiveProject(list[0]);
    }
  };

  useEffect(() => {
    void loadProjects(pendingHandoff.selectedProjectId);
    if (pendingHandoff.selectedProjectId) clearPendingHandoff();
  }, [user, pendingHandoff.selectedProjectId, clearPendingHandoff]);

  useEffect(() => {
    setActiveContextSummary(
      activeProject
        ? `Module: Entrepreneur Studio\nActive Project: ${activeProject.title} (${activeProject.stage})\nProblem: ${activeProject.problemStatement || 'Unspecified'}\nTarget Customer: ${activeProject.targetCustomer || 'Unspecified'}`
        : 'Module: Entrepreneur Studio — Venture design and adversarial validation.',
    );
  }, [activeProject, setActiveContextSummary]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTitle.trim()) return;
    const id = await createEntrepreneurProject(user.uid, {
      title: newTitle.trim(),
      problemStatement: newProblem.trim(),
    });
    setNewTitle('');
    setNewProblem('');
    await loadProjects(id);
  };

  const saveDossierFields = async () => {
    if (!user || !activeProject) return;
    await updateEntrepreneurProject(user.uid, activeProject.id, {
      title: activeProject.title,
      stage: activeProject.stage,
      problemStatement: activeProject.problemStatement,
      targetCustomer: activeProject.targetCustomer,
      assumptions: activeProject.assumptions,
      nextSteps: activeProject.nextSteps,
    });
    notify('Project dossier saved.', 'success');
    await loadProjects(activeProject.id);
  };

  const runWorkflow = async (action: Exclude<StudioTab, 'overview'>) => {
    if (!user || !activeProject || streaming) return;
    setStreaming(true);
    setStreamOutput('');
    setStreamSources([]);
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    let sources: GroundedSource[] = [];

    await streamAISSE(
      '/api/ai/entrepreneur/analyze',
      {
        action,
        title: activeProject.title,
        problemStatement: activeProject.problemStatement,
        targetCustomer: activeProject.targetCustomer,
        businessModel: activeProject.businessModel,
        assumptions: activeProject.assumptions,
        prompt: customPrompt.trim() || undefined,
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamOutput(accumulated);
        },
        onSources: (s) => {
          sources = s;
          setStreamSources(s);
        },
        onDone: async () => {
          setStreaming(false);
          if (!accumulated.trim()) return;
          const fieldMap: Partial<EntrepreneurProject> = {};
          if (action === 'market_research') {
            fieldMap.marketResearch = accumulated;
            fieldMap.sources = [...(activeProject.sources || []), ...sources].slice(0, 20);
          } else if (action === 'business_model') {
            fieldMap.businessModel = accumulated;
          } else if (action === 'evaluate') {
            fieldMap.evaluation = accumulated;
          } else if (action === 'challenger') {
            fieldMap.challengerCritique = accumulated;
          } else {
            fieldMap.problemStatement =
              (activeProject.problemStatement ? activeProject.problemStatement + '\n\n' : '') + accumulated.slice(0, 3500);
          }
          await updateEntrepreneurProject(user.uid, activeProject.id, fieldMap);
          setActiveProject((prev) => (prev ? { ...prev, ...fieldMap } : prev));
          setStreamOutput('');
          setCustomPrompt('');
        },
        onError: (msg) => {
          setStreaming(false);
          notify(msg, 'error');
        },
      },
      controller.signal,
    );
  };

  const getTabStoredContent = (tab: Exclude<StudioTab, 'overview'>): string => {
    if (!activeProject) return '';
    if (tab === 'market_research') return activeProject.marketResearch || '';
    if (tab === 'business_model') return activeProject.businessModel || '';
    if (tab === 'evaluate') return activeProject.evaluation || '';
    if (tab === 'challenger') return activeProject.challengerCritique || '';
    return activeProject.problemStatement || '';
  };

  const handleSaveProjectToVault = async () => {
    if (!activeProject) return;
    const content = [
      `# ${activeProject.title} (${activeProject.stage})`,
      activeProject.problemStatement ? `## Problem Discovery\n${activeProject.problemStatement}` : '',
      activeProject.targetCustomer ? `## Target Customer\n${activeProject.targetCustomer}` : '',
      activeProject.marketResearch ? `## Market Research\n${activeProject.marketResearch}` : '',
      activeProject.businessModel ? `## Business Model\n${activeProject.businessModel}` : '',
      activeProject.evaluation ? `## Idea Evaluation\n${activeProject.evaluation}` : '',
      activeProject.challengerCritique ? `## AI Challenger Critique\n${activeProject.challengerCritique}` : '',
      activeProject.nextSteps ? `## Next Steps\n${activeProject.nextSteps}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    await handoffSaveToVault({
      title: `Venture: ${activeProject.title}`,
      itemType: 'business_idea',
      collection: 'Entrepreneur Studio',
      tags: [activeProject.stage],
      content,
      sourceModule: 'entrepreneur',
      sourceId: activeProject.id,
    });
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <section className="relative rounded-xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.entrepreneurPeaks}
          alt="High-altitude mountain peaks"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/75 to-[#0b0d10]/45" />
        <div className="relative z-10 max-w-2xl space-y-1.5">
          <h1 className="font-editorial text-3xl font-medium text-white">Entrepreneur Studio</h1>
          <p className="text-sm text-[#b9c2d1]">
            Stress-test customer problems, market reality, business models, and hidden assumptions before building.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Private Venture Projects */}
        <aside className="lg:col-span-4 space-y-4">
          <form
            onSubmit={(e) => void handleCreateProject(e)}
            className="bg-[#12151b] border border-[#212733] rounded-xl p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold text-white">New Venture Idea</h2>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Idea or project name..."
              required
              className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <textarea
              value={newProblem}
              onChange={(e) => setNewProblem(e.target.value)}
              rows={2}
              placeholder="Core customer problem or hypothesis..."
              className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Private Project</span>
            </button>
          </form>

          <div className="bg-[#12151b] border border-[#212733] rounded-xl p-4 space-y-2">
            <h3 className="text-xs font-semibold text-[#8b95a7] uppercase tracking-wider px-1">Your Projects</h3>
            {projects.length === 0 ? (
              <p className="text-xs text-[#7c8596] px-1 py-3">Create your first venture project above.</p>
            ) : (
              <div className="space-y-1">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs ${
                      activeProject?.id === p.id ? 'bg-[#1d2433] text-white' : 'text-[#aeb7c4] hover:bg-[#171c25]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveProject(p)}
                      className="flex-1 text-left truncate cursor-pointer"
                    >
                      <span className="font-medium block truncate">{p.title}</span>
                      <span className="text-[11px] text-[#7c8596] capitalize">{p.stage}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        await deleteEntrepreneurProject(user.uid, p.id);
                        if (activeProject?.id === p.id) setActiveProject(null);
                        await loadProjects();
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

        {/* Right column: Active Venture Workspace */}
        <section className="lg:col-span-8 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-5 min-h-[520px]">
          {!activeProject ? (
            <div className="py-20 text-center space-y-2">
              <Lightbulb className="w-7 h-7 text-[#6d7687] mx-auto" />
              <p className="text-sm text-[#aeb7c4]">Select or create a project to begin structured validation.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1d222c] pb-4">
                <div>
                  <h2 className="font-editorial text-2xl font-medium text-white">{activeProject.title}</h2>
                  <p className="text-xs text-[#808a9c] mt-0.5 capitalize">Stage: {activeProject.stage}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveProjectToVault()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs text-white cursor-pointer"
                  >
                    <BookMarked className="w-3.5 h-3.5 text-[#748ffc]" />
                    <span>Save Dossier</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handoffCreateTask(
                        `Validate next step: ${activeProject.title}`,
                        'Entrepreneurship',
                        activeProject.id,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs text-[#cfd5df] cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-[#748ffc]" />
                    <span>Add Focus Task</span>
                  </button>
                </div>
              </div>

              {/* Workflow Tabs */}
              <div className="flex flex-wrap gap-1 p-1 bg-[#161a22] rounded-lg border border-[#222834]">
                {STUDIO_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === t.id ? 'bg-[#252d3d] text-white' : 'text-[#8c95a6] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {activeTab === 'overview' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-medium text-[#9aa3b2]">Venture Stage</label>
                      <select
                        value={activeProject.stage}
                        onChange={(e) =>
                          setActiveProject({
                            ...activeProject,
                            stage: e.target.value as EntrepreneurProject['stage'],
                          })
                        }
                        className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
                      >
                        <option value="exploring">Exploring</option>
                        <option value="validating">Validating</option>
                        <option value="building">Building</option>
                        <option value="paused">Paused</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-[#9aa3b2]">Target Customer</label>
                      <input
                        type="text"
                        value={activeProject.targetCustomer || ''}
                        onChange={(e) => setActiveProject({ ...activeProject, targetCustomer: e.target.value })}
                        placeholder="Who specifically experiences this problem?"
                        className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-[#9aa3b2]">Problem Statement</label>
                    <textarea
                      rows={4}
                      value={activeProject.problemStatement || ''}
                      onChange={(e) => setActiveProject({ ...activeProject, problemStatement: e.target.value })}
                      className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] p-3 text-sm text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-medium text-[#9aa3b2]">Key Assumptions to Test</label>
                      <textarea
                        rows={4}
                        value={activeProject.assumptions || ''}
                        onChange={(e) => setActiveProject({ ...activeProject, assumptions: e.target.value })}
                        placeholder="List unverified beliefs..."
                        className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] p-3 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-[#9aa3b2]">Concrete Next Steps</label>
                      <textarea
                        rows={4}
                        value={activeProject.nextSteps || ''}
                        onChange={(e) => setActiveProject({ ...activeProject, nextSteps: e.target.value })}
                        placeholder="Customer interviews, prototype checks..."
                        className="mt-1 w-full rounded-lg bg-[#0d1015] border border-[#242a36] p-3 text-sm text-white"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void saveDossierFields()}
                    className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium cursor-pointer"
                  >
                    Save Project Dossier
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={customPrompt}
                      onChange={(e) => setCustomPrompt(e.target.value)}
                      placeholder="Optional specific angle, competitor, or objection to examine..."
                      className="flex-1 rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white placeholder-[#687182]"
                    />
                    {streaming ? (
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="px-4 py-2 rounded-lg bg-[#2d1c23] border border-[#5f3542] text-xs font-medium text-[#f3a6ad] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void runWorkflow(activeTab)}
                        className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Run {STUDIO_TABS.find((t) => t.id === activeTab)?.label}
                      </button>
                    )}
                  </div>

                  {streaming ? (
                    <MarkdownView content={streamOutput} />
                  ) : getTabStoredContent(activeTab) ? (
                    <MarkdownView content={getTabStoredContent(activeTab)} />
                  ) : (
                    <p className="text-sm text-[#8a94a6] py-8">
                      Run this analysis to generate candid, non-sycophantic feedback saved directly to your project.
                    </p>
                  )}

                  {activeTab === 'market_research' &&
                    (streaming ? streamSources : activeProject.sources || []).length > 0 && (
                      <div className="pt-4 border-t border-[#1d222c] space-y-2">
                        <p className="text-xs font-medium text-[#8b95a7]">Market Research Sources</p>
                        <div className="flex flex-wrap gap-3">
                          {(streaming ? streamSources : activeProject.sources || []).map((s, i) => (
                            <a
                              key={i}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-[#748ffc] hover:underline"
                            >
                              <span className="truncate max-w-[220px]">{s.title || s.publisher}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
