import { Fragment } from 'react'
import { Link } from 'react-router-dom'

/** Renders caption text with #hashtags linked to their tag feed. */
export default function Caption({ text }: { text: string }) {
  const parts = text.split(/(#[A-Za-z0-9_]+)/g)
  return (
    <>
      {parts.map((part, i) =>
        /^#[A-Za-z0-9_]+$/.test(part) ? (
          <Link key={i} to={`/tags/${encodeURIComponent(part.slice(1).toLowerCase())}`}>
            {part}
          </Link>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}
