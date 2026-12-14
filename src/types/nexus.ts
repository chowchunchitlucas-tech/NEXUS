export type ModuleId =
  | 'dashboard'
  | 'search'
  | 'research'
  | 'music'
  | 'focus'
  | 'motivation'
  | 'entrepreneur'
  | 'world'
  | 'debate'
  | 'vault'
  | 'settings';

export const LIMITS = {
  DISPLAY_NAME_MAX: 120,
  TITLE_MAX: 240,
  SHORT_TITLE_MAX: 160,
  QUERY_MAX: 500,
  SEARCH_QUERY_MAX: 300,
  CONTENT_MAX: 45000,
  LONG_TEXT_MAX: 25000,
  MEDIUM_TEXT_MAX: 15000,
  SHORT_TEXT_MAX: 8000,
  URL_MAX: 1000,
  TAG_MAX_LEN: 40,
  MAX_TAGS: 10,
  MAX_SOURCES: 20,
  MAX_CATEGORIES: 15,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export interface GroundedSource {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'member';
  preferredCategories?: string[];
  pomodoroFocusMins?: number;
  pomodoroShortBreakMins?: number;
  pomodoroLongBreakMins?: number;
  searchEnginePreference?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AssistantConversation {
  id: string;
  ownerId: string;
  title: string;
  mode: 'general' | 'context';
  moduleContext: string;
  summary?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AssistantMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  moduleContext?: string;
  createdAt?: unknown;
}

export interface ResearchReport {
  id: string;
  ownerId: string;
  query: string;
  executiveSummary?: string;
  fullReport: string;
  sources: GroundedSource[];
  savedToVault: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SearchHistoryItem {
  id: string;
  ownerId: string;
  query: string;
  engine: 'google' | 'scholar' | 'news';
  createdAt?: unknown;
}

export interface FocusTask {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  dueDate?: string;
  completed: boolean;
  sourceRef?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FocusSession {
  id: string;
  ownerId: string;
  mode: 'focus' | 'short_break' | 'long_break';
  durationMinutes: number;
  taskId?: string;
  taskTitle?: string;
  completedAt?: unknown;
}

export interface MotivationGoal {
  id: string;
  ownerId: string;
  title: string;
  horizon: 'daily' | 'weekly' | 'objective';
  reflection?: string;
  completed: boolean;
  savedToVault: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EntrepreneurProject {
  id: string;
  ownerId: string;
  title: string;
  problemStatement?: string;
  targetCustomer?: string;
  businessModel?: string;
  marketResearch?: string;
  challengerCritique?: string;
  evaluation?: string;
  assumptions?: string;
  nextSteps?: string;
  stage: 'exploring' | 'validating' | 'building' | 'paused';
  sources: GroundedSource[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DebateSession {
  id: string;
  ownerId: string;
  topic: string;
  mode: 'debate_ai' | 'both_sides' | 'socratic' | 'critical_thinking';
  userPosition?: string;
  aiPosition?: string;
  difficulty: 'measured' | 'rigorous' | 'adversarial';
  style: 'philosophical' | 'policy' | 'analytical';
  transcript?: string;
  review?: string;
  status: 'active' | 'reviewed';
  savedToVault: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type VaultItemType =
  | 'research'
  | 'conversation'
  | 'debate'
  | 'business_idea'
  | 'news'
  | 'note'
  | 'reflection'
  | 'link';

export interface KnowledgeVaultItem {
  id: string;
  ownerId: string;
  title: string;
  itemType: VaultItemType;
  collection: string;
  tags: string[];
  content: string;
  sourceUrl?: string;
  sourceModule?: string;
  sourceId?: string;
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MusicCollectionItem {
  id: string;
  ownerId: string;
  title: string;
  artist?: string;
  provider: 'youtube' | 'spotify' | 'external';
  embedUrl?: string;
  externalUrl?: string;
  collection: string;
  createdAt?: unknown;
}

export interface DailySnapshot {
  id: string;
  ownerId: string;
  dateKey: string;
  briefingMarkdown?: string;
  sources?: GroundedSource[];
  challengeQuestion: string;
  challengeAnswer?: string;
  challengeCritique?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorldStory {
  headline: string;
  category: string;
  publisher: string;
  publishedAt: string;
  description: string;
  url: string;
}

export interface HandoffSuggestion {
  type: 'VAULT' | 'TASK' | 'DEBATE' | 'PROJECT';
  label: string;
  content: string;
}

export const WORLD_CATEGORIES = [
  'Singapore',
  'World affairs',
  'Business',
  'Economics',
  'Technology',
  'Artificial intelligence',
  'Science',
  'Environment',
  'Society',
  'Education',
  'Innovation',
] as const;

export const DAILY_CHALLENGES = [
  'Should artificial intelligence ever be allowed to make binding political or judicial decisions?',
  'Is technological progress always net-beneficial for human agency, or does convenience quietly erode capability?',
  'Can a society become too dependent on frictionless convenience at the expense of resilience?',
  'Should established institutions prioritise breakthrough innovation over systemic stability?',
  'When does information abundance stop improving judgment and start degrading decision quality?',
  'Is intellectual humility an advantage or a liability in competitive entrepreneurship?',
  'Where should the boundary sit between collective public interest and individual cognitive privacy?',
];
