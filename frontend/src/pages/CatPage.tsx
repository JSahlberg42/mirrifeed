import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, errorMessage, type Cat } from '../api.ts'
import { useAuth } from '../auth.tsx'
import Avatar from '../components/Avatar.tsx'
import CatForm from '../components/CatForm.tsx'
import PostList from '../components/PostList.tsx'

export default function CatPage() {
  const { id = '' } = useParams()
  return <CatView key={id} id={id} />
}

function CatView({ id }: { id: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [cat, setCat] = useState<Cat | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    api
      .cat(id)
      .then((res) => setCat(res.cat))
      .catch((err) => setError(errorMessage(err)))
  }, [id])

  const load = useCallback((cursor: string | null) => api.catPosts(id, cursor), [id])

  if (error) return <p className="error">{error}</p>
  if (!cat) return <p className="center muted">Loading…</p>

  const isOwner = user?.id === cat.ownerId

  const update = async (form: FormData) => {
    if (!form.has('removeAvatar')) form.set('removeAvatar', 'false')
    const res = await api.updateCat(cat.id, form)
    setCat(res.cat)
    setEditing(false)
  }

  const remove = async () => {
    if (!confirm(`Delete ${cat.name} and all of their photos? This cannot be undone.`)) return
    try {
      await api.deleteCat(cat.id)
      navigate('/cats')
    } catch (err) {
      alert(errorMessage(err))
    }
  }

  return (
    <div className="stack">
      <section className="card profile">
        <Avatar url={cat.avatarUrl} name={cat.name} size={96} />
        <div className="profile-info">
          <h1>{cat.name}</h1>
          <p className="muted">
            {cat.breed ?? 'Mystery breed'} · {cat.postCount} {cat.postCount === 1 ? 'photo' : 'photos'} · owned by @
            {cat.ownerUsername}
          </p>
          {cat.bio && <p>{cat.bio}</p>}
          {isOwner && !editing && (
            <div className="row">
              <Link to={`/new?cat=${cat.id}`} className="btn">
                Post photo
              </Link>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" className="btn btn-danger" onClick={remove}>
                Delete
              </button>
            </div>
          )}
        </div>
      </section>
      {editing && (
        <section className="card">
          <h2>Edit {cat.name}</h2>
          <CatForm cat={cat} submitLabel="Save changes" onSubmit={update} onCancel={() => setEditing(false)} />
        </section>
      )}
      <PostList key={user?.id ?? ''} load={load} grid empty={<p>No photos of {cat.name} yet.</p>} />
    </div>
  )
}
