import type { ModuleQuizViewProps } from './registry'

export function GenericQuizView({ quiz }: ModuleQuizViewProps) {
  return (
    <div className="text-lg font-semibold text-slate-900 whitespace-pre-wrap">{quiz.prompt}</div>
  )
}

export function GenericReferenceView({ payload }: { payload: Record<string, any> }) {
  return (
    <div className="space-y-2 text-sm text-slate-700">
      <div className="whitespace-pre-wrap">{payload.answer}</div>
      {Array.isArray(payload.keyPoints) && payload.keyPoints.length > 0 && (
        <ul className="list-disc list-inside text-slate-600">
          {payload.keyPoints.map((k: string, idx: number) => <li key={idx}>{k}</li>)}
        </ul>
      )}
      {payload.notes && <div className="text-xs text-slate-500">备注：{payload.notes}</div>}
    </div>
  )
}
