import { ClozeToken, MarkdownContent } from '../components/MarkdownContent'
import type { ModuleQuizViewProps, ModuleReferenceViewProps } from './registry'

export function RubricQaQuizView({ quiz }: ModuleQuizViewProps) {
  return (
    <div className="space-y-2 min-w-0">
      <div
        className="text-lg font-semibold leading-relaxed break-words"
        style={{ color: 'var(--text-primary)' }}
      >
        {quiz.question}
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

export function RubricQaReferenceView({
  payload,
  cloakBold = false,
  cloakResetKey,
}: ModuleReferenceViewProps) {
  const mnemonic = typeof payload.mnemonic === 'string' ? payload.mnemonic.trim() : ''
  const answerSummary = typeof payload.answerSummary === 'string' ? payload.answerSummary : ''
  const rubricPoints = Array.isArray(payload.rubricPoints) ? payload.rubricPoints : []
  const pitfalls = Array.isArray(payload.pitfalls) ? payload.pitfalls.filter(Boolean) : []
  const followUps = Array.isArray(payload.followUps) ? payload.followUps.filter(Boolean) : []

  return (
    <div className="space-y-3.5 text-sm min-w-0">
      {mnemonic && (
        <div
          className="px-3.5 py-2.5 rounded-r text-sm leading-relaxed"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderLeft: '4px solid var(--accent)',
            color: 'var(--text-primary)',
          }}
        >
          <span className="font-extrabold mr-1.5" style={{ color: 'var(--accent)' }}>
            记忆口诀
          </span>
          <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-mn`} className="font-semibold">
            {mnemonic}
          </ClozeToken>
        </div>
      )}

      <div>
        <div className="font-bold text-xs uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-secondary)' }}>
          参考答案
        </div>
        <div
          className="p-3 rounded-lg overflow-x-auto"
          style={{
            backgroundColor: 'var(--bg-surface-alt)',
            border: '1px solid var(--border-color)',
          }}
        >
          <MarkdownContent
            content={answerSummary}
            cloakBold={cloakBold}
            cloakResetKey={cloakResetKey}
          />
        </div>
      </div>

      {rubricPoints.length > 0 && (
        <div>
          <div className="font-bold text-xs uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            得分要点
          </div>
          <ul className="space-y-1.5">
            {rubricPoints.map((r: any, idx: number) => (
              <li
                key={idx}
                className="flex items-start gap-2 px-3 py-2 rounded-lg"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <span
                  className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 mt-0.5"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1 leading-relaxed">
                  {r.key && (
                    <span className="font-bold mr-1.5" style={{ color: 'var(--accent)' }}>
                      <ClozeToken active={cloakBold} resetKey={`${cloakResetKey ?? ''}-rk-${idx}`}>
                        {r.key}
                      </ClozeToken>
                      ：
                    </span>
                  )}
                  <MarkdownContent
                    content={String(r.description ?? '')}
                    cloakBold={cloakBold}
                    cloakResetKey={`${cloakResetKey ?? ''}-rp-${idx}`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pitfalls.length > 0 && (
        <div
          className="p-3 rounded-lg space-y-1"
          style={{
            backgroundColor: 'var(--warn-soft)',
            border: '1px solid var(--warn)',
            color: 'var(--warn)',
          }}
        >
          <div className="font-bold text-xs">易错点提醒</div>
          <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
            {pitfalls.map((pit: string, idx: number) => (
              <li key={idx}>
                <MarkdownContent
                  content={pit}
                  cloakBold={cloakBold}
                  cloakResetKey={`${cloakResetKey ?? ''}-pit-${idx}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {followUps.length > 0 && (
        <div>
          <div className="font-bold text-xs uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            常见追问
          </div>
          <div className="flex flex-wrap gap-1.5">
            {followUps.map((q: string, idx: number) => (
              <span
                key={idx}
                className="px-2.5 py-1 text-xs rounded-md break-words"
                style={{
                  backgroundColor: 'var(--bg-surface-alt)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                {q}
              </span>
            ))}
          </div>
        </div>
      )}

      {payload.codeSnippet && (
        <pre
          className="p-3 rounded-lg overflow-x-auto text-xs font-mono leading-relaxed max-w-full"
          style={{
            backgroundColor: '#0F172A',
            color: '#E2E8F0',
            border: '1px solid var(--border-color)',
          }}
        >
          <code>{payload.codeSnippet}</code>
        </pre>
      )}
    </div>
  )
}
