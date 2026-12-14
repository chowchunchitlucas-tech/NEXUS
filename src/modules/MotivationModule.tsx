import { BookMarked, CheckCircle2, Circle, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { createGoal, deleteGoal, listGoals, updateGoal } from '../services/firestoreService';
import type { MotivationGoal } from '../types/nexus';

const REFLECTION_PROMPTS = [
  'What is one difficult task you have been avoiding, and why?',
  'What assumption are you making today without direct evidence?',
  'What could you accomplish if you focused exclusively on one priority today?',
  'What did you learn this week that genuinely changed your thinking?',
  'Where are you confusing motion with measurable progress?',
];

export function MotivationModule() {
  const { user } = useAuth();
  const { setActiveContextSummary, handoffSaveToVault, setAssistantOpen } = useNexus();

  const [goals, setGoals] = useState<MotivationGoal[]>([]);
  const [title, setTitle] = useState('');
  const [horizon, setHorizon] = useState<'daily' | 'weekly' | 'objective'>('daily');
  const [reflection, setReflection] = useState('');
  const [promptIdx, setPromptIdx] = useState(() => new Date().getDate() % REFLECTION_PROMPTS.length);
  const [standaloneReflection, setStandaloneReflection] = useState('');

  useEffect(() => {
    setActiveContextSummary(
      `Module: Motivation — Goals & Reflections. Active objectives: ${goals
        .filter((g) => !g.completed)
        .slice(0, 5)
        .map((g) => g.title)
        .join('; ') || 'None'}`,
    );
  }, [goals, setActiveContextSummary]);

  const loadGoals = async () => {
    if (!user) return;
    const list = await listGoals(user.uid);
    setGoals(list);
  };

  useEffect(() => {
    void loadGoals();
  }, [user]);

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim()) return;
    await createGoal(user.uid, {
      title: title.trim(),
      horizon,
      reflection: reflection.trim(),
    });
    setTitle('');
    setReflection('');
    await loadGoals();
  };

  const handleSaveReflectionToVault = async (goal?: MotivationGoal) => {
    if (goal) {
      await handoffSaveToVault({
        title: `Goal Reflection — ${goal.title}`,
        itemType: 'reflection',
        collection: 'Reflections',
        tags: [goal.horizon, 'motivation'],
        content: `**Objective (${goal.horizon}):** ${goal.title}\n\n**Reflection:**\n${goal.reflection || 'Completed objective.'}`,
        sourceModule: 'motivation',
        sourceId: goal.id,
      });
      if (user) {
        await updateGoal(user.uid, goal.id, { savedToVault: true });
        await loadGoals();
      }
    } else if (standaloneReflection.trim()) {
      const activePrompt = REFLECTION_PROMPTS[promptIdx];
      await handoffSaveToVault({
        title: `Reflection — ${new Date().toISOString().slice(0, 10)}`,
        itemType: 'reflection',
        collection: 'Reflections',
        tags: ['daily-reflection'],
        content: `**Prompt:** ${activePrompt}\n\n**Reflection:**\n${standaloneReflection.trim()}`,
        sourceModule: 'motivation',
      });
      setStandaloneReflection('');
    }
  };

  const completedCount = goals.filter((g) => g.completed).length;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <header className="border-b border-[#1d222b] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-3xl font-medium text-white">Motivation &amp; Direction</h1>
          <p className="text-sm text-[#95a0b2] mt-1">
            Practical objectives, disciplined execution, and honest reflection — without empty slogans.
          </p>
        </div>
        <div className="text-xs text-[#9aa3b2] font-mono tabular-nums">
          {completedCount} / {goals.length} completed
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Daily Prompt & Reflection */}
        <section className="lg:col-span-5 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-editorial text-lg font-medium text-white">Examination Prompt</h2>
            <button
              type="button"
              onClick={() => setPromptIdx((i) => (i + 1) % REFLECTION_PROMPTS.length)}
              className="text-xs text-[#748ffc] hover:underline cursor-pointer"
            >
              Next Prompt
            </button>
          </div>
          <p className="font-editorial text-base text-[#eef1f6] leading-relaxed">
            {REFLECTION_PROMPTS[promptIdx]}
          </p>
          <textarea
            value={standaloneReflection}
            onChange={(e) => setStandaloneReflection(e.target.value)}
            rows={5}
            placeholder="Write an unfiltered reflection..."
            className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] p-3 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!standaloneReflection.trim()}
              onClick={() => void handleSaveReflectionToVault()}
              className="px-3.5 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookMarked className="w-3.5 h-3.5" />
              <span>Save to Vault</span>
            </button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#d4dae4] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#748ffc]" />
              <span>Discuss with AI</span>
            </button>
          </div>
        </section>

        {/* Goals & Objectives */}
        <section className="lg:col-span-7 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-5">
          <h2 className="font-editorial text-lg font-medium text-white">Personal Objectives</h2>

          <form onSubmit={(e) => void handleAddGoal(e)} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Define a concrete goal or milestone..."
                required
                className="flex-1 rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
              />
              <select
                value={horizon}
                onChange={(e) => setHorizon(e.target.value as 'daily' | 'weekly' | 'objective')}
                className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="objective">Core Objective</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Goal</span>
              </button>
            </div>
            <input
              type="text"
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="Why does this matter? (optional note)"
              className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-1.5 text-xs text-[#cfd5df] placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
          </form>

          {goals.length === 0 ? (
            <p className="text-sm text-[#7c8596] py-6 text-center">No goals recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#1b2029]">
              {goals.map((g) => (
                <div key={g.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        await updateGoal(user.uid, g.id, { completed: !g.completed });
                        await loadGoals();
                      }}
                      className="mt-0.5 text-[#748ffc] cursor-pointer shrink-0"
                    >
                      {g.completed ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4 text-[#6d7687]" />}
                    </button>
                    <div className="min-w-0">
                      <p className={`text-sm font-medium ${g.completed ? 'line-through text-[#6f7889]' : 'text-white'}`}>
                        {g.title}
                      </p>
                      <p className="text-xs text-[#7c8596] mt-0.5 capitalize">{g.horizon}</p>
                      {g.reflection && <p className="text-xs text-[#aeb7c4] mt-1">{g.reflection}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSaveReflectionToVault(g)}
                      title="Save to Knowledge Vault"
                      className="p-1.5 text-[#748ffc] hover:text-[#91a7ff] cursor-pointer"
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        await deleteGoal(user.uid, g.id);
                        setGoals((prev) => prev.filter((item) => item.id !== g.id));
                      }}
                      title="Delete"
                      className="p-1.5 text-[#757f90] hover:text-[#f08c8c] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
