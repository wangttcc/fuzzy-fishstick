import { MarkdownContent } from '../components/MarkdownContent'
import type { ModuleQuizViewProps, ModuleReferenceViewProps } from './registry'

export function AlgorithmQuizView({ quiz, activeQuizType }: ModuleQuizViewProps) {
  const modeHint =
    activeQuizType === 'Complexity' ? '复杂度' : activeQuizType === 'CodeRecall' ? '代码默写' : ''
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
        {quiz.name}
      </span>
      {quiz.difficulty && (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded-full"
          style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
        >
          {quiz.difficulty}
        </span>
      )}
      {modeHint && (
        <span
          className="px-2 py-0.5 text-xs font-medium rounded"
          style={{ backgroundColor: 'var(--bg-surface-alt)', color: 'var(--text-secondary)' }}
        >
          {modeHint}
        </span>
      )}
    </div>
  )
}

export function AlgorithmReferenceView({
  payload,
  cloakBold = false,
  cloakResetKey,
}: ModuleReferenceViewProps) {
  const edgeCases = Array.isArray(payload.edgeCases) ? payload.edgeCases.filter(Boolean) : []
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-2">
        {payload.pattern && (
          <span
            className="px-2 py-0.5 rounded font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {payload.pattern}
          </span>
        )}
        {payload.timeComplexity && (
          <span
            className="px-2 py-0.5 rounded font-mono"
            style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
          >
            时间 {payload.timeComplexity}
          </span>
        )}
        {payload.spaceComplexity && (
          <span
            className="px-2 py-0.5 rounded font-mono"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            空间 {payload.spaceComplexity}
          </span>
        )}
      </div>
      <div
        className="p-3 rounded-lg"
        style={{
          backgroundColor: 'var(--bg-surface-alt)',
          border: '1px solid var(--border-color)',
        }}
      >
        <MarkdownContent
          content={String(payload.coreIdea ?? '')}
          cloakBold={cloakBold}
          cloakResetKey={cloakResetKey}
        />
      </div>
      {edgeCases.length > 0 && (
        <div
          className="p-2.5 rounded-lg text-xs space-y-1"
          style={{
            backgroundColor: 'var(--warn-soft)',
            border: '1px solid var(--warn)',
            color: 'var(--warn)',
          }}
        >
          <div className="font-bold">边界条件</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {edgeCases.map((ec: string, idx: number) => (
              <li key={idx}>{ec}</li>
            ))}
          </ul>
        </div>
      )}
      {payload.templateCode && (
        <pre
          className="p-3 rounded-lg overflow-x-auto text-xs font-mono leading-relaxed"
          style={{
            backgroundColor: '#0F172A',
            color: '#E2E8F0',
            border: '1px solid var(--border-color)',
          }}
        >
          <code>{payload.templateCode}</code>
        </pre>
      )}
    </div>
  )
}
