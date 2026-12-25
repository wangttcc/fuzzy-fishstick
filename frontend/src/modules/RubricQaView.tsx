import type { ModuleQuizViewProps } from './registry'

export function RubricQaQuizView({ quiz }: ModuleQuizViewProps) {
  return (
    <div className="text-lg font-semibold text-slate-900 leading-relaxed">{quiz.question}</div>
  )
}

export function RubricQaReferenceView({ payload }: { payload: Record<string, any> }) {
  return (
    <div className="space-y-3 text-sm">
      <div>
        <div className="font-semibold text-slate-800 mb-1">参考答案精要</div>
        <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{payload.answerSummary}</p>
      </div>
      {Array.isArray(payload.rubricPoints) && payload.rubricPoints.length > 0 && (
        <div>
          <div className="font-semibold text-slate-800 mb-1">得分要点</div>
          <ul className="space-y-1">
            {payload.rubricPoints.map((r: any, idx: number) => (
              <li key={idx} className="text-slate-700 flex gap-2">
                <span className="font-medium text-indigo-600 shrink-0">[{r.key}]</span>
                <span>{r.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {Array.isArray(payload.pitfalls) && payload.pitfalls.length > 0 && (
        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
          <span className="font-medium">易错点：</span>{payload.pitfalls.join('；')}
        </div>
      )}
      {payload.codeSnippet && (
        <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg overflow-x-auto text-xs leading-relaxed">
          <code>{payload.codeSnippet}</code>
        </pre>
      )}
    </div>
  )
}
