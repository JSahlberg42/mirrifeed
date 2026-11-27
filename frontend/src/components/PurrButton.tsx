import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'

interface Props {
  postId: string
  purred: boolean
  count: number
  onChange?: (purred: boolean, count: number) => void
}

export default function PurrButton({ postId, purred, count, onChange }: Props) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  const toggle = async () => {
    if (!user) {
      navigate('/login')
      return
    }
    setBusy(true)
    // Optimistic update, then reconcile with the server's live count.
    onChange?.(!purred, count + (purred ? -1 : 1))
    try {
      const res = await api.togglePurr(postId)
      onChange?.(res.purred, res.purrCount)
    } catch (err) {
      onChange?.(purred, count)
      alert(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={`purr ${purred ? 'purr-on' : ''}`}
      onClick={toggle}
      disabled={busy}
      aria-pressed={purred}
      aria-label={purred ? 'Remove purr' : 'Purr'}
    >
      <span aria-hidden="true">{purred ? '😻' : '🐱'}</span>
      <span>
        {count} {count === 1 ? 'purr' : 'purrs'}
      </span>
    </button>
  )
}
