import type { ComponentType } from 'react'
import { VocabQuizView, VocabReferenceView } from './VocabView'
import { RubricQaQuizView, RubricQaReferenceView } from './RubricQaView'
import { AlgorithmQuizView, AlgorithmReferenceView } from './AlgorithmView'
import { GenericQuizView, GenericReferenceView } from './GenericView'

export interface ModuleQuizViewProps {
  quiz: Record<string, any>
  activeQuizType: string
}

export interface ModuleReferenceViewProps {
  payload: Record<string, any>
  cloakBold?: boolean
  cloakResetKey?: string | number
}

export interface ModuleViewEntry {
  QuizView: ComponentType<ModuleQuizViewProps>
  ReferenceView: ComponentType<ModuleReferenceViewProps>
}

const registry: Record<string, ModuleViewEntry> = {
  vocab: { QuizView: VocabQuizView, ReferenceView: VocabReferenceView },
  java_qa: { QuizView: RubricQaQuizView, ReferenceView: RubricQaReferenceView },
  csharp_qa: { QuizView: RubricQaQuizView, ReferenceView: RubricQaReferenceView },
  algorithm: { QuizView: AlgorithmQuizView, ReferenceView: AlgorithmReferenceView },
  custom_generic: { QuizView: GenericQuizView, ReferenceView: GenericReferenceView },
}

export function getModuleView(moduleType: string): ModuleViewEntry {
  return registry[moduleType?.toLowerCase()] ?? registry.custom_generic
}
