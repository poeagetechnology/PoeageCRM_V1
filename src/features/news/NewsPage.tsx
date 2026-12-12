import { useEffect, useState } from 'react'
import { Bookmark, BookmarkCheck, CheckCheck, Circle, ExternalLink, RefreshCw, TrendingUp, Clock, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/useToast'
import { newsService, type LiveNewsArticle, type NewsRegion } from '@/services/newsService'

// ─── Types ───────────────────────────────────────────────
type Category = NewsRegion

const CATEGORIES: Category[] = ['Tamil Nadu', 'International']

const CATEGORY_COLORS: Record<Category, { bg: string; text: string }> = {
  'Tamil Nadu': { bg: 'bg-orange-500/20', text: 'text-orange-400' },
  International: { bg: 'bg-blue-500/20', text: 'text-blue-400' },
}

const storedIds = (key: string): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

const rememberId = (key: string, id: string, on: boolean) => {
  const ids = storedIds(key).filter(stored => stored !== id)
  // Old headlines drop out of the feed, so only recent choices are kept.
  localStorage.setItem(key, JSON.stringify((on ? [...ids, id] : ids).slice(-500)))
}

const READ_KEY = 'poeagecrm-news-read'
const BOOKMARK_KEY = 'poeagecrm-news-bookmarks'

function timeAgo(date: Date): string {
  const diff = Math.floor((Date.now() - date.getTime()) / 60000)
  if (diff < 1) return 'just now'
  if (diff < 60) return `${diff}m ago`
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`
  return `${Math.floor(diff / 1440)}d ago`
}

// ─── Article Card ─────────────────────────────────────────
function ArticleCard({ article, onRead, onBookmark, expanded, onExpand, large = false }:
  { article: LiveNewsArticle; onRead: () => void; onBookmark: () => void; expanded: boolean; onExpand: () => void; large?: boolean }) {
  const cc = CATEGORY_COLORS[article.region]
  return (
    <div
      className={cn('card p-4 transition-all cursor-pointer border',
        expanded ? 'border-brand-500/20' : 'border-transparent hover:border-white/10',
        !article.read && 'border-l-2 border-l-brand-500/50',
        large && 'p-5'
      )}
      onClick={() => { onExpand(); if (!article.read) onRead() }}
    >
      {large && article.trending && (
        <div className="flex items-center gap-1 mb-3">
          <TrendingUp size={11} className="text-orange-400" />
          <span className="text-[10px] text-orange-400 font-medium uppercase tracking-wider">Trending</span>
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className={cn('text-[10px] font-medium px-2 py-0.5 rounded-full', cc.bg, cc.text)}>{article.region}</span>
            {!article.read && <span className="w-1.5 h-1.5 rounded-full bg-brand-400" />}
          </div>
          <h3 className={cn('font-semibold leading-snug mb-1 transition-colors',
            large ? 'text-base text-white' : 'text-sm text-white/90',
            article.read && 'text-white/50'
          )}>{article.headline}</h3>
          <div className="flex items-center gap-2 text-[11px] text-white/30 mt-1">
            <span className="font-medium text-white/40">{article.source}</span>
            <span>·</span>
            <Clock size={9} />
            <span>{timeAgo(article.publishedAt)}</span>
          </div>
          {(expanded || large) && (
            <p className={cn('text-xs text-white/50 mt-2 leading-relaxed', large && 'text-sm text-white/60')}>{article.summary}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {article.url && (
            <a href={article.url} target="_blank" rel="noreferrer"
              onClick={e => e.stopPropagation()}
              className="text-white/20 hover:text-white/60 transition-colors"
              aria-label="Open full article">
              <ExternalLink size={14} />
            </a>
          )}
          <button onClick={e => { e.stopPropagation(); onBookmark() }} className="transition-colors">
            {article.bookmarked
              ? <BookmarkCheck size={15} className="text-brand-400" />
              : <Bookmark size={15} className="text-white/20 hover:text-white/60" />}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────
export function NewsPage() {
  const [articles, setArticles] = useState<LiveNewsArticle[]>([])
  const [activeCategories, setActiveCategories] = useState<Set<Category>>(new Set())
  const [showUnread, setShowUnread] = useState(false)
  const [showBookmarked, setShowBookmarked] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const { info, error: showError } = useToast()

  const loadNews = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const liveArticles = await newsService.getLiveNews()
      const read = new Set(storedIds(READ_KEY))
      const bookmarked = new Set(storedIds(BOOKMARK_KEY))
      setArticles(liveArticles.map(a => ({ ...a, read: read.has(a.id), bookmarked: bookmarked.has(a.id) })))
      if (liveArticles.length === 0) {
        showError('Live news unavailable', 'Check your connection or try again.')
      } else if (!silent) {
        info('News updated', `${liveArticles.length} live articles loaded`)
      }
    } catch {
      showError('Live news unavailable', 'Could not load the latest news feed.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadNews()
    const interval = window.setInterval(() => loadNews(true), 30 * 60 * 1000)
    return () => window.clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleCategory = (cat: Category) => {
    setActiveCategories(p => {
      const next = new Set(p)
      next.has(cat) ? next.delete(cat) : next.add(cat)
      return next
    })
  }

  const markRead = (id: string) => {
    rememberId(READ_KEY, id, true)
    setArticles(p => p.map(a => a.id === id ? { ...a, read: true } : a))
  }
  const toggleBookmark = (id: string) => {
    rememberId(BOOKMARK_KEY, id, !articles.find(a => a.id === id)?.bookmarked)
    setArticles(p => p.map(a => a.id === id ? { ...a, bookmarked: !a.bookmarked } : a))
  }
  const markAllRead = () => {
    articles.forEach(a => rememberId(READ_KEY, a.id, true))
    setArticles(p => p.map(a => ({ ...a, read: true })))
    info('All articles marked as read')
  }

  const filtered = articles.filter(a => {
    if (activeCategories.size > 0 && !activeCategories.has(a.region)) return false
    if (showUnread && a.read) return false
    if (showBookmarked && !a.bookmarked) return false
    return true
  })

  const trending = articles.filter(a => a.trending)
  const unreadCount = articles.filter(a => !a.read).length

  return (
    <div className="flex flex-col gap-6 animate-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Live News</h1>
          <p className="text-white/40 text-sm mt-0.5">{articles.length} articles · {unreadCount} unread</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => loadNews()} disabled={loading}
            className="btn-secondary text-xs flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button onClick={markAllRead} className="btn-secondary text-xs flex items-center gap-1.5">
            <CheckCheck size={12} /> Mark all read
          </button>
        </div>
      </div>

      {/* Trending Section */}
      {trending.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp size={14} className="text-orange-400" />
            <span className="text-sm font-semibold text-white">Trending Now</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {trending.map(a => (
              <ArticleCard key={a.id} article={a}
                onRead={() => markRead(a.id)} onBookmark={() => toggleBookmark(a.id)}
                expanded={expandedId === a.id} onExpand={() => setExpandedId(p => p === a.id ? null : a.id)}
                large
              />
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          {CATEGORIES.map(cat => {
            const cc = CATEGORY_COLORS[cat]
            const active = activeCategories.has(cat)
            return (
              <button key={cat} onClick={() => toggleCategory(cat)}
                className={cn('text-xs px-2.5 py-1 rounded-lg border transition-all',
                  active ? cn(cc.bg, cc.text, 'border-current/30') : 'border-white/10 text-white/40 hover:text-white hover:border-white/20'
                )}>
                {cat}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-1 ml-auto">
          <button onClick={() => setShowUnread(v => !v)}
            className={cn('text-xs px-2.5 py-1 rounded-lg border transition-all',
              showUnread ? 'bg-brand-500/15 border-brand-500/30 text-brand-400' : 'border-white/10 text-white/40 hover:text-white'
            )}>
            Unread {unreadCount > 0 && `(${unreadCount})`}
          </button>
          <button onClick={() => setShowBookmarked(v => !v)}
            className={cn('text-xs px-2.5 py-1 rounded-lg border transition-all',
              showBookmarked ? 'bg-brand-500/15 border-brand-500/30 text-brand-400' : 'border-white/10 text-white/40 hover:text-white'
            )}>
            Bookmarked
          </button>
        </div>
      </div>

      {/* Article List */}
      {loading ? (
        <div className="card p-12 flex flex-col items-center gap-3 text-center">
          <Loader2 size={32} className="animate-spin text-brand-400" />
          <div className="text-white/40 text-sm">Loading live news...</div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-12 flex flex-col items-center gap-3 text-center">
          <Circle size={32} className="text-white/10" />
          <div className="text-white/30 text-sm">No articles match your filters</div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.filter(a => !a.trending).map(a => (
            <ArticleCard key={a.id} article={a}
              onRead={() => markRead(a.id)} onBookmark={() => toggleBookmark(a.id)}
              expanded={expandedId === a.id} onExpand={() => setExpandedId(p => p === a.id ? null : a.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
