import { ClozeToken, MarkdownContent } from '../components/MarkdownContent'
import type { ModuleQuizViewProps, ModuleReferenceViewProps } from './registry'

export function AlgorithmQuizView({ quiz, activeQuizType }: ModuleQuizViewProps) {
  const modeHint =
    activeQuizType === 'Complexity' ? '复杂度' : activeQuizType === 'CodeRecall' ? '代码默写' : ''
  return (
    <div className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xl font-bold break-words" style={{ color: 'var(--text-primary)' }}>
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
        {quiz.language && (
          <span
            className="px-2 py-0.5 text-xs font-mono rounded"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {quiz.language}
          </span>
        )}
      </div>
      {quiz.instruction && (
        <div
          className="text-xs px-2.5 py-1 rounded inline-block"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          {quiz.instruction}
        </div>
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
    <div className="space-y-3 text-sm min-w-0">
      <div className="flex flex-wrap gap-2">
        {payload.pattern && (
          <span
            className="px-2 py-0.5 rounded font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-pat`}>
              {payload.pattern}
            </ClozeToken>
          </span>
        )}
        {payload.timeComplexity && (
          <span
            className="px-2 py-0.5 rounded font-mono"
            style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
          >
            时间{' '}
            <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-tc`}>
              {payload.timeComplexity}
            </ClozeToken>
          </span>
        )}
        {payload.spaceComplexity && (
          <span
            className="px-2 py-0.5 rounded font-mono"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            空间{' '}
            <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-sc`}>
              {payload.spaceComplexity}
            </ClozeToken>
          </span>
        )}
      </div>
      <div
        className="p-3 rounded-lg overflow-x-auto"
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
              <li key={idx}>
                <MarkdownContent
                  content={ec}
                  cloakBold={cloakBold}
                  cloakResetKey={`${cloakResetKey ?? ''}-ec-${idx}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      {payload.templateCode && (
        <pre
          className="p-3 rounded-lg overflow-x-auto text-xs font-mono leading-relaxed max-w-full"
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
