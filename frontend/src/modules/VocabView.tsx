import { Volume2 } from 'lucide-react'
import { ClozeToken } from '../components/MarkdownContent'
import type { ModuleQuizViewProps, ModuleReferenceViewProps } from './registry'

function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return
  window.speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = 'en-US'
  utter.rate = 0.92
  window.speechSynthesis.speak(utter)
}

export function VocabQuizView({ quiz, activeQuizType }: ModuleQuizViewProps) {
  return (
    <div className="space-y-3 min-w-0">
      {activeQuizType === 'Spell' && (
        <div className="space-y-3">
          <div className="text-2xl font-bold break-words" style={{ color: 'var(--text-primary)' }}>
            {quiz.meaningZh}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {quiz.pos && (
              <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-surface-alt)' }}>
                {quiz.pos}
              </span>
            )}
            {quiz.phonetic && <span className="font-mono">{quiz.phonetic}</span>}
            {quiz.wordLength > 0 && (
              <span
                className="px-2 py-0.5 rounded"
                style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
              >
                {quiz.wordLength} 字母
              </span>
            )}
          </div>
          {Array.isArray(quiz.maskedExamples) && quiz.maskedExamples.length > 0 && (
            <div
              className="p-3.5 rounded-xl italic text-sm break-words"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              “{quiz.maskedExamples[0]}”
            </div>
          )}
        </div>
      )}

      {activeQuizType === 'Flashcard' && (
        <div className="space-y-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-3xl font-bold tracking-tight break-words" style={{ color: 'var(--text-primary)' }}>
              {quiz.word}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                speak(quiz.word)
              }}
              className="p-2 rounded-full transition cursor-pointer shrink-0"
              style={{ color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
              title="朗读发音"
              aria-label="朗读发音"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {quiz.pos && (
              <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-surface-alt)' }}>
                {quiz.pos}
              </span>
            )}
            {quiz.phonetic && <span className="font-mono">{quiz.phonetic}</span>}
          </div>
          {Array.isArray(quiz.examples) && quiz.examples.length > 0 && (
            <div
              className="p-3.5 rounded-xl italic text-sm break-words"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              “{quiz.examples[0]}”
            </div>
          )}
        </div>
      )}

      {activeQuizType === 'OpenQa' && (
        <div className="space-y-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-2xl font-bold break-words" style={{ color: 'var(--text-primary)' }}>
              {quiz.word}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                speak(quiz.word)
              }}
              className="p-1.5 rounded-full transition cursor-pointer shrink-0"
              style={{ color: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
              aria-label="朗读发音"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
          <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {quiz.pos} {quiz.meaningZh}
          </div>
          {quiz.prompt && (
            <div
              className="text-xs px-2.5 py-1.5 rounded inline-block"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {quiz.prompt}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function VocabReferenceView({
  payload,
  cloakBold = false,
  cloakResetKey,
}: ModuleReferenceViewProps) {
  const mnemonic = typeof payload.mnemonic === 'string' ? payload.mnemonic.trim() : ''
  return (
    <div className="space-y-2.5 text-sm break-words">
      <div className="flex items-center gap-2">
        <span className="font-bold text-lg" style={{ color: 'var(--text-primary)' }}>
          {payload.word}
        </span>
        {payload.phonetic && (
          <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
            {payload.phonetic}
          </span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            speak(payload.word)
          }}
          className="p-1 rounded cursor-pointer"
          style={{ color: 'var(--accent)' }}
          aria-label="朗读发音"
        >
          <Volume2 className="w-4 h-4" />
        </button>
      </div>
      <div style={{ color: 'var(--text-primary)' }}>
        <span className="font-bold">释义：</span>
        {payload.pos ? `${payload.pos} ` : ''}
        <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-meaning`}>
          {payload.meaningZh}
        </ClozeToken>
      </div>
      {mnemonic && (
        <div
          className="px-3 py-2 rounded-r text-sm"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderLeft: '4px solid var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          <span className="font-extrabold mr-1.5" style={{ color: 'var(--accent)' }}>
            助记
          </span>
          <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-mn`}>
            {mnemonic}
          </ClozeToken>
        </div>
      )}
      {payload.rootsAffixes && (
        <div style={{ color: 'var(--text-secondary)' }}>
          <span className="font-bold" style={{ color: 'var(--text-primary)' }}>词根词缀：</span>
          <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-root`}>
            {payload.rootsAffixes}
          </ClozeToken>
        </div>
      )}
      {Array.isArray(payload.examples) && payload.examples.length > 0 && (
        <div className="italic" style={{ color: 'var(--text-secondary)' }}>
          例句：{payload.examples.join(' / ')}
        </div>
      )}
      {Array.isArray(payload.synonyms) && payload.synonyms.length > 0 && (
        <div style={{ color: 'var(--text-secondary)' }}>
          近义词：{payload.synonyms.join(', ')}
        </div>
      )}
    </div>
  )
}
