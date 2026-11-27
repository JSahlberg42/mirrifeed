import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api.ts'
import PostList from '../components/PostList.tsx'
import { useAuth } from '../auth.tsx'

export default function FeedPage() {
  const { tag } = useParams()
  const { user } = useAuth()
  const [tags, setTags] = useState<{ name: string; postCount: number }[]>([])

  useEffect(() => {
    api
      .tags()
      .then((res) => setTags(res.items))
      .catch(() => setTags([]))
  }, [])

  const load = useCallback((cursor: string | null) => api.feed({ cursor, tag }), [tag])

  return (
    <>
      <div className="page-head">
        <h1>{tag ? `#${tag}` : 'Fresh cats'}</h1>
        {tag && (
          <Link to="/" className="btn btn-ghost">
            Clear filter
          </Link>
        )}
      </div>
      {tags.length > 0 && (
        <nav className="chips" aria-label="Popular tags">
          {tags.map((t) => (
            <Link
              key={t.name}
              to={t.name === tag ? '/' : `/tags/${encodeURIComponent(t.name)}`}
              className={`chip ${t.name === tag ? 'chip-on' : ''}`}
            >
              #{t.name} <span className="muted">{t.postCount}</span>
            </Link>
          ))}
        </nav>
      )}
      {/* Reload when the tag filter or the viewer (purr state) changes. */}
      <PostList
        key={`${tag ?? ''}|${user?.id ?? ''}`}
        load={load}
        empty={
          <>
            <p>No cat photos here yet. 😿</p>
            {user ? <Link to="/new">Share the first one!</Link> : <Link to="/register">Join and share yours!</Link>}
          </>
        }
      />
    </>
  )
}
