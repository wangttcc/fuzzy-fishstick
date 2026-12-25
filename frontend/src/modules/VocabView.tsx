import { Volume2 } from 'lucide-react'
import type { ModuleQuizViewProps } from './registry'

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
    <div className="space-y-3">
      {activeQuizType === 'Spell' && (
        <div className="space-y-3">
          <div className="text-2xl font-bold text-slate-900">{quiz.meaningZh}</div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            {quiz.pos && <span className="px-2 py-0.5 bg-slate-100 rounded">{quiz.pos}</span>}
            {quiz.phonetic && <span className="font-mono">{quiz.phonetic}</span>}
            {quiz.wordLength > 0 && <span className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded">{quiz.wordLength} 字母</span>}
          </div>
          {Array.isArray(quiz.maskedExamples) && quiz.maskedExamples.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 italic text-sm">
              “{quiz.maskedExamples[0]}”
            </div>
          )}
        </div>
      )}

      {activeQuizType === 'Flashcard' && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-3xl font-bold tracking-tight text-slate-900">{quiz.word}</span>
            <button
              type="button"
              onClick={() => speak(quiz.word)}
              className="p-2 rounded-full hover:bg-indigo-50 text-indigo-600 transition"
              title="朗读发音"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          </div>
          <div className="flex items-center gap-2 text-sm text-slate-500">
            {quiz.pos && <span className="px-2 py-0.5 bg-slate-100 rounded">{quiz.pos}</span>}
            {quiz.phonetic && <span className="font-mono">{quiz.phonetic}</span>}
          </div>
          {Array.isArray(quiz.examples) && quiz.examples.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 italic text-sm">
              “{quiz.examples[0]}”
            </div>
          )}
        </div>
      )}

      {activeQuizType === 'OpenQa' && (
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold text-slate-900">{quiz.word}</span>
            <button
              type="button"
              onClick={() => speak(quiz.word)}
              className="p-1.5 rounded-full hover:bg-indigo-50 text-indigo-600 transition"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
          <div className="text-sm text-slate-600">{quiz.pos} {quiz.meaningZh}</div>
        </div>
      )}
    </div>
  )
}

export function VocabReferenceView({ payload }: { payload: Record<string, any> }) {
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-bold text-lg text-slate-900">{payload.word}</span>
        {payload.phonetic && <span className="font-mono text-slate-500">{payload.phonetic}</span>}
        <button
          type="button"
          onClick={() => speak(payload.word)}
          className="p-1 rounded hover:bg-slate-200 text-slate-600"
        >
          <Volume2 className="w-4 h-4" />
        </button>
      </div>
      <div className="text-slate-700"><span className="font-medium">释义：</span>{payload.pos} {payload.meaningZh}</div>
      {payload.rootsAffixes && <div className="text-slate-600"><span className="font-medium">词根词缀：</span>{payload.rootsAffixes}</div>}
      {Array.isArray(payload.examples) && payload.examples.length > 0 && (
        <div className="text-slate-600 italic">例句：{payload.examples.join(' / ')}</div>
      )}
      {Array.isArray(payload.synonyms) && payload.synonyms.length > 0 && (
        <div className="text-slate-600">近义词：{payload.synonyms.join(', ')}</div>
      )}
    </div>
  )
}
