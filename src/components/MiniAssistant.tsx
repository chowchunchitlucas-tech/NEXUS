import {
  Check,
  Edit2,
  History,
  MessageSquare,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { streamAISSE } from '../services/aiClient';
import {
  addConversationMessage,
  createConversation,
  deleteConversation,
  listConversationMessages,
  listConversations,
  listVaultItems,
  updateConversation,
} from '../services/firestoreService';
import type { AssistantConversation, AssistantMessage, HandoffSuggestion, KnowledgeVaultItem } from '../types/nexus';
import { MarkdownView } from './MarkdownView';

function parseHandoffTag(text: string): { cleanText: string; handoff: HandoffSuggestion | null } {
  const match = text.match(/\[HANDOFF:(VAULT|TASK|DEBATE|PROJECT)\|([^\]]+)\]\s*$/);
  if (!match) return { cleanText: text, handoff: null };
  const cleanText = text.replace(match[0], '').trim();
  return {
    cleanText,
    handoff: {
      type: match[1] as HandoffSuggestion['type'],
      label: match[2].trim(),
      content: cleanText,
    },
  };
}

function scoreVaultRelevance(items: KnowledgeVaultItem[], query: string): KnowledgeVaultItem[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  if (terms.length === 0) return items.slice(0, 3);
  return items
    .map((item) => {
      const hay = `${item.title} ${item.collection} ${item.tags.join(' ')} ${item.content.slice(0, 500)}`.toLowerCase();
      const score = terms.reduce((acc, term) => (hay.includes(term) ? acc + 1 : acc), 0) + (item.pinned ? 0.5 : 0);
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((entry) => entry.item);
}

export function MiniAssistant() {
  const { user } = useAuth();
  const {
    activeModule,
    assistantOpen,
    setAssistantOpen,
    activeContextSummary,
    handoffSaveToVault,
    handoffCreateTask,
    handoffToDebate,
    handoffToEntrepreneur,
  } = useNexus();

  const [mode, setMode] = useState<'context' | 'general'>('context');
  const [conversations, setConversations] = useState<AssistantConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<HandoffSuggestion | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    const list = await listConversations(user.uid);
    setConversations(list);
    if (!activeConvId && list.length > 0) {
      setActiveConvId(list[0].id);
    }
  }, [user, activeConvId]);

  useEffect(() => {
    if (assistantOpen && user) {
      void loadConversations();
    }
  }, [assistantOpen, user, loadConversations]);

  useEffect(() => {
    if (!user || !activeConvId) {
      setMessages([]);
      return;
    }
    void listConversationMessages(user.uid, activeConvId).then(setMessages);
  }, [user, activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamDraft]);

  const handleNewConversation = async () => {
    if (!user) return;
    const id = await createConversation(user.uid, {
      title: mode === 'context' ? `${activeModule} session` : 'General discussion',
      mode,
      moduleContext: activeModule,
    });
    setActiveConvId(id);
    setMessages([]);
    setShowHistory(false);
    await loadConversations();
  };

  const handleDeleteConversation = async (id: string) => {
    if (!user) return;
    await deleteConversation(user.uid, id);
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    await loadConversations();
  };

  const handleRenameSubmit = async (id: string) => {
    if (!user || !renameText.trim()) return;
    await updateConversation(user.uid, id, { title: renameText.trim() });
    setRenamingId(null);
    setRenameText('');
    await loadConversations();
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? input).trim();
    if (!prompt || !user || streaming) return;

    setErrorMsg(null);
    setPendingAction(null);
    if (!overrideText) setInput('');

    let convId = activeConvId;
    if (!convId) {
      convId = await createConversation(user.uid, {
        title: prompt.slice(0, 48),
        mode,
        moduleContext: activeModule,
      });
      setActiveConvId(convId);
      await loadConversations();
    }

    const userMsg: AssistantMessage = {
      id: `local_${Date.now()}`,
      ownerId: user.uid,
      conversationId: convId,
      role: 'user',
      content: prompt,
      moduleContext: activeModule,
    };
    setMessages((prev) => [...prev, userMsg]);
    await addConversationMessage(user.uid, convId, {
      role: 'user',
      content: prompt,
      moduleContext: activeModule,
    });

    // Retrieve only relevant Knowledge Vault snippets (bounded) when in context mode or vault query
    let vaultSnippets: Array<{ id: string; title: string; itemType: string; excerpt: string }> = [];
    try {
      const vaultItems = await listVaultItems(user.uid);
      const relevant = scoreVaultRelevance(vaultItems, prompt);
      vaultSnippets = relevant.map((v) => ({
        id: v.id,
        title: v.title,
        itemType: v.itemType,
        excerpt: v.content.slice(0, 1200),
      }));
    } catch {
      vaultSnippets = [];
    }

    const activeConv = conversations.find((c) => c.id === convId);
    const recentHistory = messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setStreaming(true);
    setStreamDraft('');
    let accumulated = '';
    const controller = new AbortController();
    abortRef.current = controller;

    await streamAISSE(
      '/api/ai/assistant/stream',
      {
        message: prompt,
        mode,
        moduleContext: activeModule,
        activeContextSummary: mode === 'context' ? activeContextSummary : undefined,
        conversationSummary: activeConv?.summary || undefined,
        vaultSnippets,
        history: recentHistory,
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamDraft(accumulated);
        },
        onDone: async () => {
          setStreaming(false);
          setStreamDraft('');
          if (accumulated.trim()) {
            const { cleanText, handoff } = parseHandoffTag(accumulated);
            if (handoff) setPendingAction(handoff);
            const assistantMsg: AssistantMessage = {
              id: `local_a_${Date.now()}`,
              ownerId: user.uid,
              conversationId: convId!,
              role: 'assistant',
              content: cleanText,
              moduleContext: activeModule,
            };
            setMessages((prev) => [...prev, assistantMsg]);
            await addConversationMessage(user.uid, convId!, {
              role: 'assistant',
              content: cleanText,
              moduleContext: activeModule,
            });
          }
        },
        onError: (msg) => {
          setStreaming(false);
          setStreamDraft('');
          setErrorMsg(msg);
        },
      },
      controller.signal,
    );
  };

  const confirmHandoff = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    if (action.type === 'VAULT') {
      await handoffSaveToVault({
        title: action.label,
        itemType: 'conversation',
        collection: 'Assistant Notes',
        tags: [activeModule],
        content: action.content,
        sourceModule: activeModule,
      });
    } else if (action.type === 'TASK') {
      await handoffCreateTask(action.label, 'Assistant', activeModule);
    } else if (action.type === 'DEBATE') {
      handoffToDebate(action.label);
    } else if (action.type === 'PROJECT') {
      await handoffToEntrepreneur(action.label, action.content.slice(0, 600));
    }
  };

  if (!assistantOpen) {
    return (
      <button
        type="button"
        onClick={() => setAssistantOpen(true)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#161b24] hover:bg-[#1e2532] border border-[#2b3342] text-sm font-medium text-white shadow-lg transition-colors cursor-pointer"
      >
        <MessageSquare className="w-4 h-4 text-[#748ffc]" />
        <span>NEXUS AI</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="NEXUS Mini AI Assistant"
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[400px] bg-[#0f1218] border-l border-[#1f2530] flex flex-col shadow-2xl"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#1d222c] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#748ffc] shrink-0" />
          <span className="text-sm font-semibold text-white truncate">NEXUS AI</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            title="Conversations"
            className="p-1.5 rounded-md text-[#9aa3b2] hover:text-white hover:bg-[#1a1f29] cursor-pointer"
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleNewConversation()}
            title="New conversation"
            className="p-1.5 rounded-md text-[#9aa3b2] hover:text-white hover:bg-[#1a1f29] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            title="Collapse assistant"
            className="p-1.5 rounded-md text-[#9aa3b2] hover:text-white hover:bg-[#1a1f29] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode toggle */}
      <div className="px-4 py-2.5 border-b border-[#191e27] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 bg-[#161a22] rounded-lg border border-[#232936]">
          <button
            type="button"
            onClick={() => setMode('context')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'context' ? 'bg-[#252d3d] text-white' : 'text-[#8c95a6] hover:text-white'
            }`}
          >
            Context-Aware
          </button>
          <button
            type="button"
            onClick={() => setMode('general')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'general' ? 'bg-[#252d3d] text-white' : 'text-[#8c95a6] hover:text-white'
            }`}
          >
            General
          </button>
        </div>
        <span className="text-[11px] text-[#7c8596] truncate">
          {mode === 'context' ? `Module: ${activeModule}` : 'Cross-domain'}
        </span>
      </div>

      {/* History drawer */}
      {showHistory && (
        <div className="border-b border-[#1f2530] bg-[#12161e] max-h-56 overflow-y-auto p-3 space-y-1.5">
          <p className="text-xs font-medium text-[#8c95a6] px-1 mb-1">Private Conversations</p>
          {conversations.length === 0 ? (
            <p className="text-xs text-[#6f7889] px-1">No saved conversations yet.</p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs ${
                  activeConvId === c.id ? 'bg-[#1e2533] text-white' : 'text-[#aeb7c4] hover:bg-[#171c26]'
                }`}
              >
                {renamingId === c.id ? (
                  <div className="flex items-center gap-1 flex-1">
                    <input
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      className="flex-1 bg-[#0c0f14] border border-[#2d3544] rounded px-2 py-0.5 text-xs text-white"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameSubmit(c.id)}
                      className="p-1 text-[#748ffc] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(c.id);
                      setShowHistory(false);
                    }}
                    className="flex-1 text-left truncate cursor-pointer"
                  >
                    {c.title}
                  </button>
                )}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(c.id);
                      setRenameText(c.title);
                    }}
                    className="p-1 text-[#7c8596] hover:text-white cursor-pointer"
                    title="Rename"
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(c.id)}
                    className="p-1 text-[#7c8596] hover:text-[#f08c8c] cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && !streamDraft && (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-medium text-[#dce1ea]">
              {mode === 'context' ? `Context active: ${activeModule}` : 'General Intelligence Mode'}
            </p>
            <p className="text-xs text-[#7f8899] max-w-xs mx-auto leading-relaxed">
              Ask a question, test an argument, retrieve saved vault notes, or request a cross-module handoff.
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-1'}>
            {msg.role === 'user' ? (
              <div className="max-w-[85%] rounded-lg bg-[#1d2433] border border-[#2b3447] px-3.5 py-2.5 text-sm text-[#eef1f6] whitespace-pre-wrap">
                {msg.content}
              </div>
            ) : (
              <div className="rounded-lg bg-[#131720] border border-[#1f2531] px-3.5 py-2.5">
                <MarkdownView content={msg.content} compact />
              </div>
            )}
          </div>
        ))}

        {streamDraft && (
          <div className="rounded-lg bg-[#131720] border border-[#242c3d] px-3.5 py-2.5">
            <MarkdownView content={parseHandoffTag(streamDraft).cleanText} compact />
          </div>
        )}

        {pendingAction && (
          <div className="p-3 rounded-lg bg-[#161c28] border border-[#344261] space-y-2">
            <p className="text-xs font-medium text-[#c5d0e6]">
              Suggested action ({pendingAction.type.toLowerCase()}): {pendingAction.label}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void confirmHandoff()}
                className="px-3 py-1.5 rounded-md bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium cursor-pointer"
              >
                Confirm &amp; Execute
              </button>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3 py-1.5 rounded-md bg-[#1e2430] text-[#9aa3b2] hover:text-white text-xs cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#291518] border border-[#5a262c] text-xs text-[#f2a2aa] flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => {
                const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                if (lastUser) void handleSend(lastUser.content);
              }}
              className="underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-3 border-t border-[#1d222c] bg-[#0e1116]"
      >
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            placeholder={
              mode === 'context'
                ? `Ask about ${activeModule}...`
                : 'Ask NEXUS AI anything...'
            }
            className="flex-1 resize-none rounded-lg bg-[#151922] border border-[#252c39] px-3 py-2 text-sm text-white placeholder-[#6d7687] focus:outline-none focus:border-[#4c6ef5]"
          />
          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="Stop generation"
              className="p-2.5 rounded-lg bg-[#2a1d24] border border-[#5e3443] text-[#f3a6ad] hover:bg-[#3a2530] cursor-pointer"
            >
              <Square className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="Send message"
              className="p-2.5 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
