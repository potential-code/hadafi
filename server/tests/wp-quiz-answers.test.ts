import { describe, it, expect } from 'bun:test'
import fs from 'fs'
import path from 'path'
import {
  parseCorrectAnswerRaw,
  resolveCorrectAnswer,
  findPreTestUnit,
  unresolvedPreTestQuestions,
  type WpQuizQuestion,
} from '../db/seed/wpQuizAnswers'

/**
 * The WordPress course export stores a question's correct answer in more
 * than one format. The importers used to read only `is_correct` and made the
 * first option "correct" whenever it was missing (22 Hadafi pre-test
 * questions stored the answer as a plain index). Pure tests: no database.
 */

const answers = (n: number, correct: number[] = []) =>
  Array.from({ length: n }, (_, i) => ({ index: i + 1, text: `Option ${i + 1}`, is_correct: correct.includes(i + 1) }))

describe('parseCorrectAnswerRaw', () => {
  it('reads a PHP-serialized array of 1-based indexes', () => {
    expect(parseCorrectAnswerRaw('a:1:{i:0;s:1:"2";}')).toEqual({ kind: 'indexes', indexes: [2] })
    expect(parseCorrectAnswerRaw('a:2:{i:0;s:1:"1";i:1;s:1:"3";}')).toEqual({ kind: 'indexes', indexes: [1, 3] })
    expect(parseCorrectAnswerRaw('a:1:{i:0;i:4;}')).toEqual({ kind: 'indexes', indexes: [4] })
    expect(parseCorrectAnswerRaw('a:1:{i:0;s:2:"12";}')).toEqual({ kind: 'indexes', indexes: [12] })
  })

  it('reads a plain 1-based index', () => {
    expect(parseCorrectAnswerRaw('3')).toEqual({ kind: 'indexes', indexes: [3] })
    expect(parseCorrectAnswerRaw(' 1 ')).toEqual({ kind: 'indexes', indexes: [1] })
  })

  it('treats empty values as no answer', () => {
    expect(parseCorrectAnswerRaw(undefined)).toEqual({ kind: 'none' })
    expect(parseCorrectAnswerRaw('')).toEqual({ kind: 'none' })
    expect(parseCorrectAnswerRaw('a:0:{}')).toEqual({ kind: 'none' })
  })

  it('flags anything else instead of guessing', () => {
    expect(parseCorrectAnswerRaw('b')).toEqual({ kind: 'unrecognised', raw: 'b' })
    expect(parseCorrectAnswerRaw('a:2:{i:0;s:1:"1";}').kind).toBe('unrecognised') // count does not match
    expect(parseCorrectAnswerRaw('a:1:{i:0;s:1:"x";}').kind).toBe('unrecognised')
  })
})

describe('resolveCorrectAnswer', () => {
  it('format 1: serialized array plus is_correct flags', () => {
    const q: WpQuizQuestion = { type: 'multi', answers: answers(3, [2]), correct_answer_raw: 'a:1:{i:0;s:1:"2";}' }
    expect(resolveCorrectAnswer(q)).toEqual({ ok: true, index: 1 })
  })

  it('format 2 (the 22 pre-test questions): plain index, no is_correct flag', () => {
    // question 298, Call Center Essentials: raw "1", no flags
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(3), correct_answer_raw: '1' })).toEqual({ ok: true, index: 0 })
    // question 698, Planning and Time Management: raw "5", no flags. The old import said 0.
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(5), correct_answer_raw: '5' })).toEqual({ ok: true, index: 4 })
  })

  it('is_correct flags alone', () => {
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(4, [3]) })).toEqual({ ok: true, index: 2 })
  })

  it('maps by WordPress index, not by array position', () => {
    const shuffled = [
      { index: 2, text: 'B', is_correct: false },
      { index: 3, text: 'C', is_correct: false },
      { index: 1, text: 'A', is_correct: false },
    ]
    expect(resolveCorrectAnswer({ type: 'multi', answers: shuffled, correct_answer_raw: '1' })).toEqual({ ok: true, index: 2 })
  })

  it('true/false questions', () => {
    expect(resolveCorrectAnswer({ type: 'truefalse', correct_answer: 'true' })).toEqual({ ok: true, index: 0 })
    expect(resolveCorrectAnswer({ type: 'truefalse', correct_answer: 'False' })).toEqual({ ok: true, index: 1 })
    expect(resolveCorrectAnswer({ type: 'truefalse' }).ok).toBe(false)
  })

  it('never falls back to the first option when no answer is marked', () => {
    const r = resolveCorrectAnswer({ type: 'multi', answers: answers(4) })
    expect(r).toEqual({ ok: false, reason: 'no correct answer marked' })
  })

  it('refuses conflicting, multiple, out-of-range or unreadable answers', () => {
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(3, [1]), correct_answer_raw: '2' }).ok).toBe(false)
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(3, [1, 3]), correct_answer_raw: 'a:2:{i:0;s:1:"1";i:1;s:1:"3";}' }).ok).toBe(false)
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(3), correct_answer_raw: '7' }).ok).toBe(false)
    expect(resolveCorrectAnswer({ type: 'multi', answers: answers(3), correct_answer_raw: 'b' }).ok).toBe(false)
    expect(resolveCorrectAnswer({ type: 'multi', answers: [] , correct_answer_raw: '1' }).ok).toBe(false)
    expect(resolveCorrectAnswer({ type: 'open' }).ok).toBe(false)
  })
})

// ── The real export ───────────────────────────────────────────────────────────

const HADAFI_DIR = path.resolve(import.meta.dir, '../db/seed/seed-data/hadafi-courses')

// The 22 Hadafi pre-test questions that store only a plain index, with the
// 0-based answer WordPress has for each (read from correct_answer_raw).
// Before this fix all 22 were imported with answer 0.
const PLAIN_INDEX_QUESTIONS: Record<number, number> = {
  298: 0, 347: 2, 348: 0, 349: 2, 406: 3, 455: 0, 490: 3, 491: 0, 492: 2, 493: 3, 531: 3,
  698: 4, 852: 2, 905: 1, 906: 2, 907: 1, 1904: 3, 2010: 1, 2011: 0, 2012: 3, 2013: 4, 2048: 2,
}

describe('the Hadafi WordPress export', () => {
  const folders = fs.readdirSync(HADAFI_DIR).filter(f => fs.existsSync(path.join(HADAFI_DIR, f, 'course.json')))
  const exports = folders.map(f => JSON.parse(fs.readFileSync(path.join(HADAFI_DIR, f, 'course.json'), 'utf-8')))
  const preTestQuestions = exports.flatMap(e => (findPreTestUnit(e)?.quiz?.questions ?? []).filter((q: WpQuizQuestion) => q.type === 'multi'))

  it('every one of the 117 pre-test questions has a readable correct answer', () => {
    expect(preTestQuestions.length).toBe(117)
    expect(exports.flatMap(e => unresolvedPreTestQuestions(e))).toEqual([])
  })

  it('reproduces the WordPress answer for every pre-test question', () => {
    let plain = 0
    for (const q of preTestQuestions as WpQuizQuestion[]) {
      const r = resolveCorrectAnswer(q)
      expect(r.ok).toBe(true)
      if (!r.ok) continue
      const flagged = (q.answers ?? []).findIndex(a => a.is_correct)
      if (flagged >= 0) {
        expect(r.index).toBe(flagged)
      } else {
        plain++
        expect(PLAIN_INDEX_QUESTIONS[q.question_id!]).toBe(r.index)
      }
    }
    expect(plain).toBe(Object.keys(PLAIN_INDEX_QUESTIONS).length)
  })
})
