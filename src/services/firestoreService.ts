import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  DAILY_CHALLENGES,
  LIMITS,
  type AssistantConversation,
  type AssistantMessage,
  type DailySnapshot,
  type DebateSession,
  type EntrepreneurProject,
  type FocusSession,
  type FocusTask,
  type GroundedSource,
  type KnowledgeVaultItem,
  type MotivationGoal,
  type MusicCollectionItem,
  type ResearchReport,
  type SearchHistoryItem,
  type UserProfile,
  type VaultItemType,
} from '../types/nexus';

export const LOCAL_GUEST_UID = 'local_guest';

const LOCAL_PREFIX = 'nexus_local_v1_';
const localTaskListeners = new Set<(tasks: FocusTask[]) => void>();

function isLocalUid(uid: string): boolean {
  return uid === LOCAL_GUEST_UID;
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${key}`);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(`${LOCAL_PREFIX}${key}`);
    } else {
      localStorage.setItem(`${LOCAL_PREFIX}${key}`, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function toTimestampNumber(val: unknown): number {
  return typeof val === 'number' ? val : 0;
}

function notifyLocalTasks(): void {
  const tasks = readLocalJson<FocusTask[]>('tasks', []).sort(
    (a, b) => toTimestampNumber(b.createdAt) - toTimestampNumber(a.createdAt),
  );
  for (const listener of localTaskListeners) {
    listener(tasks);
  }
}

function clamp(val: string | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function cleanSources(sources?: GroundedSource[]): GroundedSource[] {
  if (!Array.isArray(sources)) return [];
  return sources
    .filter((s) => s && typeof s.url === 'string' && s.url.startsWith('http'))
    .slice(0, LIMITS.MAX_SOURCES)
    .map((s) => ({
      title: clamp(s.title || s.publisher || 'Source', 300),
      url: clamp(s.url, LIMITS.URL_MAX),
      publisher: clamp(s.publisher || 'Web', 120),
      publishedAt: clamp(s.publishedAt || '', 40),
    }));
}

function cleanTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((t) => clamp(t, LIMITS.TAG_MAX_LEN))
    .filter((t) => t.length > 0)
    .slice(0, LIMITS.MAX_TAGS);
}

export function makeDocId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// --- User Profile ---
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  if (isLocalUid(user.uid)) {
    const existing = readLocalJson<UserProfile | null>('profile', null);
    if (existing) return existing;
    const profile: UserProfile = {
      uid: LOCAL_GUEST_UID,
      displayName: clamp(user.displayName || 'Thinker', LIMITS.DISPLAY_NAME_MAX),
      email: '',
      photoURL: '',
      role: 'member',
      preferredCategories: ['World affairs', 'Technology', 'Science', 'Business', 'Singapore'],
      pomodoroFocusMins: 25,
      pomodoroShortBreakMins: 5,
      pomodoroLongBreakMins: 15,
      searchEnginePreference: 'google',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    writeLocalJson('profile', profile);
    return profile;
  }

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: user.uid,
      displayName: clamp(user.displayName || user.email?.split('@')[0] || 'NEXUS Member', LIMITS.DISPLAY_NAME_MAX),
      email: clamp(user.email || '', 254),
      photoURL: clamp(user.photoURL || '', 512),
      role: 'member',
      preferredCategories: ['World affairs', 'Technology', 'Science', 'Business', 'Singapore'],
      pomodoroFocusMins: 25,
      pomodoroShortBreakMins: 5,
      pomodoroLongBreakMins: 15,
      searchEnginePreference: 'google',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'preferredCategories'
      | 'pomodoroFocusMins'
      | 'pomodoroShortBreakMins'
      | 'pomodoroLongBreakMins'
      | 'searchEnginePreference'
    >
  >,
): Promise<void> {
  if (isLocalUid(uid)) {
    const existing = readLocalJson<UserProfile | null>('profile', null) ?? {
      uid: LOCAL_GUEST_UID,
      displayName: 'Thinker',
      email: '',
      role: 'member' as const,
      preferredCategories: ['World affairs', 'Technology', 'Science', 'Business', 'Singapore'],
      pomodoroFocusMins: 25,
      pomodoroShortBreakMins: 5,
      pomodoroLongBreakMins: 15,
      searchEnginePreference: 'google',
    };
    const next: UserProfile = {
      ...existing,
      ...(updates.displayName !== undefined
        ? { displayName: clamp(updates.displayName, LIMITS.DISPLAY_NAME_MAX) || 'Thinker' }
        : {}),
      ...(updates.preferredCategories !== undefined
        ? { preferredCategories: updates.preferredCategories.slice(0, LIMITS.MAX_CATEGORIES) }
        : {}),
      ...(updates.pomodoroFocusMins !== undefined
        ? { pomodoroFocusMins: Math.min(120, Math.max(5, Math.round(updates.pomodoroFocusMins))) }
        : {}),
      ...(updates.pomodoroShortBreakMins !== undefined
        ? { pomodoroShortBreakMins: Math.min(30, Math.max(1, Math.round(updates.pomodoroShortBreakMins))) }
        : {}),
      ...(updates.pomodoroLongBreakMins !== undefined
        ? { pomodoroLongBreakMins: Math.min(60, Math.max(5, Math.round(updates.pomodoroLongBreakMins))) }
        : {}),
      ...(updates.searchEnginePreference !== undefined
        ? { searchEnginePreference: clamp(updates.searchEnginePreference, 40) }
        : {}),
      updatedAt: Date.now(),
    };
    writeLocalJson('profile', next);
    return;
  }

  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) {
      payload.displayName = clamp(updates.displayName, LIMITS.DISPLAY_NAME_MAX) || 'NEXUS Member';
    }
    if (updates.preferredCategories !== undefined) {
      payload.preferredCategories = updates.preferredCategories.slice(0, LIMITS.MAX_CATEGORIES);
    }
    if (updates.pomodoroFocusMins !== undefined) {
      payload.pomodoroFocusMins = Math.min(120, Math.max(5, Math.round(updates.pomodoroFocusMins)));
    }
    if (updates.pomodoroShortBreakMins !== undefined) {
      payload.pomodoroShortBreakMins = Math.min(30, Math.max(1, Math.round(updates.pomodoroShortBreakMins)));
    }
    if (updates.pomodoroLongBreakMins !== undefined) {
      payload.pomodoroLongBreakMins = Math.min(60, Math.max(5, Math.round(updates.pomodoroLongBreakMins)));
    }
    if (updates.searchEnginePreference !== undefined) {
      payload.searchEnginePreference = clamp(updates.searchEnginePreference, 40);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Tasks ---
export function subscribeTasks(
  uid: string,
  onData: (tasks: FocusTask[]) => void,
): Unsubscribe {
  if (isLocalUid(uid)) {
    localTaskListeners.add(onData);
    const current = readLocalJson<FocusTask[]>('tasks', []).sort(
      (a, b) => toTimestampNumber(b.createdAt) - toTimestampNumber(a.createdAt),
    );
    onData(current);
    return () => {
      localTaskListeners.delete(onData);
    };
  }

  const path = `users/${uid}/tasks`;
  const q = query(
    collection(db, 'users', uid, 'tasks'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FocusTask, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export async function createTask(
  uid: string,
  input: { title: string; category?: string; priority?: 'low' | 'medium' | 'high'; dueDate?: string; sourceRef?: string },
): Promise<string> {
  const id = makeDocId('task');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<FocusTask[]>('tasks', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Untitled Task',
      category: clamp(input.category || 'General', 60) || 'General',
      priority: input.priority || 'medium',
      dueDate: clamp(input.dueDate || '', 32),
      completed: false,
      sourceRef: clamp(input.sourceRef || '', 160),
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('tasks', list.slice(0, 60));
    notifyLocalTasks();
    return id;
  }

  const path = `users/${uid}/tasks/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'tasks', id), {
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Untitled Task',
      category: clamp(input.category || 'General', 60) || 'General',
      priority: input.priority || 'medium',
      dueDate: clamp(input.dueDate || '', 32),
      completed: false,
      sourceRef: clamp(input.sourceRef || '', 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTask(
  uid: string,
  taskId: string,
  updates: Partial<Pick<FocusTask, 'title' | 'category' | 'priority' | 'dueDate' | 'completed'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<FocusTask[]>('tasks', []);
    const next = list.map((t) => {
      if (t.id !== taskId) return t;
      return {
        ...t,
        ...(updates.title !== undefined ? { title: clamp(updates.title, LIMITS.TITLE_MAX) || 'Untitled Task' } : {}),
        ...(updates.category !== undefined ? { category: clamp(updates.category, 60) || 'General' } : {}),
        ...(updates.priority !== undefined ? { priority: updates.priority } : {}),
        ...(updates.dueDate !== undefined ? { dueDate: clamp(updates.dueDate, 32) } : {}),
        ...(updates.completed !== undefined ? { completed: updates.completed } : {}),
        updatedAt: Date.now(),
      };
    });
    writeLocalJson('tasks', next);
    notifyLocalTasks();
    return;
  }

  const path = `users/${uid}/tasks/${taskId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = clamp(updates.title, LIMITS.TITLE_MAX) || 'Untitled Task';
    if (updates.category !== undefined) payload.category = clamp(updates.category, 60) || 'General';
    if (updates.priority !== undefined) payload.priority = updates.priority;
    if (updates.dueDate !== undefined) payload.dueDate = clamp(updates.dueDate, 32);
    if (updates.completed !== undefined) payload.completed = updates.completed;
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTask(uid: string, taskId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<FocusTask[]>('tasks', []);
    writeLocalJson(
      'tasks',
      list.filter((t) => t.id !== taskId),
    );
    notifyLocalTasks();
    return;
  }

  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Focus Sessions ---
export async function listFocusSessions(uid: string): Promise<FocusSession[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<FocusSession[]>('focusSessions', []).slice(0, 40);
  }

  const path = `users/${uid}/focusSessions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'focusSessions'),
      where('ownerId', '==', uid),
      orderBy('completedAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FocusSession, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function logFocusSession(
  uid: string,
  input: { mode: 'focus' | 'short_break' | 'long_break'; durationMinutes: number; taskId?: string; taskTitle?: string },
): Promise<void> {
  const id = makeDocId('focus');
  if (isLocalUid(uid)) {
    const list = readLocalJson<FocusSession[]>('focusSessions', []);
    list.unshift({
      id,
      ownerId: uid,
      mode: input.mode,
      durationMinutes: Math.min(180, Math.max(1, Math.round(input.durationMinutes))),
      taskId: clamp(input.taskId || '', 128),
      taskTitle: clamp(input.taskTitle || '', LIMITS.TITLE_MAX),
      completedAt: Date.now(),
    });
    writeLocalJson('focusSessions', list.slice(0, 40));
    return;
  }

  const path = `users/${uid}/focusSessions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'focusSessions', id), {
      ownerId: uid,
      mode: input.mode,
      durationMinutes: Math.min(180, Math.max(1, Math.round(input.durationMinutes))),
      taskId: clamp(input.taskId || '', 128),
      taskTitle: clamp(input.taskTitle || '', LIMITS.TITLE_MAX),
      completedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Motivation Goals ---
export async function listGoals(uid: string): Promise<MotivationGoal[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<MotivationGoal[]>('goals', []).slice(0, 40);
  }

  const path = `users/${uid}/goals`;
  try {
    const q = query(
      collection(db, 'users', uid, 'goals'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MotivationGoal, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createGoal(
  uid: string,
  input: { title: string; horizon: 'daily' | 'weekly' | 'objective'; reflection?: string },
): Promise<string> {
  const id = makeDocId('goal');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<MotivationGoal[]>('goals', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Goal',
      horizon: input.horizon,
      reflection: clamp(input.reflection || '', LIMITS.SHORT_TEXT_MAX),
      completed: false,
      savedToVault: false,
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('goals', list.slice(0, 40));
    return id;
  }

  const path = `users/${uid}/goals/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'goals', id), {
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Goal',
      horizon: input.horizon,
      reflection: clamp(input.reflection || '', LIMITS.SHORT_TEXT_MAX),
      completed: false,
      savedToVault: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGoal(
  uid: string,
  goalId: string,
  updates: Partial<Pick<MotivationGoal, 'title' | 'horizon' | 'reflection' | 'completed' | 'savedToVault'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<MotivationGoal[]>('goals', []);
    writeLocalJson(
      'goals',
      list.map((g) => {
        if (g.id !== goalId) return g;
        return {
          ...g,
          ...(updates.title !== undefined ? { title: clamp(updates.title, LIMITS.TITLE_MAX) || 'Goal' } : {}),
          ...(updates.horizon !== undefined ? { horizon: updates.horizon } : {}),
          ...(updates.reflection !== undefined
            ? { reflection: clamp(updates.reflection, LIMITS.SHORT_TEXT_MAX) }
            : {}),
          ...(updates.completed !== undefined ? { completed: updates.completed } : {}),
          ...(updates.savedToVault !== undefined ? { savedToVault: updates.savedToVault } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/goals/${goalId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = clamp(updates.title, LIMITS.TITLE_MAX) || 'Goal';
    if (updates.horizon !== undefined) payload.horizon = updates.horizon;
    if (updates.reflection !== undefined) payload.reflection = clamp(updates.reflection, LIMITS.SHORT_TEXT_MAX);
    if (updates.completed !== undefined) payload.completed = updates.completed;
    if (updates.savedToVault !== undefined) payload.savedToVault = updates.savedToVault;
    await updateDoc(doc(db, 'users', uid, 'goals', goalId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGoal(uid: string, goalId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<MotivationGoal[]>('goals', []);
    writeLocalJson(
      'goals',
      list.filter((g) => g.id !== goalId),
    );
    return;
  }

  const path = `users/${uid}/goals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'goals', goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Google Search History ---
export async function listSearchHistory(uid: string): Promise<SearchHistoryItem[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<SearchHistoryItem[]>('searchHistory', []).slice(0, 30);
  }

  const path = `users/${uid}/searchHistory`;
  try {
    const q = query(
      collection(db, 'users', uid, 'searchHistory'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SearchHistoryItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSearchHistory(
  uid: string,
  queryText: string,
  engine: 'google' | 'scholar' | 'news',
): Promise<void> {
  const id = makeDocId('srch');
  if (isLocalUid(uid)) {
    const list = readLocalJson<SearchHistoryItem[]>('searchHistory', []);
    list.unshift({
      id,
      ownerId: uid,
      query: clamp(queryText, LIMITS.SEARCH_QUERY_MAX),
      engine,
      createdAt: Date.now(),
    });
    writeLocalJson('searchHistory', list.slice(0, 30));
    return;
  }

  const path = `users/${uid}/searchHistory/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'searchHistory', id), {
      ownerId: uid,
      query: clamp(queryText, LIMITS.SEARCH_QUERY_MAX),
      engine,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSearchHistoryItem(uid: string, searchId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<SearchHistoryItem[]>('searchHistory', []);
    writeLocalJson(
      'searchHistory',
      list.filter((s) => s.id !== searchId),
    );
    return;
  }

  const path = `users/${uid}/searchHistory/${searchId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'searchHistory', searchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- AI Research ---
export async function listResearchReports(uid: string): Promise<ResearchReport[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<ResearchReport[]>('research', [])
      .sort((a, b) => toTimestampNumber(b.updatedAt) - toTimestampNumber(a.updatedAt))
      .slice(0, 30);
  }

  const path = `users/${uid}/research`;
  try {
    const q = query(
      collection(db, 'users', uid, 'research'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ResearchReport, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveResearchReport(
  uid: string,
  input: { query: string; executiveSummary: string; fullReport: string; sources: GroundedSource[] },
): Promise<string> {
  const id = makeDocId('res');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<ResearchReport[]>('research', []);
    list.unshift({
      id,
      ownerId: uid,
      query: clamp(input.query, LIMITS.QUERY_MAX) || 'Research Query',
      executiveSummary: clamp(input.executiveSummary, LIMITS.MEDIUM_TEXT_MAX),
      fullReport: clamp(input.fullReport, LIMITS.CONTENT_MAX) || 'Empty report',
      sources: cleanSources(input.sources),
      savedToVault: false,
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('research', list.slice(0, 30));
    return id;
  }

  const path = `users/${uid}/research/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'research', id), {
      ownerId: uid,
      query: clamp(input.query, LIMITS.QUERY_MAX) || 'Research Query',
      executiveSummary: clamp(input.executiveSummary, LIMITS.MEDIUM_TEXT_MAX),
      fullReport: clamp(input.fullReport, LIMITS.CONTENT_MAX) || 'Empty report',
      sources: cleanSources(input.sources),
      savedToVault: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateResearchReport(
  uid: string,
  researchId: string,
  updates: Partial<Pick<ResearchReport, 'executiveSummary' | 'fullReport' | 'sources' | 'savedToVault'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<ResearchReport[]>('research', []);
    writeLocalJson(
      'research',
      list.map((r) => {
        if (r.id !== researchId) return r;
        return {
          ...r,
          ...(updates.executiveSummary !== undefined
            ? { executiveSummary: clamp(updates.executiveSummary, LIMITS.MEDIUM_TEXT_MAX) }
            : {}),
          ...(updates.fullReport !== undefined ? { fullReport: clamp(updates.fullReport, LIMITS.CONTENT_MAX) } : {}),
          ...(updates.sources !== undefined ? { sources: cleanSources(updates.sources) } : {}),
          ...(updates.savedToVault !== undefined ? { savedToVault: updates.savedToVault } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/research/${researchId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.executiveSummary !== undefined) {
      payload.executiveSummary = clamp(updates.executiveSummary, LIMITS.MEDIUM_TEXT_MAX);
    }
    if (updates.fullReport !== undefined) {
      payload.fullReport = clamp(updates.fullReport, LIMITS.CONTENT_MAX);
    }
    if (updates.sources !== undefined) {
      payload.sources = cleanSources(updates.sources);
    }
    if (updates.savedToVault !== undefined) {
      payload.savedToVault = updates.savedToVault;
    }
    await updateDoc(doc(db, 'users', uid, 'research', researchId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteResearchReport(uid: string, researchId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<ResearchReport[]>('research', []);
    writeLocalJson(
      'research',
      list.filter((r) => r.id !== researchId),
    );
    return;
  }

  const path = `users/${uid}/research/${researchId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'research', researchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Entrepreneur Studio Projects ---
export async function listEntrepreneurProjects(uid: string): Promise<EntrepreneurProject[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<EntrepreneurProject[]>('entrepreneurProjects', [])
      .sort((a, b) => toTimestampNumber(b.updatedAt) - toTimestampNumber(a.updatedAt))
      .slice(0, 30);
  }

  const path = `users/${uid}/entrepreneurProjects`;
  try {
    const q = query(
      collection(db, 'users', uid, 'entrepreneurProjects'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EntrepreneurProject, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createEntrepreneurProject(
  uid: string,
  input: { title: string; problemStatement?: string; targetCustomer?: string },
): Promise<string> {
  const id = makeDocId('proj');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<EntrepreneurProject[]>('entrepreneurProjects', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, 200) || 'Untitled Venture',
      problemStatement: clamp(input.problemStatement || '', 6000),
      targetCustomer: clamp(input.targetCustomer || '', 4000),
      businessModel: '',
      marketResearch: '',
      challengerCritique: '',
      evaluation: '',
      assumptions: '',
      nextSteps: '',
      stage: 'exploring',
      sources: [],
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('entrepreneurProjects', list.slice(0, 30));
    return id;
  }

  const path = `users/${uid}/entrepreneurProjects/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'entrepreneurProjects', id), {
      ownerId: uid,
      title: clamp(input.title, 200) || 'Untitled Venture',
      problemStatement: clamp(input.problemStatement || '', 6000),
      targetCustomer: clamp(input.targetCustomer || '', 4000),
      businessModel: '',
      marketResearch: '',
      challengerCritique: '',
      evaluation: '',
      assumptions: '',
      nextSteps: '',
      stage: 'exploring',
      sources: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEntrepreneurProject(
  uid: string,
  projectId: string,
  updates: Partial<Omit<EntrepreneurProject, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<EntrepreneurProject[]>('entrepreneurProjects', []);
    writeLocalJson(
      'entrepreneurProjects',
      list.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          ...(updates.title !== undefined ? { title: clamp(updates.title, 200) || 'Untitled Venture' } : {}),
          ...(updates.problemStatement !== undefined
            ? { problemStatement: clamp(updates.problemStatement, 6000) }
            : {}),
          ...(updates.targetCustomer !== undefined ? { targetCustomer: clamp(updates.targetCustomer, 4000) } : {}),
          ...(updates.businessModel !== undefined ? { businessModel: clamp(updates.businessModel, 18000) } : {}),
          ...(updates.marketResearch !== undefined ? { marketResearch: clamp(updates.marketResearch, 25000) } : {}),
          ...(updates.challengerCritique !== undefined
            ? { challengerCritique: clamp(updates.challengerCritique, 25000) }
            : {}),
          ...(updates.evaluation !== undefined ? { evaluation: clamp(updates.evaluation, 18000) } : {}),
          ...(updates.assumptions !== undefined ? { assumptions: clamp(updates.assumptions, 10000) } : {}),
          ...(updates.nextSteps !== undefined ? { nextSteps: clamp(updates.nextSteps, 10000) } : {}),
          ...(updates.stage !== undefined ? { stage: updates.stage } : {}),
          ...(updates.sources !== undefined ? { sources: cleanSources(updates.sources) } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/entrepreneurProjects/${projectId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = clamp(updates.title, 200) || 'Untitled Venture';
    if (updates.problemStatement !== undefined) payload.problemStatement = clamp(updates.problemStatement, 6000);
    if (updates.targetCustomer !== undefined) payload.targetCustomer = clamp(updates.targetCustomer, 4000);
    if (updates.businessModel !== undefined) payload.businessModel = clamp(updates.businessModel, 18000);
    if (updates.marketResearch !== undefined) payload.marketResearch = clamp(updates.marketResearch, 25000);
    if (updates.challengerCritique !== undefined) payload.challengerCritique = clamp(updates.challengerCritique, 25000);
    if (updates.evaluation !== undefined) payload.evaluation = clamp(updates.evaluation, 18000);
    if (updates.assumptions !== undefined) payload.assumptions = clamp(updates.assumptions, 10000);
    if (updates.nextSteps !== undefined) payload.nextSteps = clamp(updates.nextSteps, 10000);
    if (updates.stage !== undefined) payload.stage = updates.stage;
    if (updates.sources !== undefined) payload.sources = cleanSources(updates.sources);
    await updateDoc(doc(db, 'users', uid, 'entrepreneurProjects', projectId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEntrepreneurProject(uid: string, projectId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<EntrepreneurProject[]>('entrepreneurProjects', []);
    writeLocalJson(
      'entrepreneurProjects',
      list.filter((p) => p.id !== projectId),
    );
    return;
  }

  const path = `users/${uid}/entrepreneurProjects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'entrepreneurProjects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Debate Arena ---
export async function listDebates(uid: string): Promise<DebateSession[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<DebateSession[]>('debates', [])
      .sort((a, b) => toTimestampNumber(b.updatedAt) - toTimestampNumber(a.updatedAt))
      .slice(0, 30);
  }

  const path = `users/${uid}/debates`;
  try {
    const q = query(
      collection(db, 'users', uid, 'debates'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DebateSession, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDebate(
  uid: string,
  input: {
    topic: string;
    mode: DebateSession['mode'];
    userPosition?: string;
    aiPosition?: string;
    difficulty: DebateSession['difficulty'];
    style: DebateSession['style'];
  },
): Promise<string> {
  const id = makeDocId('deb');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<DebateSession[]>('debates', []);
    list.unshift({
      id,
      ownerId: uid,
      topic: clamp(input.topic, 400) || 'Debate Topic',
      mode: input.mode,
      userPosition: clamp(input.userPosition || '', 200),
      aiPosition: clamp(input.aiPosition || '', 200),
      difficulty: input.difficulty,
      style: input.style,
      transcript: '',
      review: '',
      status: 'active',
      savedToVault: false,
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('debates', list.slice(0, 30));
    return id;
  }

  const path = `users/${uid}/debates/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'debates', id), {
      ownerId: uid,
      topic: clamp(input.topic, 400) || 'Debate Topic',
      mode: input.mode,
      userPosition: clamp(input.userPosition || '', 200),
      aiPosition: clamp(input.aiPosition || '', 200),
      difficulty: input.difficulty,
      style: input.style,
      transcript: '',
      review: '',
      status: 'active',
      savedToVault: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDebate(
  uid: string,
  debateId: string,
  updates: Partial<Pick<DebateSession, 'transcript' | 'review' | 'status' | 'savedToVault'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<DebateSession[]>('debates', []);
    writeLocalJson(
      'debates',
      list.map((d) => {
        if (d.id !== debateId) return d;
        return {
          ...d,
          ...(updates.transcript !== undefined ? { transcript: clamp(updates.transcript, LIMITS.CONTENT_MAX) } : {}),
          ...(updates.review !== undefined ? { review: clamp(updates.review, 18000) } : {}),
          ...(updates.status !== undefined ? { status: updates.status } : {}),
          ...(updates.savedToVault !== undefined ? { savedToVault: updates.savedToVault } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/debates/${debateId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.transcript !== undefined) payload.transcript = clamp(updates.transcript, LIMITS.CONTENT_MAX);
    if (updates.review !== undefined) payload.review = clamp(updates.review, 18000);
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.savedToVault !== undefined) payload.savedToVault = updates.savedToVault;
    await updateDoc(doc(db, 'users', uid, 'debates', debateId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDebate(uid: string, debateId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<DebateSession[]>('debates', []);
    writeLocalJson(
      'debates',
      list.filter((d) => d.id !== debateId),
    );
    return;
  }

  const path = `users/${uid}/debates/${debateId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'debates', debateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Knowledge Vault ---
export async function listVaultItems(uid: string): Promise<KnowledgeVaultItem[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<KnowledgeVaultItem[]>('savedItems', [])
      .sort((a, b) => toTimestampNumber(b.updatedAt) - toTimestampNumber(a.updatedAt))
      .slice(0, 80);
  }

  const path = `users/${uid}/savedItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'savedItems'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(80),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<KnowledgeVaultItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveToKnowledgeVault(
  uid: string,
  input: {
    title: string;
    itemType: VaultItemType;
    collection?: string;
    tags?: string[];
    content: string;
    sourceUrl?: string;
    sourceModule?: string;
    sourceId?: string;
  },
): Promise<string> {
  const id = makeDocId('kv');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<KnowledgeVaultItem[]>('savedItems', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Saved Note',
      itemType: input.itemType,
      collection: clamp(input.collection || 'Inbox', 80) || 'Inbox',
      tags: cleanTags(input.tags),
      content: clamp(input.content, LIMITS.CONTENT_MAX) || 'Empty entry',
      sourceUrl: clamp(input.sourceUrl || '', LIMITS.URL_MAX),
      sourceModule: clamp(input.sourceModule || '', 64),
      sourceId: clamp(input.sourceId || '', 128),
      pinned: false,
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('savedItems', list.slice(0, 80));
    return id;
  }

  const path = `users/${uid}/savedItems/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'savedItems', id), {
      ownerId: uid,
      title: clamp(input.title, LIMITS.TITLE_MAX) || 'Saved Note',
      itemType: input.itemType,
      collection: clamp(input.collection || 'Inbox', 80) || 'Inbox',
      tags: cleanTags(input.tags),
      content: clamp(input.content, LIMITS.CONTENT_MAX) || 'Empty entry',
      sourceUrl: clamp(input.sourceUrl || '', LIMITS.URL_MAX),
      sourceModule: clamp(input.sourceModule || '', 64),
      sourceId: clamp(input.sourceId || '', 128),
      pinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVaultItem(
  uid: string,
  itemId: string,
  updates: Partial<Pick<KnowledgeVaultItem, 'title' | 'collection' | 'tags' | 'content' | 'pinned'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<KnowledgeVaultItem[]>('savedItems', []);
    writeLocalJson(
      'savedItems',
      list.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          ...(updates.title !== undefined ? { title: clamp(updates.title, LIMITS.TITLE_MAX) || 'Saved Note' } : {}),
          ...(updates.collection !== undefined ? { collection: clamp(updates.collection, 80) || 'Inbox' } : {}),
          ...(updates.tags !== undefined ? { tags: cleanTags(updates.tags) } : {}),
          ...(updates.content !== undefined ? { content: clamp(updates.content, LIMITS.CONTENT_MAX) || 'Empty entry' } : {}),
          ...(updates.pinned !== undefined ? { pinned: updates.pinned } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/savedItems/${itemId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = clamp(updates.title, LIMITS.TITLE_MAX) || 'Saved Note';
    if (updates.collection !== undefined) payload.collection = clamp(updates.collection, 80) || 'Inbox';
    if (updates.tags !== undefined) payload.tags = cleanTags(updates.tags);
    if (updates.content !== undefined) payload.content = clamp(updates.content, LIMITS.CONTENT_MAX) || 'Empty entry';
    if (updates.pinned !== undefined) payload.pinned = updates.pinned;
    await updateDoc(doc(db, 'users', uid, 'savedItems', itemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVaultItem(uid: string, itemId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<KnowledgeVaultItem[]>('savedItems', []);
    writeLocalJson(
      'savedItems',
      list.filter((item) => item.id !== itemId),
    );
    return;
  }

  const path = `users/${uid}/savedItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Assistant Conversations ---
export async function listConversations(uid: string): Promise<AssistantConversation[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<AssistantConversation[]>('conversations', [])
      .sort((a, b) => toTimestampNumber(b.updatedAt) - toTimestampNumber(a.updatedAt))
      .slice(0, 30);
  }

  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AssistantConversation, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConversation(
  uid: string,
  input: { title: string; mode: 'general' | 'context'; moduleContext: string },
): Promise<string> {
  const id = makeDocId('conv');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const list = readLocalJson<AssistantConversation[]>('conversations', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, LIMITS.SHORT_TITLE_MAX) || 'New Conversation',
      mode: input.mode,
      moduleContext: clamp(input.moduleContext, 64),
      summary: '',
      createdAt: now,
      updatedAt: now,
    });
    writeLocalJson('conversations', list.slice(0, 30));
    return id;
  }

  const path = `users/${uid}/conversations/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'conversations', id), {
      ownerId: uid,
      title: clamp(input.title, LIMITS.SHORT_TITLE_MAX) || 'New Conversation',
      mode: input.mode,
      moduleContext: clamp(input.moduleContext, 64),
      summary: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversation(
  uid: string,
  conversationId: string,
  updates: Partial<Pick<AssistantConversation, 'title' | 'mode' | 'moduleContext' | 'summary'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<AssistantConversation[]>('conversations', []);
    writeLocalJson(
      'conversations',
      list.map((c) => {
        if (c.id !== conversationId) return c;
        return {
          ...c,
          ...(updates.title !== undefined ? { title: clamp(updates.title, LIMITS.SHORT_TITLE_MAX) || 'Conversation' } : {}),
          ...(updates.mode !== undefined ? { mode: updates.mode } : {}),
          ...(updates.moduleContext !== undefined ? { moduleContext: clamp(updates.moduleContext, 64) } : {}),
          ...(updates.summary !== undefined ? { summary: clamp(updates.summary, 4000) } : {}),
          updatedAt: Date.now(),
        };
      }),
    );
    return;
  }

  const path = `users/${uid}/conversations/${conversationId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = clamp(updates.title, LIMITS.SHORT_TITLE_MAX) || 'Conversation';
    if (updates.mode !== undefined) payload.mode = updates.mode;
    if (updates.moduleContext !== undefined) payload.moduleContext = clamp(updates.moduleContext, 64);
    if (updates.summary !== undefined) payload.summary = clamp(updates.summary, 4000);
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversation(uid: string, conversationId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<AssistantConversation[]>('conversations', []);
    writeLocalJson(
      'conversations',
      list.filter((c) => c.id !== conversationId),
    );
    const msgsMap = readLocalJson<Record<string, AssistantMessage[]>>('conversationMessages', {});
    delete msgsMap[conversationId];
    writeLocalJson('conversationMessages', msgsMap);
    return;
  }

  const path = `users/${uid}/conversations/${conversationId}`;
  try {
    const msgsSnap = await getDocs(
      query(collection(db, 'users', uid, 'conversations', conversationId, 'messages'), where('ownerId', '==', uid), limit(100)),
    );
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'conversations', conversationId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listConversationMessages(uid: string, conversationId: string): Promise<AssistantMessage[]> {
  if (isLocalUid(uid)) {
    const msgsMap = readLocalJson<Record<string, AssistantMessage[]>>('conversationMessages', {});
    return (msgsMap[conversationId] || []).slice(0, 100);
  }

  const path = `users/${uid}/conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AssistantMessage, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addConversationMessage(
  uid: string,
  conversationId: string,
  input: { role: 'user' | 'assistant'; content: string; moduleContext?: string },
): Promise<string> {
  const id = makeDocId('msg');
  if (isLocalUid(uid)) {
    const now = Date.now();
    const msgsMap = readLocalJson<Record<string, AssistantMessage[]>>('conversationMessages', {});
    const existing = msgsMap[conversationId] || [];
    existing.push({
      id,
      ownerId: uid,
      conversationId,
      role: input.role,
      content: clamp(input.content, 30000) || ' ',
      moduleContext: clamp(input.moduleContext || '', 64),
      createdAt: now,
    });
    msgsMap[conversationId] = existing.slice(-100);
    writeLocalJson('conversationMessages', msgsMap);

    const convs = readLocalJson<AssistantConversation[]>('conversations', []);
    writeLocalJson(
      'conversations',
      convs.map((c) => (c.id === conversationId ? { ...c, updatedAt: now } : c)),
    );
    return id;
  }

  const path = `users/${uid}/conversations/${conversationId}/messages/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'conversations', conversationId, 'messages', id), {
      ownerId: uid,
      conversationId,
      role: input.role,
      content: clamp(input.content, 30000) || ' ',
      moduleContext: clamp(input.moduleContext || '', 64),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), {
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Music Collection ---
export async function listMusicItems(uid: string): Promise<MusicCollectionItem[]> {
  if (isLocalUid(uid)) {
    return readLocalJson<MusicCollectionItem[]>('musicItems', []).slice(0, 40);
  }

  const path = `users/${uid}/musicItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'musicItems'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicCollectionItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMusicItem(
  uid: string,
  input: {
    title: string;
    artist?: string;
    provider: 'youtube' | 'spotify' | 'external';
    embedUrl?: string;
    externalUrl?: string;
    collection: string;
  },
): Promise<string> {
  const id = makeDocId('mus');
  if (isLocalUid(uid)) {
    const list = readLocalJson<MusicCollectionItem[]>('musicItems', []);
    list.unshift({
      id,
      ownerId: uid,
      title: clamp(input.title, 200) || 'Saved Track',
      artist: clamp(input.artist || '', 160),
      provider: input.provider,
      embedUrl: clamp(input.embedUrl || '', 500),
      externalUrl: clamp(input.externalUrl || '', 500),
      collection: clamp(input.collection || 'Focus', 80) || 'Focus',
      createdAt: Date.now(),
    });
    writeLocalJson('musicItems', list.slice(0, 40));
    return id;
  }

  const path = `users/${uid}/musicItems/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'musicItems', id), {
      ownerId: uid,
      title: clamp(input.title, 200) || 'Saved Track',
      artist: clamp(input.artist || '', 160),
      provider: input.provider,
      embedUrl: clamp(input.embedUrl || '', 500),
      externalUrl: clamp(input.externalUrl || '', 500),
      collection: clamp(input.collection || 'Focus', 80) || 'Focus',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMusicItem(uid: string, musicId: string): Promise<void> {
  if (isLocalUid(uid)) {
    const list = readLocalJson<MusicCollectionItem[]>('musicItems', []);
    writeLocalJson(
      'musicItems',
      list.filter((m) => m.id !== musicId),
    );
    return;
  }

  const path = `users/${uid}/musicItems/${musicId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'musicItems', musicId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Daily Snapshots (Briefing & Daily Intellectual Challenge) ---
export async function getOrCreateDailySnapshot(uid: string): Promise<DailySnapshot> {
  const dateKey = getTodayDateKey();
  if (isLocalUid(uid)) {
    const map = readLocalJson<Record<string, DailySnapshot>>('dailySnapshots', {});
    if (map[dateKey]) {
      return map[dateKey];
    }
    const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24)) % DAILY_CHALLENGES.length;
    const question = DAILY_CHALLENGES[dayIndex];
    const snap: DailySnapshot = {
      id: dateKey,
      ownerId: uid,
      dateKey,
      briefingMarkdown: '',
      sources: [],
      challengeQuestion: question,
      challengeAnswer: '',
      challengeCritique: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    map[dateKey] = snap;
    writeLocalJson('dailySnapshots', map);
    return snap;
  }

  const path = `users/${uid}/dailySnapshots/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailySnapshots', dateKey);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...(snap.data() as Omit<DailySnapshot, 'id'>) };
    }
    const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24)) % DAILY_CHALLENGES.length;
    const question = DAILY_CHALLENGES[dayIndex];
    await setDoc(ref, {
      ownerId: uid,
      dateKey,
      briefingMarkdown: '',
      sources: [],
      challengeQuestion: question,
      challengeAnswer: '',
      challengeCritique: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: dateKey,
      ownerId: uid,
      dateKey,
      briefingMarkdown: '',
      sources: [],
      challengeQuestion: question,
      challengeAnswer: '',
      challengeCritique: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDailySnapshot(
  uid: string,
  dateKey: string,
  updates: Partial<Pick<DailySnapshot, 'briefingMarkdown' | 'sources' | 'challengeAnswer' | 'challengeCritique'>>,
): Promise<void> {
  if (isLocalUid(uid)) {
    const map = readLocalJson<Record<string, DailySnapshot>>('dailySnapshots', {});
    const existing = map[dateKey];
    if (existing) {
      map[dateKey] = {
        ...existing,
        ...(updates.briefingMarkdown !== undefined
          ? { briefingMarkdown: clamp(updates.briefingMarkdown, LIMITS.LONG_TEXT_MAX) }
          : {}),
        ...(updates.sources !== undefined ? { sources: cleanSources(updates.sources) } : {}),
        ...(updates.challengeAnswer !== undefined
          ? { challengeAnswer: clamp(updates.challengeAnswer, LIMITS.SHORT_TEXT_MAX) }
          : {}),
        ...(updates.challengeCritique !== undefined
          ? { challengeCritique: clamp(updates.challengeCritique, LIMITS.MEDIUM_TEXT_MAX) }
          : {}),
        updatedAt: Date.now(),
      };
      writeLocalJson('dailySnapshots', map);
    }
    return;
  }

  const path = `users/${uid}/dailySnapshots/${dateKey}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.briefingMarkdown !== undefined) {
      payload.briefingMarkdown = clamp(updates.briefingMarkdown, LIMITS.LONG_TEXT_MAX);
    }
    if (updates.sources !== undefined) {
      payload.sources = cleanSources(updates.sources);
    }
    if (updates.challengeAnswer !== undefined) {
      payload.challengeAnswer = clamp(updates.challengeAnswer, LIMITS.SHORT_TEXT_MAX);
    }
    if (updates.challengeCritique !== undefined) {
      payload.challengeCritique = clamp(updates.challengeCritique, LIMITS.MEDIUM_TEXT_MAX);
    }
    await updateDoc(doc(db, 'users', uid, 'dailySnapshots', dateKey), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Data Export & Account Deletion ---
export async function exportAllUserData(uid: string): Promise<Record<string, unknown>> {
  if (isLocalUid(uid)) {
    return {
      exportedAt: new Date().toISOString(),
      uid,
      tasks: readLocalJson<FocusTask[]>('tasks', []),
      focusSessions: readLocalJson<FocusSession[]>('focusSessions', []),
      goals: readLocalJson<MotivationGoal[]>('goals', []),
      research: readLocalJson<ResearchReport[]>('research', []),
      entrepreneurProjects: readLocalJson<EntrepreneurProject[]>('entrepreneurProjects', []),
      debates: readLocalJson<DebateSession[]>('debates', []),
      knowledgeVault: readLocalJson<KnowledgeVaultItem[]>('savedItems', []),
      searchHistory: readLocalJson<SearchHistoryItem[]>('searchHistory', []),
      musicItems: readLocalJson<MusicCollectionItem[]>('musicItems', []),
    };
  }

  const [tasks, focusSessions, goals, research, projects, debates, savedItems, searchHistory, musicItems] =
    await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'tasks'), where('ownerId', '==', uid), limit(200))),
      listFocusSessions(uid),
      listGoals(uid),
      listResearchReports(uid),
      listEntrepreneurProjects(uid),
      listDebates(uid),
      listVaultItems(uid),
      listSearchHistory(uid),
      listMusicItems(uid),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    uid,
    tasks: tasks.docs.map((d) => ({ id: d.id, ...d.data() })),
    focusSessions,
    goals,
    research,
    entrepreneurProjects: projects,
    debates,
    knowledgeVault: savedItems,
    searchHistory,
    musicItems,
  };
}

export async function deleteAllUserData(uid: string): Promise<void> {
  if (isLocalUid(uid)) {
    const keys = [
      'profile',
      'tasks',
      'focusSessions',
      'goals',
      'research',
      'entrepreneurProjects',
      'debates',
      'savedItems',
      'searchHistory',
      'musicItems',
      'dailySnapshots',
      'conversations',
      'conversationMessages',
    ];
    for (const key of keys) {
      writeLocalJson(key, null);
    }
    notifyLocalTasks();
    return;
  }

  const subcollections = [
    'tasks',
    'focusSessions',
    'goals',
    'research',
    'entrepreneurProjects',
    'debates',
    'savedItems',
    'searchHistory',
    'musicItems',
    'dailySnapshots',
  ];

  for (const sub of subcollections) {
    const snap = await getDocs(query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(200)));
    if (snap.empty) continue;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }

  const convs = await listConversations(uid);
  for (const conv of convs) {
    await deleteConversation(uid, conv.id);
  }

  await deleteDoc(doc(db, 'users', uid));
}
