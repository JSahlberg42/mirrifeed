import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { errorMessage, type Page, type Post } from '../api.ts'
import PostCard from './PostCard.tsx'

interface Props {
  /** Loads one page of posts. Give the list a new `key` to reload from the start. */
  load: (cursor: string | null) => Promise<Page<Post>>
  empty: ReactNode
  grid?: boolean
}

export default function PostList({ load, empty, grid = false }: Props) {
  const [posts, setPosts] = useState<Post[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    load(null)
      .then((page) => {
        if (cancelled) return
        setPosts(page.items)
        setCursor(page.nextCursor)
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [load])

  const loadMore = useCallback(async () => {
    if (!cursor) return
    setLoading(true)
    try {
      const page = await load(cursor)
      setPosts((prev) => [...prev, ...page.items.filter((p) => !prev.some((q) => q.id === p.id))])
      setCursor(page.nextCursor)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [cursor, load])

  const update = (post: Post) => setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)))

  return (
    <>
      {error && <p className="error">{error}</p>}
      {!loading && !error && posts.length === 0 && <div className="empty">{empty}</div>}
      {grid ? (
        <div className="grid">
          {posts.map((post) => (
            <Link key={post.id} to={`/posts/${post.id}`} className="grid-item">
              <img src={post.imageUrl} alt={post.caption || 'Cat photo'} loading="lazy" />
              <span className="grid-purrs">😻 {post.purrCount}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="stack">
          {posts.map((post) => (
            <PostCard key={post.id} post={post} onChange={update} />
          ))}
        </div>
      )}
      {loading && <p className="center muted">Loading…</p>}
      {!loading && cursor && (
        <div className="center">
          <button type="button" className="btn btn-ghost" onClick={loadMore}>
            Load more
          </button>
        </div>
      )}
    </>
  )
}
