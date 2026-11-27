import { Link } from 'react-router-dom'
import type { Post } from '../api.ts'
import Avatar from './Avatar.tsx'
import Caption from './Caption.tsx'
import PurrButton from './PurrButton.tsx'
import { timeAgo } from '../time.ts'

interface Props {
  post: Post
  onChange: (post: Post) => void
  linkImage?: boolean
}

export default function PostCard({ post, onChange, linkImage = true }: Props) {
  const image = (
    <img
      className="post-image"
      src={post.imageUrl}
      alt={post.caption || `Photo of ${post.cat.name}`}
      width={post.width}
      height={post.height}
      loading="lazy"
    />
  )
  return (
    <article className="card post">
      <header className="post-header">
        <Link to={`/cats/${post.cat.id}`} className="post-cat">
          <Avatar url={post.cat.avatarUrl} name={post.cat.name} />
          <span>
            <strong>{post.cat.name}</strong>
            <span className="muted small"> by @{post.author.username}</span>
          </span>
        </Link>
        <time className="muted small" dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString()}>
          {timeAgo(post.createdAt)}
        </time>
      </header>
      {linkImage ? <Link to={`/posts/${post.id}`}>{image}</Link> : image}
      <div className="post-body">
        <div className="post-actions">
          <PurrButton
            postId={post.id}
            purred={post.purred}
            count={post.purrCount}
            onChange={(purred, purrCount) => onChange({ ...post, purred, purrCount })}
          />
          <Link to={`/posts/${post.id}`} className="muted">
            💬 {post.commentCount} {post.commentCount === 1 ? 'comment' : 'comments'}
          </Link>
        </div>
        {post.caption && (
          <p className="caption">
            <Caption text={post.caption} />
          </p>
        )}
        {post.tags.length > 0 && (
          <ul className="tags">
            {post.tags.map((tag) => (
              <li key={tag}>
                <Link to={`/tags/${encodeURIComponent(tag)}`}>#{tag}</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  )
}
