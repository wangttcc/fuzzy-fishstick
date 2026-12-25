import type { ModuleQuizViewProps } from './registry'

export function AlgorithmQuizView({ quiz, activeQuizType }: ModuleQuizViewProps) {
  const modeHint =
    activeQuizType === 'Complexity' ? '复杂度' : activeQuizType === 'CodeRecall' ? '代码默写' : ''
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xl font-bold text-slate-900">{quiz.name}</span>
      {quiz.difficulty && (
        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-800">
          {quiz.difficulty}
        </span>
      )}
      {modeHint && (
        <span className="px-2 py-0.5 text-xs font-medium rounded bg-slate-100 text-slate-600">
          {modeHint}
        </span>
      )}
    </div>
  )
}

export function AlgorithmReferenceView({ payload }: { payload: Record<string, any> }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-2">
        {payload.pattern && <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded">{payload.pattern}</span>}
        {payload.timeComplexity && <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded font-mono">时间 {payload.timeComplexity}</span>}
        {payload.spaceComplexity && <span className="px-2 py-0.5 bg-sky-50 text-sky-700 rounded font-mono">空间 {payload.spaceComplexity}</span>}
      </div>
      <p className="text-slate-700 leading-relaxed">{payload.coreIdea}</p>
      {Array.isArray(payload.edgeCases) && payload.edgeCases.length > 0 && (
        <div className="text-slate-600">
          <span className="font-medium text-slate-800">边界条件：</span>{payload.edgeCases.join('；')}
        </div>
      )}
      {payload.templateCode && (
        <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg overflow-x-auto text-xs leading-relaxed">
          <code>{payload.templateCode}</code>
        </pre>
      )}
    </div>
  )
}
