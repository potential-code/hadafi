/**
 * Reads the correct answer of a question in the WordPress course export.
 *
 * WordPress stores it in more than one way, and the import must read all of
 * them. Most multiple-choice questions carry it twice: as `is_correct` on the
 * answers and as `correct_answer_raw`, a PHP-serialized array of the correct
 * answers' 1-based `index` (`a:1:{i:0;s:1:"2";}`). Some carry only a plain
 * 1-based index in `correct_answer_raw` ("3") and no `is_correct` flag at all.
 * True/false questions carry `correct_answer` ("true" / "false").
 *
 * The importers used to read only `is_correct` and fell back to the first
 * option when no flag was set, which made the first option "correct" on every
 * question stored the second way (22 Hadafi pre-test questions). This never
 * guesses: when the answer can't be determined, it says why, and the importer
 * must stop or skip the question.
 */

export interface WpAnswer {
  index: number
  text: string
  is_correct: boolean
}

export interface WpQuizQuestion {
  question_id?: number
  type: string
  answers?: WpAnswer[]
  correct_answer?: string
  correct_answer_raw?: string
}

export type CorrectAnswer =
  | { ok: true; index: number }
  | { ok: false; reason: string }

type RawAnswer =
  | { kind: 'none' }
  | { kind: 'indexes'; indexes: number[] }
  | { kind: 'unrecognised'; raw: string }

/** The 1-based answer indexes in `correct_answer_raw`, in either format. */
export function parseCorrectAnswerRaw(raw: string | undefined | null): RawAnswer {
  if (raw == null || raw.trim() === '') return { kind: 'none' }
  const text = raw.trim()

  // A plain index: "3"
  if (/^\d+$/.test(text)) return { kind: 'indexes', indexes: [Number(text)] }

  // A PHP-serialized array: a:2:{i:0;s:1:"1";i:1;s:1:"3";} (values may also be i:<n>;)
  const array = text.match(/^a:(\d+):\{(.*)\}$/s)
  if (array) {
    const declared = Number(array[1])
    const body = array[2]!
    const entry = /i:\d+;(?:s:\d+:"(\d+)"|i:(\d+));/gy
    const indexes: number[] = []
    let consumed = 0
    let m: RegExpExecArray | null
    while ((m = entry.exec(body)) !== null) {
      indexes.push(Number(m[1] ?? m[2]))
      consumed = entry.lastIndex
    }
    if (consumed === body.length && indexes.length === declared) {
      return declared === 0 ? { kind: 'none' } : { kind: 'indexes', indexes }
    }
  }
  return { kind: 'unrecognised', raw }
}

const sameSet = (a: number[], b: number[]) => {
  const x = [...a].sort((p, q) => p - q)
  const y = [...b].sort((p, q) => p - q)
  return x.length === y.length && x.every((v, i) => v === y[i])
}

/**
 * The 0-based position, in `answers` as exported (true/false: 0 = True,
 * 1 = False), of the one correct answer.
 */
export function resolveCorrectAnswer(q: WpQuizQuestion): CorrectAnswer {
  if (q.type === 'truefalse') {
    const value = q.correct_answer?.trim().toLowerCase()
    if (value === 'true') return { ok: true, index: 0 }
    if (value === 'false') return { ok: true, index: 1 }
    return { ok: false, reason: `true/false question with correct_answer ${JSON.stringify(q.correct_answer ?? null)}` }
  }

  if (q.type !== 'multi') return { ok: false, reason: `question type "${q.type}" has no correct answer to read` }

  const answers = q.answers ?? []
  if (answers.length === 0) return { ok: false, reason: 'multiple-choice question with no answers' }

  const raw = parseCorrectAnswerRaw(q.correct_answer_raw)
  if (raw.kind === 'unrecognised') {
    return { ok: false, reason: `correct_answer_raw in an unknown format: ${JSON.stringify(raw.raw)}` }
  }
  const flagged = answers.filter(a => a.is_correct === true).map(a => a.index)

  if (raw.kind === 'indexes' && flagged.length > 0 && !sameSet(raw.indexes, flagged)) {
    return {
      ok: false,
      reason: `correct_answer_raw says answer ${raw.indexes.join(', ')} but is_correct marks answer ${flagged.join(', ')}`,
    }
  }

  const correct = raw.kind === 'indexes' ? raw.indexes : flagged
  if (correct.length === 0) return { ok: false, reason: 'no correct answer marked' }
  if (correct.length > 1) {
    return { ok: false, reason: `${correct.length} correct answers (${correct.join(', ')}); a multiple-choice question here has exactly one` }
  }

  const position = answers.findIndex(a => a.index === correct[0])
  if (position === -1) {
    return { ok: false, reason: `the correct answer is index ${correct[0]}, which is not one of the answers` }
  }
  return { ok: true, index: position }
}

// ── Pre-tests in a course export ──────────────────────────────────────────────

interface WpExportLike {
  course: {
    modules: Array<{
      units: Array<{ title: string; quiz?: { type?: string; questions?: WpQuizQuestion[] } }>
    }>
  }
}

/** The unit the Hadafi import turns into the course's pre-test: the first `quiz_noblock` quiz with questions. */
export function findPreTestUnit<E extends WpExportLike>(wpExport: E): E['course']['modules'][number]['units'][number] | undefined {
  return wpExport.course.modules
    .flatMap(m => m.units)
    .find(u => u.quiz?.type === 'quiz_noblock' && (u.quiz.questions?.length ?? 0) > 0)
}

export interface UnresolvedQuestion {
  questionId: number | undefined
  reason: string
}

/** The pre-test questions the import would bring in whose correct answer can't be determined. */
export function unresolvedPreTestQuestions(wpExport: WpExportLike): UnresolvedQuestion[] {
  const unit = findPreTestUnit(wpExport)
  return (unit?.quiz?.questions ?? [])
    .filter(q => q.type === 'multi')
    .map(q => ({ questionId: q.question_id, result: resolveCorrectAnswer(q) }))
    .filter((r): r is { questionId: number | undefined; result: { ok: false; reason: string } } => !r.result.ok)
    .map(r => ({ questionId: r.questionId, reason: r.result.reason }))
}
