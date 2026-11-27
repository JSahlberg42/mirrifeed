import { Link } from 'react-router-dom'

export default function NotFoundPage() {
  return (
    <div className="empty">
      <h1>404 🙀</h1>
      <p>This page wandered off chasing a laser pointer.</p>
      <Link to="/">Back to the feed</Link>
    </div>
  )
}
