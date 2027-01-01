import { Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  Github,
  ArrowRight,
  ShieldCheck,
  FolderOpen,
  Play,
  LockKeyhole,
  Menu,
  Plus,
  ArrowUpRight,
} from "lucide-react";
import { Logo, Theme, Loading } from "../common/Common";
import { getDemoRepository } from "@/fixtures/demoRepository";
import { runAnalysis } from "@/services/analysisService";
import { saveProject, useWorkspace } from "@/stores/workspace";
import type { StoredProject } from "@/types/repository";
const Preview = lazy(() => import("./Preview"));
const github = "https://github.com/The-ChandanKV/pixel-perfect-screenshot";
const sections = ["Features", "How it works", "Privacy", "FAQ"];
const features = [
  ["Interactive dependency maps", "Follow imports and dependents in either direction."],
  ["Architecture", "Zoom out to folders, modules and inferred layers."],
  ["Change impact", "Trace the files that may be affected by an edit."],
  ["Circular dependencies", "See which imports lead back to the same module."],
  ["Repository analytics", "Compare file sizes, languages and connections."],
  ["Local processing", "Parse your files right inside the browser."],
];
const faq = [
  [
    "Does RepoLens upload my code?",
    "Analysis runs in a browser worker. Files stay in tab memory unless you choose to remember them on this device. Analysis metadata can include file and symbol names.",
  ],
  [
    "Which projects can I open?",
    "Open a local folder, ZIP or GitHub link. Private repositories can use a local copy or an optional read-only token on localhost.",
  ],
  [
    "Can I use it offline?",
    "Yes. Local folders, ZIPs and the demo work offline after installation. Downloading a public GitHub repository requires an internet connection.",
  ],
  [
    "Will it change my repository?",
    "No. RepoLens reads files without executing them, installing packages or writing to your project.",
  ],
  [
    "How precise is impact analysis?",
    "It traces static imports, including literal dynamic imports. Computed paths, framework conventions and runtime behavior can change actual impact.",
  ],
];
function Mini({ index: i, demo }: { index: number; demo: StoredProject | undefined }) {
  const largest = demo?.analysis.metrics.largestFiles ?? [];
  if (i === 5) return <ShieldCheck size={62} strokeWidth={1.2} />;
  return (
    <svg viewBox="0 0 260 90" className="mini" aria-hidden="true">
      {i === 4 ? (
        largest.map(({ lines, path }, j) => {
          const h = (78 * lines) / Math.max(1, largest[0]!.lines);
          return (
            <rect
              key={path}
              x={j * 40 + 14}
              y={87 - h}
              height={h}
              width="30"
              rx="3"
              fill="currentColor"
              opacity={0.28 + h / 115}
            />
          );
        })
      ) : i === 3 ? (
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M88 46Q130 -28 172 46Q130 120 88 46Z" />
          <circle cx="88" cy="46" r="7" fill="currentColor" />
          <circle cx="172" cy="46" r="7" fill="currentColor" />
        </g>
      ) : (
        <g stroke="currentColor" fill="var(--card)" strokeWidth="1.7">
          {[14, 45, 76].map((y) => (
            <g key={y}>
              <path fill="none" d={"M46 45 C89 45 80 " + y + " 123 " + y + "H216"} />
              <rect x="102" y={y - 9} rx="5" width="52" height="18" />
              <circle cx="216" cy={y} r="6" />
            </g>
          ))}
          <rect x="16" y="33" width="54" height="24" rx="6" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}
export function Landing() {
  const [demo, set] = useState<StoredProject>(),
    [error, fail] = useState(false),
    [menu, show] = useState(false);
  const navigate = useNavigate();
  const [pending, wait] = useState(false);
  const ready = useWorkspace((s) => s.ready);
  useEffect(() => {
    if (!ready) return;
    const c = new AbortController();
    runAnalysis(
      {
        id: "demo",
        settings: useWorkspace.getState().settings,
        selection: { kind: "demo", files: getDemoRepository() },
      },
      c.signal,
    )
      .then(set)
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    return () => c.abort();
  }, [ready]);
  useEffect(() => {
    if (pending && demo)
      void saveProject(demo).then(() => navigate({ to: "/project/$id", params: { id: "demo" } }));
  }, [pending, demo, navigate]);
  async function launch() {
    if (error) return navigate({ to: "/workspace" });
    wait(true);
  }
  return (
    <div className="landing">
      <header>
        <div className="navwrap">
          <Logo />
          <nav className={menu ? "shown" : ""}>
            {sections.map((s) => (
              <a onClick={() => show(false)} key={s} href={"#" + s.replaceAll(" ", "-")}>
                {s}
              </a>
            ))}
          </nav>
          <div className="navright">
            <a href={github} aria-label="GitHub" target="_blank" rel="noreferrer" className="icon">
              <Github />
            </a>
            <Theme />
            <Link className="btn primary" to="/workspace">
              Launch Workspace <ArrowUpRight />
            </Link>
            <button className="icon burger" aria-label="Menu" onClick={() => show(!menu)}>
              <Menu />
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="hero">
          <div className="badge">
            <ShieldCheck />
            Local-first. Private by design.
          </div>
          <h1>
            Understand your
            <br />
            codebase. <em>Visually.</em>
          </h1>
          <p>
            Transform complex repositories into interactive dependency maps. Explore architecture,
            trace connections and understand the impact of every change.
          </p>
          <div className="actions">
            <Link className="btn primary" to="/workspace">
              <FolderOpen />
              Open a Repository
            </Link>
            <button className="btn" onClick={launch}>
              <Play />
              {pending && !error ? "Opening demo…" : "Explore Live Demo"}
            </button>
          </div>
          <small>
            <LockKeyhole />
            No sign-up. No API keys. Your code stays on your device.
          </small>
        </div>
        <div className="showcase">
          {error ? (
            <button className="btn" onClick={() => location.reload()}>
              Reload graph
            </button>
          ) : (
            <Suspense fallback={<Loading />}>
              {demo ? <Preview a={demo.analysis} launch={launch} /> : <Loading />}
            </Suspense>
          )}
        </div>
        <section id="Features" className="marketing">
          <span className="eyebrow">Features</span>
          <h2>See how the pieces fit.</h2>
          <div className="bento">
            {features.map(([title, body], i) => (
              <article key={title}>
                <div>
                  <Mini index={i} demo={demo} />
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="How-it-works" className="marketing">
          <span className="eyebrow">How it works</span>
          <h2>From repository to graph.</h2>
          <div className="steps">
            {[
              "Choose a folder, ZIP or public GitHub repository.",
              "Parse imports locally in your browser.",
              "Follow a connection straight to the source.",
            ].map((s, i) => (
              <article key={s}>
                <code>0{i + 1}</code>
                <p>{s}</p>
              </article>
            ))}
          </div>
          <h3>Supported languages</h3>
          <p>
            Parse TypeScript, JavaScript, TSX and JSX. Trace common imports in Python, Java, Go,
            Rust, C, C++, C#, PHP and Kotlin. Explore SQL and Prisma relationships.
          </p>
        </section>
        <section id="Privacy" className="marketing">
          <span className="eyebrow">Privacy and security</span>
          <h2>Your code stays yours.</h2>
          <p>
            RepoLens reads source as text and never runs it. Analysis metadata stays in your
            browser. Source files stay in tab memory by default. Control what you keep or clear
            everything in Settings.
          </p>
        </section>
        <section id="FAQ" className="marketing">
          <h2>Frequently asked questions</h2>
          {faq.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <Plus />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
        <section className="marketing text-center">
          <h2>Explore your codebase.</h2>
          <Link className="btn primary" to="/workspace">
            Launch Workspace <ArrowRight />
          </Link>
        </section>
      </main>
      <footer>
        <Logo />
        <a href={github}>GitHub</a>
        <a href="#Privacy">Privacy</a>
      </footer>
    </div>
  );
}
