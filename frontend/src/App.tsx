import { BrowserRouter, HashRouter, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from './context/ThemeContext'
import { CompanionProvider } from './context/CompanionContext'
import { ImportJobProvider } from './context/ImportJobContext'
import { isNativeApp } from './api/runtimeConfig'
import { Layout } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { ReviewPage } from './pages/ReviewPage'
import { AgentPage } from './pages/AgentPage'
import { StudyPage } from './pages/StudyPage'
import { DecksPage } from './pages/DecksPage'
import { SmartImportPage } from './pages/SmartImportPage'
import { MistakesPage } from './pages/MistakesPage'
import { SettingsPage } from './pages/SettingsPage'

export default function App() {
  const Router = isNativeApp() ? HashRouter : BrowserRouter
  return (
    <ThemeProvider>
      <CompanionProvider>
        <ImportJobProvider>
          <Router>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/review" element={<ReviewPage />} />
                <Route path="/agent" element={<AgentPage />} />
                <Route path="/import" element={<SmartImportPage />} />
                <Route path="/study/:sessionId" element={<StudyPage />} />
                <Route path="/decks" element={<DecksPage />} />
                <Route path="/mistakes" element={<MistakesPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Routes>
          </Router>
        </ImportJobProvider>
      </CompanionProvider>
    </ThemeProvider>
  )
}
