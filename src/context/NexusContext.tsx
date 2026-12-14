import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  createEntrepreneurProject,
  createTask,
  logFocusSession,
  saveToKnowledgeVault,
} from '../services/firestoreService';
import type { ModuleId, MusicCollectionItem, VaultItemType } from '../types/nexus';
import { useAuth } from './AuthContext';

export type TimerMode = 'focus' | 'short_break' | 'long_break';
export type AmbientPresetId = 'none' | 'white_noise' | 'rain' | 'forest_wind' | 'warm_drone';

export const AMBIENT_PRESETS: Array<{ id: Exclude<AmbientPresetId, 'none'>; title: string; subtitle: string }> = [
  { id: 'white_noise', title: 'Soft White Noise', subtitle: 'Balanced broad-spectrum masking sound' },
  { id: 'rain', title: 'Gentle Rain', subtitle: 'Warm filtered rainfall texture' },
  { id: 'forest_wind', title: 'Alpine Wind', subtitle: 'Slow breathing low-pass breeze' },
  { id: 'warm_drone', title: 'Peaceful Harmonic Pad', subtitle: 'Soft 432 Hz ambient chord' },
];

interface TimerStorageState {
  mode: TimerMode;
  isRunning: boolean;
  targetEndAt: number | null;
  remainingMs: number;
  durationMinutes: number;
  linkedTaskId: string;
  linkedTaskTitle: string;
}

interface PendingHandoffPayload {
  researchQuery?: string;
  debateTopic?: string;
  selectedProjectId?: string;
}

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface NexusContextValue {
  activeModule: ModuleId;
  setActiveModule: (mod: ModuleId) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  activeContextSummary: string;
  setActiveContextSummary: (summary: string) => void;
  pendingHandoff: PendingHandoffPayload;
  clearPendingHandoff: () => void;

  // Connection Engine actions
  handoffSaveToVault: (input: {
    title: string;
    itemType: VaultItemType;
    collection?: string;
    tags?: string[];
    content: string;
    sourceUrl?: string;
    sourceModule?: string;
    sourceId?: string;
  }) => Promise<string | null>;
  handoffCreateTask: (title: string, category?: string, sourceRef?: string) => Promise<void>;
  handoffToResearch: (topic: string) => void;
  handoffToDebate: (topic: string) => void;
  handoffToEntrepreneur: (title: string, problem?: string) => Promise<void>;

  // Persistent Focus Timer
  timerMode: TimerMode;
  secondsLeft: number;
  isTimerRunning: boolean;
  timerDurationMinutes: number;
  linkedTaskId: string;
  linkedTaskTitle: string;
  setLinkedTask: (id: string, title: string) => void;
  selectTimerMode: (mode: TimerMode, customMinutes?: number) => void;
  startOrResumeTimer: () => void;
  pauseTimer: () => void;
  resetTimer: (customMinutes?: number) => void;
  focusSessionVersion: number;

  // Persistent Music Bar & Built-in Ambient Audio
  activeMusic: MusicCollectionItem | null;
  setActiveMusic: (item: MusicCollectionItem | null) => void;
  ambientPreset: AmbientPresetId;
  ambientPlaying: boolean;
  ambientVolume: number;
  playAmbient: (preset: Exclude<AmbientPresetId, 'none'>) => void;
  stopAmbient: () => void;
  setAmbientVolume: (vol: number) => void;

  // Toast feedback
  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  toasts: ToastMessage[];
  dismissToast: (id: number) => void;
}

const NexusContext = createContext<NexusContextValue | null>(null);
const TIMER_STORAGE_PREFIX = 'nexus_focus_timer_v1_';

function readTimerStorage(uid: string | undefined, defaultFocusMins: number): TimerStorageState {
  if (!uid) {
    return {
      mode: 'focus',
      isRunning: false,
      targetEndAt: null,
      remainingMs: defaultFocusMins * 60 * 1000,
      durationMinutes: defaultFocusMins,
      linkedTaskId: '',
      linkedTaskTitle: '',
    };
  }
  try {
    const raw = localStorage.getItem(`${TIMER_STORAGE_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw) as TimerStorageState;
      if (parsed && typeof parsed.remainingMs === 'number' && typeof parsed.durationMinutes === 'number') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    mode: 'focus',
    isRunning: false,
    targetEndAt: null,
    remainingMs: defaultFocusMins * 60 * 1000,
    durationMinutes: defaultFocusMins,
    linkedTaskId: '',
    linkedTaskTitle: '',
  };
}

export function NexusProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [activeContextSummary, setActiveContextSummary] = useState('');
  const [pendingHandoff, setPendingHandoff] = useState<PendingHandoffPayload>({});
  const [activeMusic, setActiveMusic] = useState<MusicCollectionItem | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [focusSessionVersion, setFocusSessionVersion] = useState(0);

  // Built-in Web Audio Ambient Soundscape Engine
  const [ambientPreset, setAmbientPreset] = useState<AmbientPresetId>('none');
  const [ambientPlaying, setAmbientPlaying] = useState(false);
  const [ambientVolume, setAmbientVolumeState] = useState(0.35);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const activeNodesRef = useRef<Array<{ stop?: () => void; disconnect: () => void }>>([]);

  const defaultFocusMins = profile?.pomodoroFocusMins || 25;
  const defaultShortMins = profile?.pomodoroShortBreakMins || 5;
  const defaultLongMins = profile?.pomodoroLongBreakMins || 15;

  const [timerState, setTimerState] = useState<TimerStorageState>(() =>
    readTimerStorage(user?.uid, defaultFocusMins),
  );
  const completingRef = useRef(false);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const teardownAudioNodes = useCallback(() => {
    for (const node of activeNodesRef.current) {
      try {
        node.stop?.();
      } catch {
        // Ignore already stopped
      }
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected
      }
    }
    activeNodesRef.current = [];
  }, []);

  const stopAmbient = useCallback(() => {
    teardownAudioNodes();
    setAmbientPlaying(false);
    setAmbientPreset('none');
  }, [teardownAudioNodes]);

  const playAmbient = useCallback(
    (preset: Exclude<AmbientPresetId, 'none'>) => {
      teardownAudioNodes();

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        notify('Web Audio is unavailable in this browser.', 'error');
        return;
      }

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const master = ctx.createGain();
      master.gain.value = ambientVolume;
      master.connect(ctx.destination);
      masterGainRef.current = master;
      activeNodesRef.current.push(master);

      if (preset === 'warm_drone') {
        const freqs = [108, 162, 216, 324];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.value = f;
          gain.gain.value = idx === 0 ? 0.18 : 0.08 / idx;
          osc.connect(gain);
          gain.connect(master);
          osc.start();
          activeNodesRef.current.push(osc, gain);
        });
      } else {
        // Generate smooth looping 4-second noise buffer
        const bufferSize = ctx.sampleRate * 4;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          if (preset === 'white_noise') {
            data[i] = white * 0.25;
          } else {
            // Brown/pink warm spectrum for rain and wind
            data[i] = (lastOut + 0.03 * white) / 1.03;
            lastOut = data[i];
            data[i] *= 1.8;
          }
        }

        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;

        const filter = ctx.createBiquadFilter();
        if (preset === 'white_noise') {
          filter.type = 'lowpass';
          filter.frequency.value = 3400;
        } else if (preset === 'rain') {
          filter.type = 'bandpass';
          filter.frequency.value = 950;
          filter.Q.value = 0.6;
        } else {
          // forest_wind with gentle LFO sweep
          filter.type = 'lowpass';
          filter.frequency.value = 420;
          const lfo = ctx.createOscillator();
          const lfoGain = ctx.createGain();
          lfo.frequency.value = 0.14;
          lfoGain.gain.value = 220;
          lfo.connect(lfoGain);
          lfoGain.connect(filter.frequency);
          lfo.start();
          activeNodesRef.current.push(lfo, lfoGain);
        }

        noise.connect(filter);
        filter.connect(master);
        noise.start();
        activeNodesRef.current.push(noise, filter);
      }

      setAmbientPreset(preset);
      setAmbientPlaying(true);
    },
    [ambientVolume, notify, teardownAudioNodes],
  );

  const setAmbientVolume = useCallback((vol: number) => {
    const clamped = Math.min(1, Math.max(0, vol));
    setAmbientVolumeState(clamped);
    if (masterGainRef.current && audioCtxRef.current) {
      masterGainRef.current.gain.setTargetAtTime(clamped, audioCtxRef.current.currentTime, 0.05);
    }
  }, []);

  useEffect(() => {
    return () => {
      teardownAudioNodes();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
      }
    };
  }, [teardownAudioNodes]);

  useEffect(() => {
    setTimerState(readTimerStorage(user?.uid, defaultFocusMins));
  }, [user?.uid, defaultFocusMins]);

  useEffect(() => {
    if (!user?.uid) return;
    try {
      localStorage.setItem(`${TIMER_STORAGE_PREFIX}${user.uid}`, JSON.stringify(timerState));
    } catch {
      // Ignore storage quota errors
    }
  }, [user?.uid, timerState]);

  const completeActiveTimer = useCallback(
    async (completedState: TimerStorageState) => {
      if (completingRef.current || !user?.uid) return;
      completingRef.current = true;
      try {
        await logFocusSession(user.uid, {
          mode: completedState.mode,
          durationMinutes: completedState.durationMinutes,
          taskId: completedState.linkedTaskId,
          taskTitle: completedState.linkedTaskTitle,
        });
        setFocusSessionVersion((v) => v + 1);
        notify(
          completedState.mode === 'focus'
            ? `Focus session (${completedState.durationMinutes}m) completed and logged.`
            : `Break (${completedState.durationMinutes}m) completed.`,
          'success',
        );
      } catch {
        notify('Focus session finished, but failed to save session log.', 'error');
      } finally {
        completingRef.current = false;
      }
    },
    [user?.uid, notify],
  );

  useEffect(() => {
    if (!timerState.isRunning || !timerState.targetEndAt) return;

    const syncClock = () => {
      const now = Date.now();
      const diff = (timerState.targetEndAt ?? now) - now;
      if (diff <= 0) {
        const snapshot = { ...timerState };
        const resetMs = snapshot.durationMinutes * 60 * 1000;
        setTimerState((prev) => ({
          ...prev,
          isRunning: false,
          targetEndAt: null,
          remainingMs: resetMs,
        }));
        void completeActiveTimer(snapshot);
      } else {
        setTimerState((prev) => (prev.isRunning ? { ...prev, remainingMs: diff } : prev));
      }
    };

    syncClock();
    const interval = setInterval(syncClock, 500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [timerState.isRunning, timerState.targetEndAt, completeActiveTimer, timerState]);

  const selectTimerMode = useCallback(
    (mode: TimerMode, customMinutes?: number) => {
      const mins =
        customMinutes ??
        (mode === 'focus' ? defaultFocusMins : mode === 'short_break' ? defaultShortMins : defaultLongMins);
      setTimerState((prev) => ({
        ...prev,
        mode,
        isRunning: false,
        targetEndAt: null,
        durationMinutes: mins,
        remainingMs: mins * 60 * 1000,
      }));
    },
    [defaultFocusMins, defaultShortMins, defaultLongMins],
  );

  const startOrResumeTimer = useCallback(() => {
    setTimerState((prev) => {
      if (prev.isRunning) return prev;
      const ms = prev.remainingMs > 0 ? prev.remainingMs : prev.durationMinutes * 60 * 1000;
      return {
        ...prev,
        isRunning: true,
        remainingMs: ms,
        targetEndAt: Date.now() + ms,
      };
    });
  }, []);

  const pauseTimer = useCallback(() => {
    setTimerState((prev) => {
      if (!prev.isRunning) return prev;
      const remaining = prev.targetEndAt ? Math.max(0, prev.targetEndAt - Date.now()) : prev.remainingMs;
      return {
        ...prev,
        isRunning: false,
        targetEndAt: null,
        remainingMs: remaining,
      };
    });
  }, []);

  const resetTimer = useCallback((customMinutes?: number) => {
    setTimerState((prev) => {
      const mins = customMinutes ?? prev.durationMinutes;
      return {
        ...prev,
        isRunning: false,
        targetEndAt: null,
        durationMinutes: mins,
        remainingMs: mins * 60 * 1000,
      };
    });
  }, []);

  const setLinkedTask = useCallback((id: string, title: string) => {
    setTimerState((prev) => ({ ...prev, linkedTaskId: id, linkedTaskTitle: title }));
  }, []);

  const handoffSaveToVault = useCallback(
    async (input: {
      title: string;
      itemType: VaultItemType;
      collection?: string;
      tags?: string[];
      content: string;
      sourceUrl?: string;
      sourceModule?: string;
      sourceId?: string;
    }) => {
      if (!user) return null;
      const id = await saveToKnowledgeVault(user.uid, input);
      notify(`Saved "${input.title}" to Knowledge Vault.`, 'success');
      return id;
    },
    [user, notify],
  );

  const handoffCreateTask = useCallback(
    async (title: string, category = 'General', sourceRef = '') => {
      if (!user) return;
      await createTask(user.uid, { title, category, priority: 'medium', sourceRef });
      notify(`Task added to Focus: "${title}"`, 'success');
    },
    [user, notify],
  );

  const handoffToResearch = useCallback((topic: string) => {
    setPendingHandoff({ researchQuery: topic });
    setActiveModule('research');
  }, []);

  const handoffToDebate = useCallback((topic: string) => {
    setPendingHandoff({ debateTopic: topic });
    setActiveModule('debate');
  }, []);

  const handoffToEntrepreneur = useCallback(
    async (title: string, problem = '') => {
      if (!user) return;
      const projectId = await createEntrepreneurProject(user.uid, { title, problemStatement: problem });
      setPendingHandoff({ selectedProjectId: projectId });
      setActiveModule('entrepreneur');
      notify(`Created Entrepreneur Studio project: "${title}"`, 'success');
    },
    [user, notify],
  );

  const clearPendingHandoff = useCallback(() => setPendingHandoff({}), []);

  return (
    <NexusContext.Provider
      value={{
        activeModule,
        setActiveModule,
        assistantOpen,
        setAssistantOpen,
        activeContextSummary,
        setActiveContextSummary,
        pendingHandoff,
        clearPendingHandoff,
        handoffSaveToVault,
        handoffCreateTask,
        handoffToResearch,
        handoffToDebate,
        handoffToEntrepreneur,
        timerMode: timerState.mode,
        secondsLeft: Math.ceil(timerState.remainingMs / 1000),
        isTimerRunning: timerState.isRunning,
        timerDurationMinutes: timerState.durationMinutes,
        linkedTaskId: timerState.linkedTaskId,
        linkedTaskTitle: timerState.linkedTaskTitle,
        setLinkedTask,
        selectTimerMode,
        startOrResumeTimer,
        pauseTimer,
        resetTimer,
        focusSessionVersion,
        activeMusic,
        setActiveMusic,
        ambientPreset,
        ambientPlaying,
        ambientVolume,
        playAmbient,
        stopAmbient,
        setAmbientVolume,
        notify,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </NexusContext.Provider>
  );
}

export function useNexus(): NexusContextValue {
  const ctx = useContext(NexusContext);
  if (!ctx) throw new Error('useNexus must be used inside NexusProvider');
  return ctx;
}
