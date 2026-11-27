import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, errorMessage, type Cat } from '../api.ts'
import Avatar from '../components/Avatar.tsx'
import CatForm from '../components/CatForm.tsx'

export default function MyCatsPage() {
  const [cats, setCats] = useState<Cat[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .myCats()
      .then((res) => setCats(res.items))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  const create = async (form: FormData) => {
    const { cat } = await api.createCat(form)
    setCats((prev) => [...(prev ?? []), cat].sort((a, b) => a.name.localeCompare(b.name)))
  }

  return (
    <div className="stack">
      <h1>My cats</h1>
      {error && <p className="error">{error}</p>}
      {cats && cats.length === 0 && <p className="muted">Add your first cat profile to start posting photos.</p>}
      {cats && cats.length > 0 && (
        <ul className="cat-list">
          {cats.map((cat) => (
            <li key={cat.id}>
              <Link to={`/cats/${cat.id}`} className="card cat-item">
                <Avatar url={cat.avatarUrl} name={cat.name} size={56} />
                <span>
                  <strong>{cat.name}</strong>
                  <span className="muted small block">
                    {cat.breed ?? 'Mystery breed'} · {cat.postCount} {cat.postCount === 1 ? 'photo' : 'photos'}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section className="card">
        <h2>Add a cat</h2>
        <CatForm submitLabel="Create cat profile" onSubmit={create} />
      </section>
    </div>
  )
}
