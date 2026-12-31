import { ClozeToken, MarkdownContent } from '../components/MarkdownContent'
import type { ModuleQuizViewProps, ModuleReferenceViewProps } from './registry'

export function GenericQuizView({ quiz }: ModuleQuizViewProps) {
  return (
    <div
      className="text-lg font-semibold whitespace-pre-wrap leading-relaxed break-words"
      style={{ color: 'var(--text-primary)' }}
    >
      {quiz.prompt}
    </div>
  )
}

export function GenericReferenceView({
  payload,
  cloakBold = false,
  cloakResetKey,
}: ModuleReferenceViewProps) {
  const mnemonic = typeof payload.mnemonic === 'string' ? payload.mnemonic.trim() : ''
  const answer = typeof payload.answer === 'string' ? payload.answer : ''
  const keyPoints = Array.isArray(payload.keyPoints) ? payload.keyPoints.filter(Boolean) : []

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
            content={answer}
            cloakBold={cloakBold}
            cloakResetKey={cloakResetKey}
          />
        </div>
      </div>

      {keyPoints.length > 0 && (
        <div>
          <div className="font-bold text-xs uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            核心要点
          </div>
          <ul
            className="space-y-1.5 pl-4 list-disc leading-relaxed"
            style={{ color: 'var(--text-primary)' }}
          >
            {keyPoints.map((k: string, idx: number) => (
              <li key={idx}>
                <MarkdownContent
                  content={k}
                  cloakBold={cloakBold}
                  cloakResetKey={`${cloakResetKey ?? ''}-kp-${idx}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {payload.notes && (
        <div
          className="px-3 py-2 rounded-lg text-xs leading-relaxed break-words"
          style={{
            backgroundColor: 'var(--bg-surface-alt)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <span className="font-bold">补充备注：</span>
          {payload.notes}
        </div>
      )}
    </div>
  )
}
