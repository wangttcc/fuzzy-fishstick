import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from './context/ThemeContext'
import { CompanionProvider } from './context/CompanionContext'
import { ImportJobProvider } from './context/ImportJobContext'
import { AgentChatProvider } from './context/AgentChatContext'
import { OptimizeJobProvider } from './context/OptimizeJobContext'
import { StudyRuntimeProvider } from './context/StudyRuntimeContext'
import { ReminderProvider } from './context/ReminderContext'
import { isNativeApp } from './api/runtimeConfig'
import { Layout } from './components/Layout'
import { ReminderOverlay } from './components/ReminderOverlay'
import { DashboardPage } from './pages/DashboardPage'
import { StudyPlanPage } from './pages/StudyPlanPage'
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
        <ReminderProvider>
          <ImportJobProvider>
            <AgentChatProvider>
              <OptimizeJobProvider>
                <StudyRuntimeProvider>
                  <Router>
                    <ReminderOverlay />
                    <Routes>
                      <Route element={<Layout />}>
                        <Route path="/" element={<DashboardPage />} />
                        <Route path="/plan" element={<StudyPlanPage />} />
                        <Route path="/review" element={<ReviewPage />} />
                        <Route path="/agent" element={<AgentPage />} />
                        <Route path="/import" element={<SmartImportPage />} />
                        <Route path="/study/:sessionId" element={<StudyPage />} />
                        <Route path="/decks" element={<DecksPage />} />
                        <Route path="/mistakes" element={<MistakesPage />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Route>
                    </Routes>
                  </Router>
                </StudyRuntimeProvider>
              </OptimizeJobProvider>
            </AgentChatProvider>
          </ImportJobProvider>
        </ReminderProvider>
      </CompanionProvider>
    </ThemeProvider>
  )
}
