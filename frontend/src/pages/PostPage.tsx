import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, errorMessage, type Comment, type Post } from '../api.ts'
import { useAuth } from '../auth.tsx'
import PostCard from '../components/PostCard.tsx'
import { timeAgo } from '../time.ts'

export default function PostPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  // Remount per post and viewer so state (comments, purr status) starts fresh.
  return <PostView key={`${id}|${user?.id ?? ''}`} id={id} />
}

function PostView({ id }: { id: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [post, setPost] = useState<Post | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.post(id), api.comments(id)])
      .then(([p, c]) => {
        if (cancelled) return
        setPost(p.post)
        setComments(c.items)
        setNextCursor(c.nextCursor)
      })
      .catch((err) => !cancelled && setError(errorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [id])

  const loadMore = async () => {
    try {
      const page = await api.comments(id, nextCursor)
      setComments((prev) => [...prev, ...page.items])
      setNextCursor(page.nextCursor)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!body.trim()) return
    setSending(true)
    try {
      const { comment } = await api.addComment(id, body)
      // Only append locally when every comment is loaded; otherwise "Load more" will fetch it.
      if (!nextCursor) setComments((prev) => [...prev, comment])
      setPost((p) => (p ? { ...p, commentCount: p.commentCount + 1 } : p))
      setBody('')
    } catch (err) {
      alert(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  const removeComment = async (commentId: string) => {
    if (!confirm('Delete this comment?')) return
    try {
      await api.deleteComment(commentId)
      setComments((prev) => prev.filter((c) => c.id !== commentId))
      setPost((p) => (p ? { ...p, commentCount: Math.max(0, p.commentCount - 1) } : p))
    } catch (err) {
      alert(errorMessage(err))
    }
  }

  const removePost = async () => {
    if (!post || !confirm('Delete this post permanently?')) return
    try {
      await api.deletePost(post.id)
      navigate(`/cats/${post.cat.id}`)
    } catch (err) {
      alert(errorMessage(err))
    }
  }

  if (error) return <p className="error">{error}</p>
  if (!post) return <p className="center muted">Loading…</p>

  return (
    <div className="stack">
      <PostCard post={post} onChange={setPost} linkImage={false} />
      {user?.id === post.author.id && (
        <div className="right">
          <button type="button" className="btn btn-danger" onClick={removePost}>
            Delete post
          </button>
        </div>
      )}

      <section className="card comments" aria-label="Comments">
        <h2>Comments</h2>
        {comments.length === 0 && <p className="muted">No comments yet.</p>}
        <ul>
          {comments.map((c) => (
            <li key={c.id} className="comment">
              <div>
                <strong>@{c.author.username}</strong> <span className="comment-body">{c.body}</span>
                <div className="muted small">{timeAgo(c.createdAt)}</div>
              </div>
              {user?.id === c.author.id && (
                <button type="button" className="link-btn" onClick={() => removeComment(c.id)} aria-label="Delete comment">
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
        {nextCursor && (
          <button type="button" className="btn btn-ghost" onClick={loadMore}>
            Load more comments
          </button>
        )}
        {user ? (
          <form className="comment-form" onSubmit={submit}>
            <input
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Add a comment…"
              maxLength={1000}
              aria-label="Comment"
            />
            <button type="submit" className="btn" disabled={sending || !body.trim()}>
              Send
            </button>
          </form>
        ) : (
          <p className="muted">
            <Link to="/login">Log in</Link> to comment.
          </p>
        )}
      </section>
    </div>
  )
}
