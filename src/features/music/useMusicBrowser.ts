import { useEffect, useRef, useState } from 'react';
import { browseMusic, searchMusic } from '../../core/platform/music';
import type { MusicItem, MusicPage, SearchKind } from '../../core/music/types';

interface SearchResult { query: string; kind: SearchKind; page: MusicPage }
interface CollectionResult { item: MusicItem; page: MusicPage }
const MAX_LOADED = 1000;

export function useMusicBrowser() {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchKind>('songs');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [collection, setCollection] = useState<CollectionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const retryRequest = useRef<(() => void) | null>(null);
  useEffect(() => () => { sequence.current += 1; }, []);

  function cancel() {
    sequence.current += 1;
    retryRequest.current = null;
    setBusy(false);
    setError(null);
  }
  async function request<T>(work: () => Promise<T>, accept: (value: T) => void) {
    retryRequest.current = () => { void request(work, accept); };
    const token = ++sequence.current;
    setBusy(true);
    setError(null);
    try {
      const value = await work();
      if (sequence.current === token) accept(value);
    } catch (error) {
      if (sequence.current === token) setError(error instanceof Error ? error.message : 'Music unavailable');
    } finally {
      if (sequence.current === token) setBusy(false);
    }
  }
  function search() {
    if (!query.trim()) return;
    const submitted = query.trim();
    setCollection(null);
    setResult(null);
    void request(() => searchMusic(submitted, kind), (page) => setResult({ query: submitted, kind, page }));
  }
  function open(item: MusicItem) {
    if (item.kind === 'song') return;
    const collectionKind = item.kind;
    // Set immediately so a failed read can be retried without losing its identity.
    setCollection({ item, page: { items: [], continuation: null } });
    void request(() => browseMusic(item.id, collectionKind), (page) => setCollection({ item, page }));
  }
  function back() { cancel(); setCollection(null); }
  function changeKind(value: SearchKind) {
    cancel(); setKind(value); setResult(null); setCollection(null);
  }
  function loadMore() {
    const current = collection ?? result;
    if (!current?.page.continuation || current.page.items.length > MAX_LOADED - 200) return;
    const cursor = current.page.continuation;
    function append(page: MusicPage): MusicPage {
      return { items: [...current!.page.items, ...page.items],
        continuation: page.continuation === cursor ? null : page.continuation };
    }
    if (collection && collection.item.kind !== 'song') {
      const selected = collection;
      const collectionKind = collection.item.kind;
      void request(() => browseMusic(selected.item.id, collectionKind, cursor),
        (page) => setCollection({ ...selected, page: append(page) }));
    } else if (result) {
      const selected = result;
      void request(() => searchMusic(selected.query, selected.kind, cursor),
        (page) => setResult({ ...selected, page: append(page) }));
    }
  }
  const page = collection?.page ?? result?.page ?? null;
  return {
    query, setQuery, kind, changeKind, result, collection, busy, error, search, open, back,
    cancel, loadMore, page, retry: () => retryRequest.current?.(),
    atLimit: (page?.items.length ?? 0) > MAX_LOADED - 200,
  };
}
