import { CheckCircle2, Circle, Edit3, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus, type TimerMode } from '../context/NexusContext';
import {
  createTask,
  deleteTask,
  listFocusSessions,
  subscribeTasks,
  updateTask,
} from '../services/firestoreService';
import type { FocusSession, FocusTask } from '../types/nexus';

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FocusModule() {
  const { user, profile, updateProfileSettings } = useAuth();
  const {
    timerMode,
    secondsLeft,
    isTimerRunning,
    linkedTaskId,
    setLinkedTask,
    selectTimerMode,
    startOrResumeTimer,
    pauseTimer,
    resetTimer,
    focusSessionVersion,
    setActiveContextSummary,
  } = useNexus();

  const [tasks, setTasks] = useState<FocusTask[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('Deep Work');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [filterStatus, setFilterStatus] = useState<'open' | 'completed' | 'all'>('open');

  const [customFocus, setCustomFocus] = useState(profile?.pomodoroFocusMins || 25);
  const [customShort, setCustomShort] = useState(profile?.pomodoroShortBreakMins || 5);
  const [customLong, setCustomLong] = useState(profile?.pomodoroLongBreakMins || 15);
  const [savingCycles, setSavingCycles] = useState(false);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeTasks(user.uid, setTasks);
    return unsub;
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void listFocusSessions(user.uid).then(setSessions);
  }, [user, focusSessionVersion]);

  useEffect(() => {
    const open = tasks.filter((t) => !t.completed).slice(0, 6).map((t) => `${t.title} [${t.priority}]`);
    setActiveContextSummary(
      `Module: Focus — Timer: ${timerMode} (${formatClock(secondsLeft)}, running=${isTimerRunning}). Open tasks: ${open.join('; ') || 'None'}`,
    );
  }, [tasks, timerMode, secondsLeft, isTimerRunning, setActiveContextSummary]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !taskTitle.trim()) return;
    await createTask(user.uid, {
      title: taskTitle.trim(),
      category: taskCategory.trim() || 'General',
      priority: taskPriority,
      dueDate: taskDueDate,
    });
    setTaskTitle('');
    setTaskDueDate('');
  };

  const saveEditTask = async (id: string) => {
    if (!user || !editTitle.trim()) return;
    await updateTask(user.uid, id, { title: editTitle.trim() });
    setEditingTaskId(null);
    setEditTitle('');
  };

  const handleSaveCyclePreferences = async () => {
    setSavingCycles(true);
    try {
      await updateProfileSettings({
        pomodoroFocusMins: customFocus,
        pomodoroShortBreakMins: customShort,
        pomodoroLongBreakMins: customLong,
      });
      if (!isTimerRunning) {
        const nextMins =
          timerMode === 'focus' ? customFocus : timerMode === 'short_break' ? customShort : customLong;
        resetTimer(nextMins);
      }
    } finally {
      setSavingCycles(false);
    }
  };

  const visibleTasks = tasks.filter((t) => {
    if (filterStatus === 'open') return !t.completed;
    if (filterStatus === 'completed') return t.completed;
    return true;
  });

  const focusSessionsOnly = sessions.filter((s) => s.mode === 'focus');
  const totalFocusMinutes = focusSessionsOnly.reduce((sum, s) => sum + s.durationMinutes, 0);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Calm Scenic Pomodoro Hero */}
      <section className="relative rounded-xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.focusLake}
          alt="Calm misty mountain lake"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0b0d10]/92 via-[#0b0d10]/78 to-[#0b0d10]/65" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-4">
            <div className="flex items-center gap-1 p-1 bg-[#12161e]/90 rounded-lg border border-[#262e3d] w-fit">
              {(
                [
                  { id: 'focus', label: `Focus (${customFocus}m)` },
                  { id: 'short_break', label: `Short Break (${customShort}m)` },
                  { id: 'long_break', label: `Long Break (${customLong}m)` },
                ] as Array<{ id: TimerMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    selectTimerMode(
                      m.id,
                      m.id === 'focus' ? customFocus : m.id === 'short_break' ? customShort : customLong,
                    )
                  }
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    timerMode === m.id ? 'bg-[#252d3d] text-white' : 'text-[#9aa3b2] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="font-mono text-6xl sm:text-7xl font-medium tracking-tight text-white tabular-nums">
              {formatClock(secondsLeft)}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {isTimerRunning ? (
                <button
                  type="button"
                  onClick={pauseTimer}
                  className="px-5 py-2.5 rounded-lg bg-[#252d3d] hover:bg-[#313b50] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Pause className="w-4 h-4" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startOrResumeTimer}
                  className="px-5 py-2.5 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Start / Resume</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => resetTimer()}
                className="px-4 py-2.5 rounded-lg bg-[#151922]/90 hover:bg-[#1e2430] border border-[#2a3140] text-sm text-[#cfd5df] inline-flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="bg-[#11151c]/90 backdrop-blur-sm border border-[#252c39] rounded-xl p-5 space-y-4 w-full lg:w-80">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#9aa3b2]">Associated Task (Optional)</label>
              <select
                value={linkedTaskId}
                onChange={(e) => {
                  const chosen = tasks.find((t) => t.id === e.target.value);
                  setLinkedTask(chosen?.id || '', chosen?.title || '');
                }}
                className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#4c6ef5]"
              >
                <option value="">No linked task</option>
                {tasks
                  .filter((t) => !t.completed)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1e2430]">
              <div>
                <label className="text-[11px] text-[#808a9c]">Focus (m)</label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={customFocus}
                  onChange={(e) => setCustomFocus(Number(e.target.value) || 25)}
                  className="mt-1 w-full rounded bg-[#0d1015] border border-[#242a36] px-2 py-1 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#808a9c]">Short (m)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={customShort}
                  onChange={(e) => setCustomShort(Number(e.target.value) || 5)}
                  className="mt-1 w-full rounded bg-[#0d1015] border border-[#242a36] px-2 py-1 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#808a9c]">Long (m)</label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={customLong}
                  onChange={(e) => setCustomLong(Number(e.target.value) || 15)}
                  className="mt-1 w-full rounded bg-[#0d1015] border border-[#242a36] px-2 py-1 text-xs font-mono text-white"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveCyclePreferences()}
              disabled={savingCycles}
              className="w-full py-1.5 rounded-lg bg-[#1b212d] hover:bg-[#232b3b] border border-[#2c3446] text-xs font-medium text-[#d4dae4] cursor-pointer"
            >
              {savingCycles ? 'Saving...' : 'Save Cycle Preferences'}
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Tasks */}
        <section className="lg:col-span-7 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-editorial text-xl font-medium text-white">Task Workspace</h2>
            <div className="flex items-center gap-1 p-1 bg-[#161a22] rounded-lg border border-[#232936]">
              {(['open', 'completed', 'all'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setFilterStatus(status)}
                  className={`px-2.5 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                    filterStatus === status ? 'bg-[#252d3d] text-white' : 'text-[#8c95a6] hover:text-white'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void handleAddTask(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New task..."
              className="sm:col-span-5 rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
            <input
              type="text"
              value={taskCategory}
              onChange={(e) => setTaskCategory(e.target.value)}
              placeholder="Category"
              className="sm:col-span-2 rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-2 text-xs text-white"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
              className="sm:col-span-2 rounded-lg bg-[#0d1015] border border-[#242a36] px-2 py-2 text-xs text-white"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <input
              type="date"
              value={taskDueDate}
              onChange={(e) => setTaskDueDate(e.target.value)}
              className="sm:col-span-2 rounded-lg bg-[#0d1015] border border-[#242a36] px-2 py-2 text-xs text-[#cfd5df]"
            />
            <button
              type="submit"
              disabled={!taskTitle.trim()}
              aria-label="Add task"
              className="sm:col-span-1 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white flex items-center justify-center py-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>

          {visibleTasks.length === 0 ? (
            <p className="text-sm text-[#7c8596] py-6 text-center">No tasks matching this filter.</p>
          ) : (
            <div className="divide-y divide-[#1b2029]">
              {visibleTasks.map((task) => (
                <div key={task.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => user && void updateTask(user.uid, task.id, { completed: !task.completed })}
                      className="mt-0.5 text-[#748ffc] hover:text-[#91a7ff] cursor-pointer shrink-0"
                    >
                      {task.completed ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4 text-[#6d7687]" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      {editingTaskId === task.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="flex-1 bg-[#0d1015] border border-[#354057] rounded px-2 py-1 text-sm text-white"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void saveEditTask(task.id)}
                            className="text-xs text-[#748ffc] cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <p className={`text-sm truncate ${task.completed ? 'line-through text-[#6f7889]' : 'text-[#eceef2]'}`}>
                          {task.title}
                        </p>
                      )}
                      <p className="text-xs text-[#7c8596] mt-0.5">
                        {task.category} · {task.priority}
                        {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTaskId(task.id);
                        setEditTitle(task.title);
                      }}
                      className="p-1.5 text-[#757f90] hover:text-white cursor-pointer"
                      title="Edit"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => user && void deleteTask(user.uid, task.id)}
                      className="p-1.5 text-[#757f90] hover:text-[#f08c8c] cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Focus History & Stats */}
        <section className="lg:col-span-5 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4">
          <h2 className="font-editorial text-xl font-medium text-white">Focus Log</h2>
          <div className="grid grid-cols-2 gap-3 pb-3 border-b border-[#1b2029]">
            <div className="p-3.5 rounded-lg bg-[#0e1116] border border-[#1d222c]">
              <p className="text-xs text-[#808a9c]">Completed Sessions</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums mt-1">
                {focusSessionsOnly.length}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0e1116] border border-[#1d222c]">
              <p className="text-xs text-[#808a9c]">Focused Minutes</p>
              <p className="font-mono text-2xl font-medium text-white tabular-nums mt-1">
                {totalFocusMinutes}m
              </p>
            </div>
          </div>

          {sessions.length === 0 ? (
            <p className="text-xs text-[#7c8596] py-4">
              Completed Pomodoro blocks are recorded here automatically. The timer continues running accurately when you
              navigate across modules.
            </p>
          ) : (
            <div className="divide-y divide-[#1b2029] max-h-80 overflow-y-auto">
              {sessions.slice(0, 15).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-[#dce1ea] truncate">
                      {s.taskTitle ? s.taskTitle : s.mode === 'focus' ? 'Unlinked Focus Block' : 'Break'}
                    </p>
                    <p className="text-[#757f90]">{s.mode.replace('_', ' ')}</p>
                  </div>
                  <span className="font-mono text-[#aeb7c4] tabular-nums shrink-0">{s.durationMinutes}m</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
