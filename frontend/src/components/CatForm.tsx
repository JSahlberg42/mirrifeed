import { useState, type FormEvent } from 'react'
import { errorMessage, type Cat } from '../api.ts'

interface Props {
  cat?: Cat
  submitLabel: string
  onSubmit: (form: FormData) => Promise<void>
  onCancel?: () => void
}

export default function CatForm({ cat, submitLabel, onSubmit, onCancel }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const data = new FormData(formEl)
    const avatar = data.get('avatar')
    if (avatar instanceof File && avatar.size === 0) data.delete('avatar')
    setBusy(true)
    setError(null)
    try {
      await onSubmit(data)
      if (!cat) formEl.reset()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {error && <p className="error">{error}</p>}
      <label>
        Name
        <input name="name" defaultValue={cat?.name} maxLength={60} required />
      </label>
      <label>
        Breed <span className="muted">(optional)</span>
        <input name="breed" defaultValue={cat?.breed ?? ''} maxLength={60} />
      </label>
      <label>
        Bio <span className="muted">(optional)</span>
        <textarea name="bio" defaultValue={cat?.bio ?? ''} maxLength={500} rows={3} />
      </label>
      <label>
        Avatar <span className="muted">(JPEG, PNG or WebP)</span>
        <input name="avatar" type="file" accept="image/jpeg,image/png,image/webp" />
      </label>
      {cat?.avatarUrl && (
        <label className="checkbox">
          <input type="checkbox" name="removeAvatar" value="true" /> Remove current avatar
        </label>
      )}
      <div className="row">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
