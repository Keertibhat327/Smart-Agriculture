import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { Bot, Loader2, MessageCircle, Send, Sparkles, UserRound, X } from "lucide-react";

export interface AgricultureChatContext {
  area: string;
  talukOrRegion: string;
  coordinates?: [number, number];
  dataMode?: string;
  sources?: string[];
  climate?: unknown;
  soil?: unknown;
  risk?: unknown;
  cropScreen?: unknown;
  districtCropEvidence?: unknown;
}

interface ChatMessage { role: "user" | "assistant"; content: string }

const suggestions = [
  "What should I consider before sowing here?",
  "Explain the main risks for this area.",
  "Compare the top crop options.",
];

export default function AgricultureAssistant({ context, onClose }: { context: AgricultureChatContext | null; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, loading]);

  const sendMessage = async (raw: string) => {
    const content = raw.trim();
    if (!content || loading) return;
    const next = [...messages, { role: "user" as const, content }].slice(-12);
    setMessages(next);
    setDraft("");
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/agri-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, context }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The assistant could not answer just now.");
      if (typeof result.answer !== "string") throw new Error("The assistant returned an invalid response.");
      const assistantMessage: ChatMessage = { role: "assistant", content: result.answer as string };
      setMessages(current => [...current, assistantMessage].slice(-12));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The assistant could not answer just now.");
    } finally { setLoading(false); }
  };

  const submit = (event: FormEvent) => { event.preventDefault(); void sendMessage(draft); };
  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(draft); }
  };

  return <div className="feature-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="feature-window agriculture-chat-window" role="dialog" aria-modal="true" aria-labelledby="agri-chat-title">
      <header className="feature-window-header"><div><span className="eyebrow">Location-aware help</span><h2 id="agri-chat-title"><MessageCircle size={21} /> Ask the agriculture assistant</h2><p className="assistant-context"><span className="assistant-status-dot" />{context ? `Area context: ${context.area} · ${context.talukOrRegion}` : "General agriculture questions · select an area for local context"}</p></div><button className="feature-close" aria-label="Close agriculture assistant" onClick={onClose}><X size={20} /></button></header>
      <div className="assistant-notice"><Sparkles size={16} /><span>Answers use the selected area’s available climate, soil, risk, and crop-screen data. Missing data will be called out.</span></div>
      <div className="assistant-messages" ref={scrollRef} aria-live="polite">
        {!messages.length && <div className="assistant-welcome"><span><Bot size={23} /></span><h3>What would you like to understand?</h3><p>Ask about land conditions, risks, crop options, sowing considerations, or what information is still missing.</p><div className="assistant-suggestions">{suggestions.map(prompt => <button key={prompt} onClick={() => void sendMessage(prompt)}>{prompt}</button>)}</div></div>}
        {messages.map((message, index) => <article key={`${index}-${message.role}`} className={`assistant-message ${message.role}`}><span className="assistant-avatar">{message.role === "user" ? <UserRound size={15} /> : <Bot size={16} />}</span><div><strong>{message.role === "user" ? "You" : "Agri assistant"}</strong><p>{message.content}</p></div></article>)}
        {loading && <div className="assistant-thinking"><Loader2 size={16} className="spin" /> Reviewing the available area information…</div>}
        {error && <p className="assistant-error" role="alert">{error}{/GEMINI_API_KEY/.test(error) && <span> For local use, add your key to <code>.env.local</code> and restart the launcher.</span>}</p>}
      </div>
      <form className="assistant-composer" onSubmit={submit}><textarea aria-label="Ask an agriculture question" value={draft} onChange={event => setDraft(event.target.value.slice(0, 1500))} onKeyDown={onInputKeyDown} placeholder="Ask about this land, its risks, or crop options…" rows={2} /><div className="assistant-composer-footer"><small>{draft.length}/1500 · Shift+Enter for a new line</small><button className="primary-button" type="submit" disabled={loading || !draft.trim()}><Send size={16} /> Send</button></div></form>
      <p className="assistant-privacy">AI answers may be wrong and are not certified agronomic advice. Your message and the selected area summary are sent to the configured AI provider; do not enter private personal information.</p>
    </section>
  </div>;
}
