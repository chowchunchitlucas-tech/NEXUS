import { BookMarked, ExternalLink, Pin, Plus, Search, Sparkles, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../components/MarkdownView';
import { SCENERY } from '../config/scenery';
import { useAuth } from '../context/AuthContext';
import { useNexus } from '../context/NexusContext';
import { streamAISSE } from '../services/aiClient';
import {
  deleteVaultItem,
  listVaultItems,
  saveToKnowledgeVault,
  updateVaultItem,
} from '../services/firestoreService';
import type { KnowledgeVaultItem, VaultItemType } from '../types/nexus';

function retrieveTopVaultItems(items: KnowledgeVaultItem[], query: string): KnowledgeVaultItem[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  if (tokens.length === 0) return items.slice(0, 6);

  return items
    .map((item) => {
      const text = `${item.title} ${item.collection} ${item.tags.join(' ')} ${item.content}`.toLowerCase();
      const score =
        tokens.reduce((sum, tok) => (text.includes(tok) ? sum + 1 : sum), 0) + (item.pinned ? 0.5 : 0);
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.item);
}

export function KnowledgeVaultModule() {
  const { user } = useAuth();
  const { setActiveContextSummary, notify } = useNexus();

  const [items, setItems] = useState<KnowledgeVaultItem[]>([]);
  const [activeItem, setActiveItem] = useState<KnowledgeVaultItem | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'date' | 'type'>('date');

  const [showComposer, setShowComposer] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<VaultItemType>('note');
  const [newCollection, setNewCollection] = useState('General');
  const [newTags, setNewTags] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');

  const [vaultQuery, setVaultQuery] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [retrievedCount, setRetrievedCount] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadItems = async () => {
    if (!user) return;
    const list = await listVaultItems(user.uid);
    setItems(list);
    if (!activeItem && list.length > 0) {
      setActiveItem(list[0]);
    }
  };

  useEffect(() => {
    void loadItems();
  }, [user]);

  useEffect(() => {
    setActiveContextSummary(
      activeItem
        ? `Module: Knowledge Vault\nViewing Item: ${activeItem.title} (${activeItem.itemType})\nCollection: ${activeItem.collection}`
        : `Module: Knowledge Vault — ${items.length} private saved records.`,
    );
  }, [activeItem, items.length, setActiveContextSummary]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTitle.trim() || !newContent.trim()) return;
    const tags = newTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const id = await saveToKnowledgeVault(user.uid, {
      title: newTitle.trim(),
      itemType: newType,
      collection: newCollection.trim() || 'General',
      tags,
      content: newContent.trim(),
      sourceUrl: newSourceUrl.trim(),
      sourceModule: 'vault',
    });
    setShowComposer(false);
    setNewTitle('');
    setNewContent('');
    setNewTags('');
    setNewSourceUrl('');
    const list = await listVaultItems(user.uid);
    setItems(list);
    const created = list.find((i) => i.id === id);
    if (created) setActiveItem(created);
  };

  const handleAskVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultQuery.trim() || askLoading) return;
    const matched = retrieveTopVaultItems(items, vaultQuery);
    setRetrievedCount(matched.length);
    setAskAnswer('');
    setAskLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    await streamAISSE(
      '/api/ai/vault/ask',
      {
        question: vaultQuery.trim(),
        snippets: matched.map((m) => ({
          id: m.id,
          title: m.title,
          itemType: m.itemType,
          collection: m.collection,
          content: m.content.slice(0, 3000),
        })),
      },
      {
        onChunk: (chunk) => {
          accumulated += chunk;
          setAskAnswer(accumulated);
        },
        onDone: () => setAskLoading(false),
        onError: (msg) => {
          setAskLoading(false);
          notify(msg, 'error');
        },
      },
      controller.signal,
    );
  };

  const filtered = items
    .filter((item) => {
      if (typeFilter !== 'all' && item.itemType !== typeFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.collection.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q)) ||
        item.content.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sortBy === 'type') return a.itemType.localeCompare(b.itemType);
      return 0;
    });

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <section className="relative rounded-xl overflow-hidden border border-[#212733] p-6 sm:p-8">
        <img
          src={SCENERY.vaultForest}
          alt="Quiet bamboo and cedar path"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/80 to-[#0b0d10]/45" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-editorial text-3xl font-medium text-white">Knowledge Vault</h1>
            <p className="text-sm text-[#b9c2d1]">
              Your private archive of research, debates, venture dossiers, reflections, and primary sources.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowComposer((v) => !v)}
            className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{showComposer ? 'Close Note Editor' : 'New Note / Link'}</span>
          </button>
        </div>
      </section>

      {/* Ask Your Vault (Selective Retrieval) */}
      <section className="bg-[#12151b] border border-[#212733] rounded-xl p-5 space-y-3">
        <form onSubmit={(e) => void handleAskVault(e)} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Sparkles className="w-4 h-4 text-[#748ffc] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={vaultQuery}
              onChange={(e) => setVaultQuery(e.target.value)}
              placeholder="Ask a question across your saved notes, debates, research, or ideas..."
              className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] pl-10 pr-4 py-2 text-sm text-white placeholder-[#687182] focus:outline-none focus:border-[#4c6ef5]"
            />
          </div>
          {askLoading ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-4 py-2 rounded-lg bg-[#2d1c23] border border-[#5f3542] text-xs text-[#f3a6ad] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!vaultQuery.trim()}
              className="px-4 py-2 rounded-lg bg-[#1e2636] hover:bg-[#273146] border border-[#303b52] disabled:opacity-40 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
            >
              Ask Knowledge Vault
            </button>
          )}
        </form>

        {askAnswer && (
          <div className="pt-3 border-t border-[#1d222c] space-y-2">
            <p className="text-[11px] text-[#7c8596]">
              Retrieved {retrievedCount} relevant {retrievedCount === 1 ? 'entry' : 'entries'} from your private vault
            </p>
            <MarkdownView content={askAnswer} />
          </div>
        )}
      </section>

      {showComposer && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bg-[#12151b] border border-[#262e3d] rounded-xl p-6 space-y-4"
        >
          <h2 className="font-editorial text-lg font-medium text-white">Create Vault Entry</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title..."
              required
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as VaultItemType)}
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white"
            >
              <option value="note">Personal Note</option>
              <option value="research">Research</option>
              <option value="debate">Debate</option>
              <option value="business_idea">Business Idea</option>
              <option value="news">News</option>
              <option value="reflection">Reflection</option>
              <option value="link">Important Link</option>
            </select>
            <input
              type="text"
              value={newCollection}
              onChange={(e) => setNewCollection(e.target.value)}
              placeholder="Collection / Folder"
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white"
            />
            <input
              type="url"
              value={newSourceUrl}
              onChange={(e) => setNewSourceUrl(e.target.value)}
              placeholder="Source URL (optional https://...)"
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-3 py-2 text-xs text-white"
            />
          </div>
          <textarea
            rows={5}
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Write Markdown notes or paste reference content..."
            required
            className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] p-3 text-sm text-white"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#4c6ef5] hover:bg-[#3b5bdb] text-white text-xs font-medium cursor-pointer"
          >
            Save to Knowledge Vault
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* List & Search */}
        <aside className="lg:col-span-5 bg-[#12151b] border border-[#212733] rounded-xl p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#757f90] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search titles, tags, or content..."
              className="w-full rounded-lg bg-[#0d1015] border border-[#242a36] pl-9 pr-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="flex-1 rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-1.5 text-xs text-[#dce1ea]"
            >
              <option value="all">All Categories</option>
              <option value="research">Research</option>
              <option value="debate">Debates</option>
              <option value="business_idea">Business Ideas</option>
              <option value="news">News</option>
              <option value="note">Notes</option>
              <option value="reflection">Reflections</option>
              <option value="conversation">Conversations</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'date' | 'type')}
              className="rounded-lg bg-[#0d1015] border border-[#242a36] px-2.5 py-1.5 text-xs text-[#dce1ea]"
            >
              <option value="date">Recent</option>
              <option value="type">By Type</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <p className="text-xs text-[#7c8596] py-8 text-center">No matching entries in your Knowledge Vault.</p>
          ) : (
            <div className="divide-y divide-[#1a1f28] max-h-[520px] overflow-y-auto">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveItem(item)}
                  className={`w-full text-left py-3 px-2.5 rounded-lg transition-colors cursor-pointer ${
                    activeItem?.id === item.id ? 'bg-[#1b2230]' : 'hover:bg-[#161a23]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white truncate">{item.title}</span>
                    {item.pinned && <Pin className="w-3.5 h-3.5 text-[#748ffc] shrink-0" />}
                  </div>
                  <p className="text-xs text-[#7c8596] mt-0.5 truncate">
                    {item.collection} · {item.itemType}
                    {item.tags.length > 0 ? ` · ${item.tags.join(', ')}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Viewer & Editor */}
        <section className="lg:col-span-7 bg-[#12151b] border border-[#212733] rounded-xl p-6 space-y-4 min-h-[480px]">
          {!activeItem ? (
            <div className="py-20 text-center space-y-2">
              <BookMarked className="w-7 h-7 text-[#6d7687] mx-auto" />
              <p className="text-sm text-[#aeb7c4]">Select an entry to read, edit, or pin.</p>
            </div>
          ) : (
            <>
              <div className="border-b border-[#1d222c] pb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-[#808a9c]">
                    {activeItem.collection} · {activeItem.itemType}
                    {activeItem.tags.length > 0 ? ` · ${activeItem.tags.join(', ')}` : ''}
                  </p>
                  <h2 className="font-editorial text-xl font-medium text-white mt-1">{activeItem.title}</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeItem.sourceUrl && (
                    <a
                      href={activeItem.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 rounded-lg bg-[#1a202c] border border-[#2b3344] text-[#748ffc]"
                      title="Open original URL"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      if (!user) return;
                      const nextPinned = !activeItem.pinned;
                      await updateVaultItem(user.uid, activeItem.id, { pinned: nextPinned });
                      setActiveItem({ ...activeItem, pinned: nextPinned });
                      await loadItems();
                    }}
                    className={`p-2 rounded-lg border cursor-pointer ${
                      activeItem.pinned
                        ? 'bg-[#252d3d] border-[#425270] text-[#748ffc]'
                        : 'bg-[#1a202c] border-[#2b3344] text-[#9aa3b2]'
                    }`}
                    title={activeItem.pinned ? 'Unpin' : 'Pin'}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!user) return;
                      await deleteVaultItem(user.uid, activeItem.id);
                      setActiveItem(null);
                      await loadItems();
                    }}
                    className="p-2 rounded-lg bg-[#1a202c] border border-[#2b3344] text-[#9aa3b2] hover:text-[#f08c8c] cursor-pointer"
                    title="Delete item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <MarkdownView content={activeItem.content} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
