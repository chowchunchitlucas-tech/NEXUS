import { Compass, ExternalLink, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import {
  deleteSearchHistoryItem,
  listSearchHistory,
  saveSearchHistory,
} from '../services/firestoreService';
import type { SearchHistoryItem } from '../types/nexus';

type SearchEngine = 'google' | 'scholar' | 'news';

function buildSearchUrl(query: string, engine: SearchEngine): string {
  const encoded = encodeURIComponent(query.trim());
  if (engine === 'scholar') return `https://scholar.google.com/scholar?q=${encoded}`;
  if (engine === 'news') return `https://news.google.com/search?q=${encoded}`;
  return `https://www.google.com/search?q=${encoded}`;
}

export function GoogleSearchModule() {
  const { user } = useAuth();
  const { setActiveContextSummary, handoffToResearch } = useNexus();

  const [query, setQuery] = useState('');
  const [engine, setEngine] = useState<SearchEngine>('google');
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [lastLaunched, setLastLaunched] = useState<{ query: string; url: string; engine: SearchEngine } | null>(null);
  const anchorRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    setActiveContextSummary('Module: Google Search — Ordinary web search launcher with private query history.');
  }, [setActiveContextSummary]);

  const loadHistory = async () => {
    if (!user) return;
    const list = await listSearchHistory(user.uid);
    setHistory(list);
  };

  useEffect(() => {
    void loadHistory();
  }, [user]);

  const executeSearch = async (customQuery?: string, customEngine?: SearchEngine) => {
    const q = (customQuery ?? query).trim();
    const eng = customEngine ?? engine;
    if (!q || !user) return;

    const targetUrl = buildSearchUrl(q, eng);
    setLastLaunched({ query: q, url: targetUrl, engine: eng });

    // Trigger external browser tab via real anchor element (avoids window.open)
    if (anchorRef.current) {
      anchorRef.current.href = targetUrl;
      anchorRef.current.click();
    }

    await saveSearchHistory(user.uid, q, eng);
    await loadHistory();
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    await deleteSearchHistoryItem(user.uid, id);
    setHistory((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-12">
      <header className="space-y-1.5 border-b border-[#1d222b] pb-5">
        <h1 className="font-editorial text-3xl font-medium text-white">Google Search</h1>
        <p className="text-sm text-[#95a0b2]">
          Direct web search with private per-account history. Distinct from AI Research and Knowledge Vault synthesis.
        </p>
      </header>

      {/* Hidden safe anchor used to launch external search tab cleanly */}
      <a
        ref={anchorRef}
        href="https://www.google.com"
        target="_blank"
        rel="noopener noreferrer"
        className="hidden"
        aria-hidden="true"
      >
        Launch Google Search
      </a>

      <section className="bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#161a22] rounded-lg border border-[#232936]">
            {(
              [
                { id: 'google', label: 'Google Web' },
                { id: 'scholar', label: 'Google Scholar' },
                { id: 'news', label: 'Google News' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEngine(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  engine === opt.id ? 'bg-[#252d3d] text-white' : 'text-[#8c95a6] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch();
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#757f90] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the web via Google..."
              className="w-full rounded-lg bg-[#0d1015] border border-[#252b38] pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
          </div>
          <button
            type="submit"
            disabled={!query.trim()}
            className="px-5 py-2.5 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] disabled:opacity-40 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <span>Search Google</span>
            <ExternalLink className="w-4 h-4" />
          </button>
        </form>

        <p className="text-xs text-[#7a8496] leading-relaxed">
          Ordinary Google Search opens real Google results directly in a new browser tab. To run a multi-source AI
          synthesis instead, hand your query off to AI Research.
        </p>

        {lastLaunched && (
          <div className="p-4 rounded-lg bg-[#161b24] border border-[#262e3d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-[#8b95a7]">Last search query ({lastLaunched.engine})</p>
              <p className="text-sm font-medium text-white truncate">{lastLaunched.query}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <a
                href={lastLaunched.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#222938] hover:bg-[#2c3547] text-xs font-medium text-white"
              >
                <span>Open Results Tab</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => handoffToResearch(lastLaunched.query)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1a202c] border border-[#2b3344] text-xs text-[#aeb7c4] hover:text-white cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-[#748ffc]" />
                <span>Send to AI Research</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-editorial text-lg font-medium text-white">Private Search History</h2>
          <span className="text-xs text-[#7c8596]">{history.length} saved queries</span>
        </div>

        {history.length === 0 ? (
          <p className="text-sm text-[#7a8496]">Your search history is private and currently empty.</p>
        ) : (
          <div className="divide-y divide-[#1b2029]">
            {history.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setQuery(item.query);
                    setEngine(item.engine);
                    void executeSearch(item.query, item.engine);
                  }}
                  className="flex-1 text-left text-sm text-[#d4dae4] hover:text-white truncate cursor-pointer"
                >
                  {item.query}
                  <span className="ml-2 text-xs text-[#757f90]">· {item.engine}</span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handoffToResearch(item.query)}
                    className="text-xs text-[#748ffc] hover:underline cursor-pointer"
                  >
                    AI Research
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Delete search item"
                    className="p-1 text-[#757f90] hover:text-[#f08c8c] cursor-pointer"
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
  );
}
