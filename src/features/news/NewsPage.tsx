import { useState, useEffect } from 'react'
import { Bookmark, BookmarkCheck, Circle, RefreshCw, TrendingUp, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/useToast'

// ─── Types ───────────────────────────────────────────────
type Category = 'AI & ML' | 'Product Launches' | 'Framework Updates' | 'Security' | 'Industry News' | 'Problems & Outages'

interface Article {
  id: string
  headline: string
  source: string
  publishedAt: Date
  category: Category
  summary: string
  read: boolean
  bookmarked: boolean
  trending?: boolean
  url?: string
}

// ─── Mock Data ────────────────────────────────────────────
const now = new Date()
const minsAgo = (n: number) => new Date(now.getTime() - n * 60000)

const INITIAL_ARTICLES: Article[] = [
  { id: '1', headline: 'Claude 4 Sets New Benchmark in Coding Tasks', source: 'TechCrunch', publishedAt: minsAgo(15), category: 'AI & ML', summary: 'Anthropic\'s latest Claude 4 model achieves 94.3% on HumanEval, outperforming GPT-4 and Gemini Ultra in multi-step coding tasks. The model also demonstrates improved context retention over 200K tokens.', read: false, bookmarked: false, trending: true },
  { id: '2', headline: 'React 20 Introduces Compiler by Default', source: 'Vercel Blog', publishedAt: minsAgo(42), category: 'Framework Updates', summary: 'The React team announced that v20 will ship the React Compiler (formerly React Forget) enabled by default. Early benchmarks show 40% reduction in unnecessary re-renders with zero code changes.', read: false, bookmarked: true, trending: true },
  { id: '3', headline: 'Critical Zero-Day Found in npm Package Supply Chain', source: 'Bleeping Computer', publishedAt: minsAgo(80), category: 'Security', summary: 'A critical vulnerability CVE-2025-4821 discovered in a widely-used npm package affected over 3 million downloads. The package executed malicious code during post-install hooks. Patch released.', read: false, bookmarked: false, trending: true },
  { id: '4', headline: 'Google DeepMind Releases Open-Source Video Generation Model', source: 'The Verge', publishedAt: minsAgo(120), category: 'AI & ML', summary: 'DeepMind\'s Lumiere 2.0, now open-sourced, generates 4K video from text prompts. The model uses a diffusion-based architecture with spatial-temporal attention and runs on consumer GPUs.', read: true, bookmarked: false },
  { id: '5', headline: 'Vite 7.0 Drops CommonJS Support Entirely', source: 'Dev.to', publishedAt: minsAgo(180), category: 'Framework Updates', summary: 'Vite 7 marks a significant leap forward by fully embracing ESM and dropping CJS support. Build times improve by an average of 28% in projects that have already migrated to ESM.', read: false, bookmarked: false },
  { id: '6', headline: 'Stripe Raises Series K at $95B Valuation', source: 'Bloomberg', publishedAt: minsAgo(220), category: 'Industry News', summary: 'Payment giant Stripe closes a $3.5B funding round, the largest in fintech history. The company processed $1.4T in payments last year and is eyeing an IPO in late 2026.', read: false, bookmarked: true },
  { id: '7', headline: 'AWS us-east-1 Outage Impacts Thousands of Services', source: 'AWS Status', publishedAt: minsAgo(260), category: 'Problems & Outages', summary: 'A configuration error in AWS Route 53 caused widespread connectivity issues across us-east-1 for approximately 2 hours. Services including Lambda, S3, and CloudFront were impacted.', read: true, bookmarked: false },
  { id: '8', headline: 'TypeScript 5.8 Adds Pattern Matching Proposal', source: 'Microsoft Blog', publishedAt: minsAgo(320), category: 'Framework Updates', summary: 'TypeScript 5.8 ships with an experimental implementation of the TC39 pattern matching proposal, allowing exhaustive match expressions. The feature significantly reduces switch boilerplate.', read: false, bookmarked: false },
  { id: '9', headline: 'OpenAI Releases GPT-4.5-mini for API Users', source: 'OpenAI Blog', publishedAt: minsAgo(400), category: 'Product Launches', summary: 'OpenAI launched GPT-4.5-mini, a distilled model that offers 90% of GPT-4\'s capability at 15% of the cost. Input tokens cost $0.075/M and output $0.30/M.', read: true, bookmarked: false },
  { id: '10', headline: 'Figma Acquires Diagram Tool Whimsical', source: 'Product Hunt', publishedAt: minsAgo(480), category: 'Product Launches', summary: 'Figma acquires flowcharting and mind-mapping platform Whimsical in a deal worth $340M. The acquisition brings structured diagram tools directly into Figma\'s design workflow.', read: false, bookmarked: false },
  { id: '11', headline: 'Edge Runtime Now Supports Node.js APIs Natively', source: 'Cloudflare Blog', publishedAt: minsAgo(560), category: 'Framework Updates', summary: 'Cloudflare Workers now supports Node.js built-in APIs including fs, path, crypto, and stream. This eliminates the need for polyfills and dramatically reduces bundle sizes.', read: false, bookmarked: true },
  { id: '12', headline: 'GitHub Copilot Workspace Goes GA', source: 'GitHub Blog', publishedAt: minsAgo(650), category: 'Product Launches', summary: 'GitHub Copilot Workspace, the AI-first developer environment that lets you go from issue to pull request entirely in natural language, is now generally available for all GitHub Enterprise customers.', read: true, bookmarked: false },
  { id: '13', headline: 'Rust Surpasses Go in StackOverflow Developer Survey 2025', source: 'StackOverflow', publishedAt: minsAgo(720), category: 'Industry News', summary: 'For the third year running, Rust tops the "most loved language" category in StackOverflow\'s annual survey, while Go growth has plateaued. Python remains most used overall.', read: false, bookmarked: false },
  { id: '14', headline: 'Critical RCE Vulnerability in Apache Kafka Patched', source: 'InfoSecurity Magazine', publishedAt: minsAgo(820), category: 'Security', summary: 'Apache released an emergency patch for CVE-2025-5209, a remote code execution vulnerability in Kafka\'s JMX implementation. All versions prior to 3.8.2 are affected. Update immediately.', read: true, bookmarked: true },
  { id: '15', headline: 'Next.js 16 Partial Prerendering is Production Ready', source: 'Vercel Blog', publishedAt: minsAgo(900), category: 'Framework Updates', summary: 'Next.js 16 graduates Partial Prerendering (PPR) to stable. PPR allows static shells with dynamic holes, eliminating the full-page dynamic rendering penalty. Performance gains up to 70% on TTI.', read: false, bookmarked: false },
]

const AUTO_ARTICLE: Article = {
  id: 'auto', headline: 'Bun 2.0 Achieves Full Node.js Compatibility', source: 'Bun.sh',
  publishedAt: new Date(), category: 'Framework Updates',
  summary: 'Bun 2.0 claims 100% Node.js API compatibility and ships with a built-in test runner, bundler, and package manager. Early benchmarks show 3x faster cold start times than Node 22.',
  read: false, bookmarked: false,
}

const CATEGORIES: Category[] = ['AI & ML', 'Product Launches', 'Framework Updates', 'Security', 'Industry News', 'Problems & Outages']

const CATEGORY_COLORS: Record<Category, { bg: string; text: string }> = {
  'AI & ML':           { bg: 'bg-purple-500/20', text: 'text-purple-400' },
  'Product Launches':  { bg: 'bg-blue-500/20', text: 'text-blue-400' },
  'Framework Updates': { bg: 'bg-green-500/20', text: 'text-green-400' },
  'Security':          { bg: 'bg-red-500/20', text: 'text-red-400' },
  'Industry News':     { bg: 'bg-orange-500/20', text: 'text-orange-400' },
  'Problems & Outages':{ bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
}

function timeAgo(date: Date): string {
  const diff = Math.floor((Date.now() - date.getTime()) / 60000)
  if (diff < 1) return 'just now'
  if (diff < 60) return `${diff}m ago`
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`
  return `${Math.floor(diff / 1440)}d ago`
}

// ─── Article Card ─────────────────────────────────────────
function ArticleCard({ article, onRead, onBookmark, expanded, onExpand, large = false }:
  { article: Article; onRead: () => void; onBookmark: () => void; expanded: boolean; onExpand: () => void; large?: boolean }) {
  const cc = CATEGORY_COLORS[article.category]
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
            <span className={cn('text-[10px] font-medium px-2 py-0.5 rounded-full', cc.bg, cc.text)}>{article.category}</span>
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
        <button onClick={e => { e.stopPropagation(); onBookmark() }} className="shrink-0 mt-0.5 transition-colors">
          {article.bookmarked
            ? <BookmarkCheck size={15} className="text-brand-400" />
            : <Bookmark size={15} className="text-white/20 hover:text-white/60" />}
        </button>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────
export function NewsPage() {
  const [articles, setArticles] = useState<Article[]>(INITIAL_ARTICLES)
  const [activeCategories, setActiveCategories] = useState<Set<Category>>(new Set())
  const [showUnread, setShowUnread] = useState(false)
  const [showBookmarked, setShowBookmarked] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const { info } = useToast()

  // Auto-refresh: add a new article every 60s
  useEffect(() => {
    const timer = setTimeout(() => {
      setArticles(p => {
        if (p.find(a => a.id === 'auto')) return p
        info('New article', AUTO_ARTICLE.headline)
        return [{ ...AUTO_ARTICLE, publishedAt: new Date() }, ...p]
      })
    }, 60000)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleCategory = (cat: Category) => {
    setActiveCategories(p => {
      const next = new Set(p)
      next.has(cat) ? next.delete(cat) : next.add(cat)
      return next
    })
  }

  const markRead = (id: string) => setArticles(p => p.map(a => a.id === id ? { ...a, read: true } : a))
  const toggleBookmark = (id: string) => setArticles(p => p.map(a => a.id === id ? { ...a, bookmarked: !a.bookmarked } : a))
  const markAllRead = () => { setArticles(p => p.map(a => ({ ...a, read: true }))); info('All articles marked as read') }

  const filtered = articles.filter(a => {
    if (activeCategories.size > 0 && !activeCategories.has(a.category)) return false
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
          <h1 className="page-title">Tech News Feed</h1>
          <p className="text-white/40 text-sm mt-0.5">{articles.length} articles · {unreadCount} unread</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={markAllRead} className="btn-secondary text-xs flex items-center gap-1.5">
            <RefreshCw size={12} /> Mark all read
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
      {filtered.length === 0 ? (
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
