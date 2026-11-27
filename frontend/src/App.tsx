import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.tsx'
import RequireAuth from './components/RequireAuth.tsx'
import CatPage from './pages/CatPage.tsx'
import FeedPage from './pages/FeedPage.tsx'
import LoginPage from './pages/LoginPage.tsx'
import MyCatsPage from './pages/MyCatsPage.tsx'
import NewPostPage from './pages/NewPostPage.tsx'
import NotFoundPage from './pages/NotFoundPage.tsx'
import PostPage from './pages/PostPage.tsx'
import RegisterPage from './pages/RegisterPage.tsx'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<FeedPage />} />
        <Route path="tags/:tag" element={<FeedPage />} />
        <Route path="posts/:id" element={<PostPage />} />
        <Route path="cats/:id" element={<CatPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route path="cats" element={<MyCatsPage />} />
          <Route path="new" element={<NewPostPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
