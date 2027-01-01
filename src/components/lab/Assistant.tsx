import { useMemo, useState } from "react";
import { useProject, useWorkspace } from "../../stores/workspace";
import {
  assistant,
  explain,
  guide,
  suggestions,
  documentation,
  type Reply,
} from "../../engine/assistant";
import { download } from "../../services/exportService";
import { Title, FileLink } from "../common/Common";
import { Switcher, Rows } from "./Shared";
export function Assistant() {
  const p = useProject(),
    a = p.analysis,
    selected = useWorkspace((s) => s.path);
  const [path, choose] = useState(selected),
    [tab, show] = useState("Chat"),
    [query, set] = useState(""),
    [messages, respond] = useState<(Reply & { question: string })[]>([]);
  const ask = useMemo(() => assistant(p), [p]);
  const file = a.files.find((f) => f.path === path) ?? a.files[0]!;
  function send(question: string) {
    if (!question.trim()) return;
    const reply = ask(question, file.path);
    respond((old) => [{ question, ...reply }, ...old.slice(0, 19)]);
    if (reply.paths[0]) choose(reply.paths[0]);
    set("");
  }
  return (
    <div className="page stack lab">
      <Title
        title="Repository assistant"
        description="Local search and intent models answer from scanned evidence. Questions stay in this tab."
      >
        <button
          className="btn"
          onClick={() => download("README.md", documentation(a), "text/markdown")}
        >
          Generate README
        </button>
      </Title>
      <Switcher
        items={["Chat", "Explain file", "Refactoring", "Onboarding", "Documentation"]}
        active={tab}
        change={show}
      />
      {tab !== "Documentation" && tab !== "Onboarding" && (
        <div className="row">
          <small>Selected file</small>
          <select
            aria-label="Assistant file"
            value={file.path}
            onChange={(e) => choose(e.target.value)}
          >
            {a.files.map((f) => (
              <option key={f.path}>{f.path}</option>
            ))}
          </select>
          <FileLink path={file.path} label="Open source" />
        </div>
      )}
      {tab === "Chat" && (
        <>
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              send(query);
            }}
          >
            <div className="row">
              <input
                autoComplete="off"
                aria-label="Ask about your repository"
                className="grow"
                maxLength={500}
                placeholder="Where is the checkout logic?"
                value={query}
                onChange={(e) => set(e.target.value)}
              />
              <button className="btn primary" disabled={!query.trim()}>
                Ask
              </button>
            </div>
            <div className="lab-chips">
              {[
                "Explain this file",
                "What breaks if I change it?",
                "Where should I start?",
                "Which files have cycles?",
                "What should I refactor?",
              ].map((q) => (
                <button type="button" key={q} onClick={() => send(q)}>
                  {q}
                </button>
              ))}
            </div>
            <small>
              Uses file names, symbols and a bounded source index. Answers are extractive and
              rule-based. Each answer focuses the next question on its first citation.
            </small>
          </form>
          {!!messages.length && (
            <button className="self-end" onClick={() => respond([])}>
              Clear chat
            </button>
          )}
          <div className="stack" aria-live="polite">
            {messages.map((m, i) => (
              <article key={i} className="panel stack">
                <strong className="violet">{m.question}</strong>
                <div className="whitespace-pre-line">{m.text}</div>
                <div className="row">
                  {m.paths.map((path) => (
                    <FileLink key={path} path={path} />
                  ))}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {tab === "Explain file" && (
        <section className="panel stack">
          <h2>{file.name}</h2>
          <div>{explain(a, file)}</div>
          <Rows
            data={file.symbols}
            empty="No named symbols found."
            render={(s) => (
              <>
                <FileLink path={file.path} label={s.name} line={s.line} />
                <small>
                  {s.kind} · L{s.line}
                </small>
              </>
            )}
          />
        </section>
      )}
      {tab === "Refactoring" && (
        <section className="panel">
          <h2>Prioritized review</h2>
          <Rows
            data={suggestions(p)}
            render={(s) => (
              <div>
                <FileLink path={s.file} line={s.line} />
                <p>
                  {s.message} {s.advice}
                </p>
              </div>
            )}
          />
        </section>
      )}
      {tab === "Onboarding" && (
        <section className="panel">
          <h2>Start here</h2>
          <Rows
            data={guide(a)}
            render={(s, i) => (
              <>
                <strong className="violet">{i + 1}</strong>
                <div className="grow">
                  <FileLink path={s.path} />
                  <p>{s.reason}</p>
                </div>
              </>
            )}
          />
        </section>
      )}
      {tab === "Documentation" && (
        <article className="panel whitespace-pre-wrap">{documentation(a)}</article>
      )}
    </div>
  );
}
