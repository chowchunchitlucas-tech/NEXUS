import { BookMarked, MessageSquare, RotateCcw, Scale, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { streamAISSE } from '../services/aiClient';
import { MarkdownView } from './MarkdownView';

interface NewsChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface NewsDiscussionPanelProps {
  headline: string;
  publisher?: string;
  summary?: string;
  url?: string;
  starterPrompts?: string[];
  onSaveToVault?: (transcriptMarkdown: string) => Promise<void>;
  onSendToDebate?: (topic: string) => void;
}

const DEFAULT_STARTERS = [
  'Break down what is actually happening here and why it matters.',
  'What are the strongest competing perspectives on this story?',
  'What second-order consequences should I watch over the next 6–12 months?',
  'Challenge the conventional media framing of this development.',
];

export function NewsDiscussionPanel({
  headline,
  publisher,
  summary,
  url,
  starterPrompts = DEFAULT_STARTERS,
  onSaveToVault,
  onSendToDebate,
}: NewsDiscussionPanelProps) {
  const [turns, setTurns] = useState<NewsChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setTurns([]);
    setStreamDraft('');
    setStreaming(false);
    setErrorMsg(null);
  }, [headline]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length, streamDraft]);

  const sendMessage = async (overrideText?: string) => {
    const prompt = (overrideText ?? input).trim();
    if (!prompt || streaming) return;

    setErrorMsg(null);
    if (!overrideText) setInput('');

    const priorTurns = [...turns];
    const nextTurns: NewsChatTurn[] = [...priorTurns, { role: 'user', content: prompt }];
    setTurns(nextTurns);
    setStreaming(true);
    setStreamDraft('');

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    await streamAISSE(
      '/api/ai/news/discuss',
      {
        headline,
        publisher,
        summary,
        url,
        message: prompt,
        history: priorTurns.slice(-12),
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setStreamDraft(accumulated);
        },
        onDone: () => {
          setStreaming(false);
          setStreamDraft('');
          if (accumulated.trim()) {
            setTurns((prev) => [...prev, { role: 'assistant', content: accumulated.trim() }]);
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

  const handleSave = async () => {
    if (!onSaveToVault || turns.length === 0) return;
    const transcript = turns
      .map((t) => `**${t.role === 'user' ? 'You' : 'NEXUS News AI'}:**\n${t.content}`)
      .join('\n\n---\n\n');
    await onSaveToVault(transcript);
  };

  return (
    <div className="space-y-5">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1d222c]">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="w-4 h-4 text-[#748ffc] shrink-0" />
          <p className="text-sm text-[#c5ccd8]">
            Discuss this story with Gemini AI — ask for context, implications, or counterarguments.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onSendToDebate && (
            <button
              type="button"
              onClick={() => onSendToDebate(headline)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#d8dee9] cursor-pointer whitespace-nowrap"
            >
              <Scale className="w-3.5 h-3.5 text-[#748ffc]" />
              <span>Debate This Topic</span>
            </button>
          )}
          {onSaveToVault && turns.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1a202c] hover:bg-[#232b3a] border border-[#2b3344] text-xs font-medium text-[#d8dee9] cursor-pointer whitespace-nowrap"
            >
              <BookMarked className="w-3.5 h-3.5 text-[#748ffc]" />
              <span>Save Discussion</span>
            </button>
          )}
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setTurns([]);
                setStreamDraft('');
                setStreaming(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141820] hover:bg-[#1c222d] border border-[#242b38] text-xs text-[#9aa3b2] hover:text-white cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Starter prompts when empty */}
      {turns.length === 0 && !streamDraft && (
        <div className="space-y-3 py-2">
          <p className="text-sm text-[#9aa3b2]">Choose a conversation angle or ask your own question below:</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {starterPrompts.map((promptText, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void sendMessage(promptText)}
                className="text-left p-4 rounded-xl bg-[#0e1116] hover:bg-[#151a24] border border-[#212733] hover:border-[#37435c] text-sm text-[#dbe1ec] leading-relaxed transition-colors cursor-pointer"
              >
                {promptText}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversation turns */}
      {(turns.length > 0 || streamDraft) && (
        <div className="space-y-5 max-h-[540px] overflow-y-auto pr-1">
          {turns.map((t, idx) => (
            <div key={idx} className={t.role === 'user' ? 'flex justify-end' : ''}>
              {t.role === 'user' ? (
                <div className="max-w-[85%] rounded-xl bg-[#1c2331] border border-[#2a3448] px-5 py-3.5 text-[15px] leading-relaxed text-[#f2f5fa] whitespace-pre-wrap">
                  {t.content}
                </div>
              ) : (
                <div className="rounded-xl bg-[#0e1116] border border-[#1f2531] px-6 py-4">
                  <MarkdownView content={t.content} />
                </div>
              )}
            </div>
          ))}

          {streamDraft && (
            <div className="rounded-xl bg-[#0e1116] border border-[#2b3750] px-6 py-4">
              <MarkdownView content={streamDraft} />
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-[#291518] border border-[#5a262c] text-sm text-[#f2a2aa]">
          {errorMsg}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-end gap-3 pt-2"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          rows={2}
          placeholder="Ask about implications, missing context, or share your view on this news..."
          className="flex-1 resize-none rounded-xl bg-[#0d1015] border border-[#242a36] px-4 py-3 text-[15px] text-white placeholder-[#6d7687] focus:outline-none focus:border-[#4c6ef5]"
        />
        {streaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            aria-label="Stop response"
            className="px-4 py-3.5 rounded-xl bg-[#2d1c23] border border-[#5f3542] text-[#f3a6ad] hover:bg-[#3a2530] cursor-pointer"
          >
            <Square className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message"
            className="px-4 py-3.5 rounded-xl bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
}
