import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { streamAi } from "../lib/ai";
import { pick } from "../lib/i18n";

const S = pick({
  en: { busy: "Writing the explanation…" },
  id: { busy: "Menyusun penjelasan…" },
});

// The markdown renderer is only needed once an explanation arrives.
const MarkdownText = lazy(() => import("./MarkdownText"));

type Props = {
  path: "explain" | "outlook";
  body: unknown;
  /** A new key (other region, source, month…) makes the current answer stale. */
  resetKey: string;
  label: string;
};

/** A button that streams a plain-language AI reading of the open region. */
export default function ExplainCard({ path, body, resetKey, label }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setText("");
    setError(null);
    setBusy(false);
  }, [resetKey]);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function explain() {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setText("");
    setError(null);
    setBusy(true);
    try {
      await streamAi(
        path,
        body,
        (event) => {
          if (event.type === "text") setText((t) => t + event.text);
          else if (event.type === "error") setError(event.message);
        },
        ctrl.signal,
      );
    } catch {
      // aborted
    } finally {
      if (abortRef.current === ctrl) setBusy(false);
    }
  }

  return (
    <section className="explain">
      {!text && !busy && (
        <button type="button" className="secondary" onClick={() => void explain()}>
          {label}
        </button>
      )}
      {busy && !text && <p className="muted small">{S.busy}</p>}
      {text && (
        <Suspense fallback={<p className="explain-text">{text}</p>}>
          <MarkdownText text={text} className="explain-text" />
        </Suspense>
      )}
      {error && <p className="ai-error">{error}</p>}
    </section>
  );
}
