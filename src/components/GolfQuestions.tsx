import { useRef, useState } from 'react'
import { answerOffCourse, parseQuestion } from '../lib/caddie/chat'
import type { GolfContext } from '../lib/analytics/ask'

const CHIPS = ['How did I go?', 'What cost me shots?', 'My worst holes?', 'What do I average?']

/** The caddie chat for off the course: your rounds, your averages, your clubs. */
export function GolfQuestions({ golf }: { golf: GolfContext }) {
  const [turns, setTurns] = useState<{ id: number; q: string; a: string }[]>([])
  const [text, setText] = useState('')
  const nextId = useRef(1)

  const ask = (q: string) => {
    const question = q.trim()
    if (!question) return
    const a = answerOffCourse(parseQuestion(question, golf.bag), golf)
    const id = nextId.current++
    setTurns((t) => [...t, { id, q: question, a }].slice(-4))
    setText('')
  }

  return (
    <section className="chat" aria-label="Ask about your golf" data-testid="golf-chat">
      <h2 className="section-title">Ask about your golf</h2>
      {turns.length > 0 && (
        <ol className="chat-log" aria-live="polite">
          {turns.map((t) => (
            <li key={t.id} className="chat-turn">
              <p className="chat-q">{t.q}</p>
              <p className="chat-a" data-testid="golf-answer">
                {t.a}
              </p>
            </li>
          ))}
        </ol>
      )}
      <div className="chat-chips">
        {CHIPS.map((c) => (
          <button key={c} className="chip" onClick={() => ask(c)}>
            {c}
          </button>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
      >
        <label className="visually-hidden" htmlFor="golf-input">
          Your question
        </label>
        <input
          id="golf-input"
          className="input"
          autoComplete="off"
          enterKeyHint="send"
          placeholder="e.g. how far do I hit my 7 iron?"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn" type="submit" disabled={text.trim() === ''}>
          Ask
        </button>
      </form>
    </section>
  )
}
