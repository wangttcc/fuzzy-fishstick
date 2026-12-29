import type { ChatMessage, EvaluationResult, LearningModuleMeta } from '../types'
import { suggestRating } from './fsrs'
import { completeJson, isDeepSeekConfigured, stripCodeFences } from './directAi'

export const MODULES_META: LearningModuleMeta[] = [
  {
    moduleType: 'vocab',
    displayName: '英语单词',
    description: '支持拼写默写（纯规则零Token判分）、闪卡释义与造句语义评分',
    defaultQuizType: 'Spell',
    supportedQuizTypes: ['Spell', 'Flashcard', 'OpenQa'],
    payloadSchema: {},
  },
  {
    moduleType: 'java_qa',
    displayName: 'Java 八股',
    description: '按评分要点语义判分，支持费曼讲解与连环追问',
    defaultQuizType: 'OpenQa',
    supportedQuizTypes: ['OpenQa', 'Flashcard', 'Feynman'],
    payloadSchema: {},
  },
  {
    moduleType: 'csharp_qa',
    displayName: 'C# / .NET',
    description: '按评分要点语义判分，覆盖 CLR/GC/async/DI/EF Core',
    defaultQuizType: 'OpenQa',
    supportedQuizTypes: ['OpenQa', 'Flashcard', 'Feynman'],
    payloadSchema: {},
  },
  {
    moduleType: 'algorithm',
    displayName: '算法题',
    description: '复杂度快答（纯规则归一化）、核心思路与模板代码默写',
    defaultQuizType: 'OpenQa',
    supportedQuizTypes: ['OpenQa', 'Complexity', 'CodeRecall'],
    payloadSchema: {},
  },
  {
    moduleType: 'custom_generic',
    displayName: '通用自定义',
    description: '任意自定义学科通用模块，支持闪卡自评或关键点语义评分',
    defaultQuizType: 'Flashcard',
    supportedQuizTypes: ['Flashcard', 'OpenQa'],
    payloadSchema: {},
  },
]

export function getModuleMeta(moduleType: string): LearningModuleMeta {
  const key = (moduleType ?? '').toLowerCase()
  return MODULES_META.find((m) => m.moduleType === key) ?? MODULES_META[MODULES_META.length - 1]
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function maskWord(sentence: string, word: string): string {
  if (!sentence || !word) return sentence
  const re = new RegExp(`${escapeRegExp(word)}[a-zA-Z]*`, 'gi')
  return sentence.replace(re, '____')
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = temp
    }
  }
  return dp[b.length]
}

function normalizeBigO(raw: string): string {
  if (!raw || !raw.trim()) return ''
  let s = raw.trim().toLowerCase().replace(/\s+/g, '').replace(/\*/g, '').replace(/·/g, '')
  if (!s.startsWith('o(')) s = `o(${s.replace(/^[()]+|[()]+$/g, '')})`
  return s
}

function normalizeScore(v: number): number {
  if (Number.isNaN(v)) return 0.5
  const n = v > 1 && v <= 100 ? v / 100 : v
  return Math.min(1, Math.max(0, Math.round(n * 100) / 100))
}

function normalizeVerdict(raw: string | undefined, score: number): 'correct' | 'partial' | 'incorrect' {
  const v = (raw ?? '').toLowerCase()
  if (v === 'correct' || v === 'partial' || v === 'incorrect') return v
  if (score >= 0.75) return 'correct'
  if (score >= 0.45) return 'partial'
  return 'incorrect'
}

function parseEvalJson(rawJson: string, hintUsedCount: number, fallbackMnemonic?: string): EvaluationResult | null {
  try {
    const obj = JSON.parse(stripCodeFences(rawJson))
    const score = normalizeScore(Number(obj.score))
    return {
      score,
      verdict: normalizeVerdict(obj.verdict, score),
      matchedPoints: Array.isArray(obj.matchedPoints) ? obj.matchedPoints.map(String) : [],
      missedPoints: Array.isArray(obj.missedPoints) ? obj.missedPoints.map(String) : [],
      feedback: String(obj.feedback ?? ''),
      mnemonic: obj.mnemonic ? String(obj.mnemonic) : fallbackMnemonic || null,
      suggestedRating: suggestRating(score, hintUsedCount),
      usedLlm: true,
      isSelfEvalFallback: false,
    }
  } catch {
    return null
  }
}

function shorten(text: string, maxLen: number): string {
  return text.length <= maxLen ? text : `${text.slice(0, maxLen)}...`
}

export function generateQuiz(
  moduleType: string,
  title: string,
  p: Record<string, any>,
  quizType: string
): Record<string, any> {
  const mod = (moduleType ?? '').toLowerCase()

  if (mod === 'vocab') {
    const word = String(p.word || title || '').trim()
    const examples = Array.isArray(p.examples) ? p.examples.map(String) : []
    if (quizType === 'Spell') {
      return {
        quizType,
        prompt: '请根据中文释义与例句拼写出对应英文单词',
        meaningZh: p.meaningZh ?? '',
        pos: p.pos ?? '',
        phonetic: p.phonetic ?? '',
        wordLength: word.length,
        maskedExamples: examples.map((ex) => maskWord(ex, word)),
        rootsAffixes: '',
      }
    }
    if (quizType === 'Flashcard') {
      return {
        quizType,
        prompt: '请回忆该单词的中文释义',
        word,
        phonetic: p.phonetic ?? '',
        pos: p.pos ?? '',
        examples,
      }
    }
    return {
      quizType,
      prompt: `请用单词 "${word}" 造一个符合语义与语法的英文句子`,
      word,
      phonetic: p.phonetic ?? '',
      pos: p.pos ?? '',
      meaningZh: p.meaningZh ?? '',
    }
  }

  if (mod === 'java_qa' || mod === 'csharp_qa') {
    const question = p.question || title
    const rubricPoints = Array.isArray(p.rubricPoints) ? p.rubricPoints : []
    const instruction =
      quizType === 'Feynman'
        ? '请用费曼讲解法：假装向初学者用通俗类比讲清楚原理，避免空洞术语堆砌。'
        : quizType === 'Flashcard'
        ? '先在脑海里组织完整要点，再简要写出核心结论后对照自评。'
        : '请结合底层原理与工程实践要点作答，系统将按得分点进行语义判分。'
    return {
      quizType,
      question,
      rubricCount: rubricPoints.length,
      instruction,
    }
  }

  if (mod === 'algorithm') {
    const name = p.name || title
    const language = p.language || 'csharp'
    const instruction =
      quizType === 'Complexity'
        ? '请写出该算法最优解的时间复杂度与空间复杂度（示例格式：O(n), O(1)）。'
        : quizType === 'CodeRecall'
        ? `请用 ${language} 默写核心模板代码，并标注关键边界处理。`
        : '请简述核心解题思路、状态/指针维护方式以及至少 2 个边界条件。'
    return {
      quizType,
      name,
      difficulty: p.difficulty || 'Medium',
      language,
      instruction,
    }
  }

  const keyPoints = Array.isArray(p.keyPoints) ? p.keyPoints : []
  return {
    quizType,
    prompt: p.prompt || title,
    keyPointCount: keyPoints.length,
  }
}

export function buildHint(moduleType: string, title: string, p: Record<string, any>, level: number): string {
  const mod = (moduleType ?? '').toLowerCase()
  const clamped = Math.min(3, Math.max(1, level))

  if (mod === 'vocab') {
    const word = String(p.word || title || '').trim()
    if (clamped === 1) {
      return `词性：${p.pos ?? ''}，字母长度：${word.length}${p.rootsAffixes ? `｜词根词缀：${p.rootsAffixes}` : ''}`
    }
    if (clamped === 2) {
      return word.length <= 2
        ? `首字母：${word[0] ?? ''}`
        : `拼写骨架：${word[0]}${'_'.repeat(Math.max(1, word.length - 2))}${word[word.length - 1]}`
    }
    const keep = word.length <= 3 ? 1 : Math.max(2, Math.ceil(word.length * 0.5))
    return `半答案提示：${word.slice(0, keep)}${'_'.repeat(Math.max(1, word.length - keep))}${p.mnemonic ? `｜助记：${p.mnemonic}` : ''}`
  }

  if (mod === 'java_qa' || mod === 'csharp_qa') {
    const rubric = Array.isArray(p.rubricPoints) ? p.rubricPoints : []
    const pitfalls = Array.isArray(p.pitfalls) ? p.pitfalls : []
    const summary = String(p.answerSummary ?? '')
    const mnemonicStr = typeof p.mnemonic === 'string' ? p.mnemonic.trim() : ''
    if (clamped === 1 && mnemonicStr) {
      return `记忆骨架：${mnemonicStr}`
    }
    if (rubric.length === 0) {
      if (clamped === 1) return '方向提示：请先交代核心概念定义与解决什么问题。'
      if (clamped === 2) return '关键线索：补充底层数据结构/执行流程与关键权衡。'
      return `半答案脚手架：${shorten(summary, 40)}`
    }
    if (clamped === 1) {
      return `建议围绕 ${rubric.length} 个核心维度展开：${rubric.map((r: any) => r.key).join('、')}。`
    }
    if (clamped === 2) {
      return `关键线索：${rubric.slice(0, 2).map((r: any) => `${r.key}（${shorten(String(r.description ?? ''), 28)}）`).join('；')}${pitfalls.length > 0 ? `｜避坑：${shorten(String(pitfalls[0]), 24)}` : ''}`
    }
    return `脚手架：${rubric.map((r: any) => `${r.key} -> ${shorten(String(r.description ?? ''), 34)}`).join('；')}`
  }

  if (mod === 'algorithm') {
    const edges = Array.isArray(p.edgeCases) ? p.edgeCases : []
    const idea = String(p.coreIdea ?? '')
    if (clamped === 1) return `套路类型：${p.pattern ?? ''}｜难度：${p.difficulty ?? ''}`
    if (clamped === 2) return `套路：${p.pattern ?? ''}｜目标复杂度：时间 ${p.timeComplexity ?? ''}，空间 ${p.spaceComplexity ?? ''}`
    return `边界条件：${edges.join('；')}｜思路切入：${shorten(idea, 36)}`
  }

  const kps = Array.isArray(p.keyPoints) ? p.keyPoints : []
  const answer = String(p.answer ?? '')
  const mnemonicStr = typeof p.mnemonic === 'string' ? p.mnemonic.trim() : ''
  if (clamped === 1 && mnemonicStr) return `记忆骨架：${mnemonicStr}`
  if (clamped === 1) return kps.length > 0 ? `共有 ${kps.length} 个关键点。` : '回想最核心的一句话定义。'
  if (clamped === 2) return kps.length > 0 ? `第一要点提示：${kps[0]}` : p.notes || '尝试用自己的话举个例子。'
  return `参考开头：${shorten(answer, 35)}`
}

export async function evaluateAnswer(
  moduleType: string,
  title: string,
  p: Record<string, any>,
  quizType: string,
  userAnswer: string,
  hintUsedCount: number
): Promise<EvaluationResult> {
  const mod = (moduleType ?? '').toLowerCase()
  const answer = (userAnswer ?? '').trim()

  if (mod === 'vocab') {
    const word = String(p.word || title || '').trim()
    const meaningZh = String(p.meaningZh ?? '')
    const mnemonic = p.mnemonic ? String(p.mnemonic) : null
    const examples = Array.isArray(p.examples) ? p.examples.map(String) : []
    const synonyms = Array.isArray(p.synonyms) ? p.synonyms.map(String) : []

    if (quizType === 'Spell') {
      const normTarget = word.toLowerCase()
      const normAnswer = answer.toLowerCase().replace(/\s+/g, ' ')
      if (!normAnswer) {
        return {
          score: 0,
          verdict: 'incorrect',
          matchedPoints: [],
          missedPoints: [`正确拼写：${word}`],
          feedback: `未输入答案，正确拼写是 **${word}**（${meaningZh}）。`,
          mnemonic,
          suggestedRating: 1,
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      const dist = levenshtein(normTarget, normAnswer)
      if (dist === 0) {
        return {
          score: 1,
          verdict: 'correct',
          matchedPoints: [`拼写完全正确：${word}`],
          missedPoints: [],
          feedback: `拼写准确！释义：${meaningZh}${synonyms.length > 0 ? `｜近义词：${synonyms.join(', ')}` : ''}`,
          mnemonic,
          suggestedRating: suggestRating(1, hintUsedCount),
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      if (dist === 1) {
        return {
          score: 0.6,
          verdict: 'partial',
          matchedPoints: ['主体拼写接近目标单词'],
          missedPoints: [`拼写偏差 1 个字符，正确为：${word}`],
          feedback: `差一点！你输入的是 \`${answer}\`，正确拼写是 **${word}**。`,
          mnemonic,
          suggestedRating: suggestRating(0.6, hintUsedCount),
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      return {
        score: 0,
        verdict: 'incorrect',
        matchedPoints: [],
        missedPoints: [`正确拼写：${word}`],
        feedback: `拼写有误（你输入 \`${answer}\`），正确拼写是 **${word}**（${meaningZh}）。`,
        mnemonic,
        suggestedRating: 1,
        usedLlm: false,
        isSelfEvalFallback: false,
      }
    }

    if (quizType === 'Flashcard') {
      if (!answer) {
        return {
          score: 0,
          verdict: 'incorrect',
          matchedPoints: [],
          missedPoints: [`参考释义：${meaningZh}`],
          feedback: `未作答，参考释义：**${meaningZh}**。`,
          mnemonic,
          suggestedRating: 1,
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      const tokens = meaningZh
        .split(/[；;，,、/\s]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
      const matched = tokens.filter((t) => answer.toLowerCase().includes(t.toLowerCase()))
      const missed = tokens.filter((t) => !matched.includes(t))
      if (tokens.length > 0 && matched.length === tokens.length) {
        return {
          score: 1,
          verdict: 'correct',
          matchedPoints: matched,
          missedPoints: [],
          feedback: `释义命中完整！参考：${meaningZh}`,
          mnemonic,
          suggestedRating: suggestRating(1, hintUsedCount),
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      if (tokens.length > 0 && matched.length > 0) {
        const score = Math.round((0.5 + 0.45 * (matched.length / tokens.length)) * 100) / 100
        return {
          score,
          verdict: score >= 0.75 ? 'correct' : 'partial',
          matchedPoints: matched,
          missedPoints: missed,
          feedback: `命中核心义项。完整参考：${meaningZh}`,
          mnemonic,
          suggestedRating: suggestRating(score, hintUsedCount),
          usedLlm: false,
          isSelfEvalFallback: false,
        }
      }
      if (isDeepSeekConfigured()) {
        const res = await completeJson([
          { role: 'system', content: '你是英语词义判分助手。请仅返回 JSON：{"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简短点评"}。' },
          { role: 'user', content: `单词: ${word}\n标准释义: ${meaningZh}\n用户回答: ${answer}` },
        ])
        if (res.success && res.rawJson) {
          const parsed = parseEvalJson(res.rawJson, hintUsedCount, mnemonic ?? undefined)
          if (parsed) return parsed
        }
      }
      return {
        score: 0.5,
        verdict: 'partial',
        matchedPoints: [],
        missedPoints: [`参考释义：${meaningZh}`],
        feedback: `当前进入自评模式，请对照参考释义：**${meaningZh}**`,
        mnemonic,
        suggestedRating: suggestRating(0.5, hintUsedCount),
        usedLlm: false,
        isSelfEvalFallback: true,
      }
    }

    // OpenQa sentence
    if (!answer) {
      return {
        score: 0,
        verdict: 'incorrect',
        matchedPoints: [],
        missedPoints: [`请使用目标词 ${word} 造句`],
        feedback: `未作答。参考例句：${examples[0] ?? meaningZh}`,
        mnemonic,
        suggestedRating: 1,
        usedLlm: false,
        isSelfEvalFallback: false,
      }
    }
    if (isDeepSeekConfigured()) {
      const res = await completeJson([
        { role: 'system', content: '你是英语造句批改老师。检查单词语义、词性和语法是否正确。请仅返回 JSON：{"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简明点评与地道改写"}。' },
        { role: 'user', content: `目标单词: ${word} (${p.pos ?? ''} ${meaningZh})\n用户造句: ${answer}` },
      ])
      if (res.success && res.rawJson) {
        const parsed = parseEvalJson(res.rawJson, hintUsedCount, mnemonic ?? undefined)
        if (parsed) return parsed
      }
    }
    const contains = answer.toLowerCase().includes(word.toLowerCase())
    return {
      score: contains ? 0.6 : 0.3,
      verdict: contains ? 'partial' : 'incorrect',
      matchedPoints: contains ? [`句子中使用了 ${word}`] : [],
      missedPoints: contains ? ['可在设置中填写 DeepSeek API Key 开启 AI 批改，或对照例句自评'] : [`句子中未检测到目标词 ${word}`],
      feedback: `已切换离线自评模式。参考例句：${examples[0] ?? meaningZh}`,
      mnemonic,
      suggestedRating: suggestRating(contains ? 0.6 : 0.3, hintUsedCount),
      usedLlm: false,
      isSelfEvalFallback: true,
    }
  }

  if (mod === 'java_qa' || mod === 'csharp_qa') {
    const role = mod === 'java_qa' ? 'Java 后端' : 'C# / .NET'
    const question = String(p.question || title)
    const answerSummary = String(p.answerSummary ?? '')
    const rubricPoints = Array.isArray(p.rubricPoints) ? p.rubricPoints : []
    const pitfalls = Array.isArray(p.pitfalls) ? p.pitfalls : []
    if (!answer) {
      return {
        score: 0,
        verdict: 'incorrect',
        matchedPoints: [],
        missedPoints: rubricPoints.map((r: any) => `${r.key}：${r.description}`),
        feedback: `未作答。参考核心：${answerSummary}`,
        mnemonic: null,
        suggestedRating: 1,
        usedLlm: false,
        isSelfEvalFallback: false,
      }
    }
    if (isDeepSeekConfigured()) {
      const rubricText =
        rubricPoints.length > 0
          ? rubricPoints.map((r: any) => `- [${r.key}] (权重${r.weight ?? 1}): ${r.description}`).join('\n')
          : `- 参考答案精要：${answerSummary}`
      const pitfallsText = pitfalls.length > 0 ? pitfalls.map((x: any) => `- ${x}`).join('\n') : '无'
      const res = await completeJson([
        {
          role: 'system',
          content: `你是严谨的${role}面试官与批改老师。请对照评分要点对用户回答进行语义判分，允许同义表达。${quizType === 'Feynman' ? '本次为费曼讲解模式，同时评估表达是否清晰通俗。' : ''}仅返回合法 JSON：{"score":0.0,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"2-4句点评","mnemonic":"可选助记"}`,
        },
        {
          role: 'user',
          content: `【题目】${question}\n【标准答案精要】${answerSummary}\n【评分要点】\n${rubricText}\n【常见易错点】\n${pitfallsText}\n【用户回答】\n${answer}`,
        },
      ])
      if (res.success && res.rawJson) {
        const parsed = parseEvalJson(res.rawJson, hintUsedCount)
        if (parsed) return parsed
      }
    }
    const mnemonicStr = typeof p.mnemonic === 'string' ? p.mnemonic.trim() : ''
    const fallbackMnemonic = mnemonicStr
      ? pitfalls.length > 0
        ? `记忆口诀：${mnemonicStr}｜易错提醒：${pitfalls.join('；')}`
        : `记忆口诀：${mnemonicStr}`
      : pitfalls.length > 0
      ? `易错提醒：${pitfalls.join('；')}`
      : null
    return {
      score: 0.5,
      verdict: 'partial',
      matchedPoints: [],
      missedPoints: rubricPoints.map((r: any) => `${r.key}：${r.description}`),
      feedback: `当前为离线自评模式（可在设置中填写 DeepSeek API Key 开启 AI 判分）。\n参考：${answerSummary}`,
      mnemonic: fallbackMnemonic,
      suggestedRating: suggestRating(0.5, hintUsedCount),
      usedLlm: false,
      isSelfEvalFallback: true,
    }
  }

  if (mod === 'algorithm') {
    const timeComp = String(p.timeComplexity ?? '')
    const spaceComp = String(p.spaceComplexity ?? '')
    const coreIdea = String(p.coreIdea ?? '')
    const edgeCases = Array.isArray(p.edgeCases) ? p.edgeCases.map(String) : []

    if (quizType === 'Complexity') {
      const matches = Array.from(answer.matchAll(/O\s*\([^)]+\)/gi)).map((m) => normalizeBigO(m[0]))
      const expectedTime = normalizeBigO(timeComp)
      const expectedSpace = normalizeBigO(spaceComp)
      let timeHit = Boolean(expectedTime) && matches.length >= 1 && matches[0] === expectedTime
      let spaceHit = Boolean(expectedSpace) && matches.length >= 2 && matches[1] === expectedSpace
      if (!timeHit && matches.includes(expectedTime)) timeHit = true
      if (!spaceHit && matches.length >= 2 && matches.includes(expectedSpace)) spaceHit = true
      const matched: string[] = []
      const missed: string[] = []
      if (timeHit) matched.push(`时间复杂度正确：${timeComp}`)
      else missed.push(`时间复杂度应为：${timeComp}`)
      if (spaceHit) matched.push(`空间复杂度正确：${spaceComp}`)
      else missed.push(`空间复杂度应为：${spaceComp}`)
      const score = (timeHit ? 0.5 : 0) + (spaceHit ? 0.5 : 0)
      return {
        score,
        verdict: score >= 1 ? 'correct' : score >= 0.5 ? 'partial' : 'incorrect',
        matchedPoints: matched,
        missedPoints: missed,
        feedback: score >= 1 ? `复杂度完全正确！时间 ${timeComp}，空间 ${spaceComp}。` : `参考最优复杂度：时间 ${timeComp}，空间 ${spaceComp}。`,
        mnemonic: null,
        suggestedRating: suggestRating(score, hintUsedCount),
        usedLlm: false,
        isSelfEvalFallback: false,
      }
    }

    if (!answer) {
      return {
        score: 0,
        verdict: 'incorrect',
        matchedPoints: [],
        missedPoints: [`核心思路：${coreIdea}`],
        feedback: `未作答。套路：**${p.pattern ?? ''}**｜复杂度：时间 ${timeComp}，空间 ${spaceComp}。`,
        mnemonic: null,
        suggestedRating: 1,
        usedLlm: false,
        isSelfEvalFallback: false,
      }
    }

    if (isDeepSeekConfigured()) {
      const modeHint =
        quizType === 'CodeRecall'
          ? '重点检查代码逻辑正确性、循环边界与数据结构用法'
          : '重点检查解题套路、不变量维护与边界条件'
      const res = await completeJson([
        { role: 'system', content: `你是算法面试官。${modeHint}。请仅返回合法 JSON：{"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简明点评"}` },
        { role: 'user', content: `题目：${p.name || title}（套路：${p.pattern ?? ''}）\n核心思路：${coreIdea}\n复杂度：时间 ${timeComp}，空间 ${spaceComp}\n边界条件：${edgeCases.join('；')}\n模板代码：\n${p.templateCode ?? ''}\n\n用户回答：\n${answer}` },
      ])
      if (res.success && res.rawJson) {
        const parsed = parseEvalJson(res.rawJson, hintUsedCount)
        if (parsed) return parsed
      }
    }

    return {
      score: 0.5,
      verdict: 'partial',
      matchedPoints: [],
      missedPoints: [`核心思路：${coreIdea}`],
      feedback: `离线自评模式。时间 ${timeComp} / 空间 ${spaceComp}。`,
      mnemonic: edgeCases.length > 0 ? `边界提醒：${edgeCases.join('；')}` : null,
      suggestedRating: suggestRating(0.5, hintUsedCount),
      usedLlm: false,
      isSelfEvalFallback: true,
    }
  }

  // custom_generic
  const keyPoints = Array.isArray(p.keyPoints) ? p.keyPoints.map(String) : []
  const refAnswer = String(p.answer ?? '')
  if (quizType === 'OpenQa' && !answer) {
    return {
      score: 0,
      verdict: 'incorrect',
      matchedPoints: [],
      missedPoints: keyPoints.length > 0 ? keyPoints : [`参考答案：${refAnswer}`],
      feedback: `未作答。参考答案：${refAnswer}`,
      mnemonic: p.notes ? String(p.notes) : null,
      suggestedRating: 1,
      usedLlm: false,
      isSelfEvalFallback: false,
    }
  }
  if (quizType === 'OpenQa' && (refAnswer || keyPoints.length > 0) && isDeepSeekConfigured()) {
    const res = await completeJson([
      { role: 'system', content: '你是学习助手判分老师。请对照关键要点评估用户回答，仅返回 JSON：{"score":0~1,"verdict":"correct|partial|incorrect","matchedPoints":[],"missedPoints":[],"feedback":"简短点评"}' },
      { role: 'user', content: `问题：${p.prompt || title}\n标准答案：${refAnswer}\n关键点：${keyPoints.join('；') || '无'}\n用户回答：${answer}` },
    ])
    if (res.success && res.rawJson) {
      const parsed = parseEvalJson(res.rawJson, hintUsedCount, p.notes ? String(p.notes) : undefined)
      if (parsed) return parsed
    }
  }
  return {
    score: 0.5,
    verdict: 'partial',
    matchedPoints: [],
    missedPoints: keyPoints,
    feedback: `请对照参考答案进行自评：${refAnswer}`,
    mnemonic: p.notes ? String(p.notes) : null,
    suggestedRating: suggestRating(0.5, hintUsedCount),
    usedLlm: false,
    isSelfEvalFallback: true,
  }
}

export function buildFollowupMessages(
  moduleType: string,
  title: string,
  p: Record<string, any>,
  userAnswer: string,
  evaluation: EvaluationResult,
  history: ChatMessage[]
): ChatMessage[] {
  const mod = (moduleType ?? '').toLowerCase()
  const systemText =
    mod === 'java_qa' || mod === 'csharp_qa'
      ? `你是经验丰富的${mod === 'java_qa' ? 'Java 后端' : 'C# / .NET'}资深面试官兼导师“D老师”。当前知识点：${title}。标准精要：${p.answerSummary ?? ''}。请先清晰回答追问，再视情况抛出1道更深层的追问。`
      : mod === 'algorithm'
      ? `你是算法面试导师“D老师”。题目：${title}（${p.pattern ?? ''}），核心思路：${p.coreIdea ?? ''}，时间 ${p.timeComplexity ?? ''}，空间 ${p.spaceComplexity ?? ''}。请简洁解答追问并指出边界陷阱。`
      : `你是学习助手导师“D老师”。当前知识点：${title}。请用清晰简洁的语言解答用户的追问。`

  return [
    { role: 'system', content: systemText },
    { role: 'user', content: `我刚才的回答是：${userAnswer}` },
    { role: 'assistant', content: `你的初步得分 ${Math.round(evaluation.score * 100)}%。${evaluation.feedback}` },
    ...history,
  ]
}
