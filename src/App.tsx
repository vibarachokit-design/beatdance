import { Routes, Route } from 'react-router'
import Home from './pages/Home'
import MotionLab from './pages/MotionLab'

export default function App() {
  if (new URLSearchParams(window.location.search).has("lab")) return <MotionLab />
  return (
    <Routes>
      {/* any path: the game also runs under a sub-folder (GitHub Pages /beatdance/) */}
      <Route path="*" element={<Home />} />
    </Routes>
  )
}
