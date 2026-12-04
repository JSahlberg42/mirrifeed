import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, errorMessage, type Cat } from '../api.ts'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_PREVIEW_DIM = 1024

export default function NewPostPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [cats, setCats] = useState<Cat[] | null>(null)
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const [previewReady, setPreviewReady] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .myCats()
      .then((res) => setCats(res.items))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    if (!previewFile) return
    let cancelled = false
    createImageBitmap(previewFile)
      .then((bitmap) => {
        if (cancelled) {
          bitmap.close()
          return
        }
        const canvas = canvasRef.current
        if (canvas) {
          const scale = Math.min(1, MAX_PREVIEW_DIM / Math.max(bitmap.width, bitmap.height, 1))
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          const ctx = canvas.getContext('2d')
          ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          setPreviewReady(true)
        }
        bitmap.close()
      })
      .catch(() => {
        if (!cancelled) setPreviewReady(false)
      })
    return () => {
      cancelled = true
    }
  }, [previewFile])

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { post } = await api.createPost(new FormData(e.currentTarget))
      navigate(`/posts/${post.id}`)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  if (!cats) return error ? <p className="error">{error}</p> : <p className="center muted">Loading…</p>

  if (cats.length === 0) {
    return (
      <div className="empty">
        <p>You need a cat profile before posting.</p>
        <Link to="/cats" className="btn">
          Add a cat
        </Link>
      </div>
    )
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h1>Share a cat photo</h1>
      {error && <p className="error">{error}</p>}
      <label>
        Cat
        <select name="catId" defaultValue={params.get('cat') ?? cats[0].id} required>
          {cats.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Photo <span className="muted">(JPEG, PNG or WebP)</span>
        <input
          name="image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) {
              setPreviewFile(null)
              return
            }
            if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
              setPreviewFile(null)
              setError('Please choose a JPEG, PNG, or WebP image.')
              e.target.value = ''
              return
            }
            setError(null)
            setPreviewReady(false)
            setPreviewFile(file)
          }}
        />
      </label>
      {previewFile && (
        <canvas
          ref={canvasRef}
          className="preview"
          role="img"
          aria-label="Selected photo preview"
          hidden={!previewReady}
        />
      )}
      <label>
        Caption
        <textarea name="caption" maxLength={2200} rows={3} placeholder="Peak #loaf performance" />
      </label>
      <label>
        Tags <span className="muted">(optional, e.g. #blep #zoomies)</span>
        <input name="tags" maxLength={500} placeholder="#loaf #blep" />
      </label>
      <button type="submit" className="btn" disabled={busy}>
        {busy ? 'Uploading…' : 'Share'}
      </button>
    </form>
  )
}
