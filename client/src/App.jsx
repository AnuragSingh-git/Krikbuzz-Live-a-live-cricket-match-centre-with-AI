import React, { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Radio, MessageCircle, Brain, Medal, Send, LogIn, LogOut, Wifi, WifiOff, ChevronRight, Flame, ShieldCheck } from "lucide-react";
const API = import.meta.env.VITE_API_URL || "";
const call = async (path, options = {}) => { const token = localStorage.getItem("kb_token"); const res = await fetch(API + path, { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } }); const data = await res.json().catch(() => ({})); if (!res.ok) throw Error(data.error || "Request failed"); return data; };
function App() {
    const [user, setUser] = useState(() => JSON.parse(localStorage.getItem("kb_user") || "null"));
    const [mode, setMode] = useState("demo");
    const [authMode, setAuthMode] = useState("login"), [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
    const [match, setMatch] = useState(null), [balls, setBalls] = useState([]), [online, setOnline] = useState(false), [tab, setTab] = useState("live");
    const [chat, setChat] = useState([]), [chatText, setChatText] = useState(""), [question, setQuestion] = useState("Who is the top scorer?"), [answer, setAnswer] = useState("");
    const [leaderboard, setLeaderboard] = useState([]), [bucket, setBucket] = useState("6-10"), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
    const wsRef = useRef(null), lastSeq = useRef(0), chatEnd = useRef(null);
    const refresh = async () => { try { const [m, b, c, l] = await Promise.all([call("/api/matches"), call(`/api/matches/demo/balls?since=0`), call("/api/matches/demo/chat"), call("/api/matches/demo/leaderboard")]); setMatch(m[0]); setBalls(b.balls); lastSeq.current = b.balls.at(-1)?.seq || 0; setChat(c.messages.reverse()); setLeaderboard(l.leaderboard); } catch (e) { setNotice(e.message); } };
    useEffect(() => { refresh(); const t = setInterval(refresh, 12000); return () => clearInterval(t); }, []);
    useEffect(() => { let ws; let stopped = false; const connect = () => { const base = API ? new URL(API, location.href) : location; const protocol = location.protocol === "https:" ? "wss:" : "ws:"; ws = new WebSocket(`${protocol}//${base.host}/ws?matchId=demo&since=${lastSeq.current}`); wsRef.current = ws; ws.onopen = () => setOnline(true); ws.onclose = () => { setOnline(false); if (!stopped) setTimeout(connect, 1200); }; ws.onerror = () => ws.close(); ws.onmessage = e => { const msg = JSON.parse(e.data); if (msg.type === "ball") { if (msg.seq > lastSeq.current) { lastSeq.current = msg.seq; setBalls(prev => [...prev, msg].slice(-250)); setMatch(prev => prev ? { ...prev, lastSeq: msg.seq } : prev); } } else if (msg.type === "commentary") setBalls(prev => prev.map(ball => ball.seq === msg.seq ? { ...ball, commentary: msg.commentary } : ball)); else if (msg.type === "chat") setChat(prev => [...prev, msg.message].slice(-60)); else if (msg.type === "innings_summary") setNotice(msg.summary); }; }; connect(); return () => { stopped = true; ws?.close(); }; }, []);
    useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);
    const score = useMemo(() => { const current = balls.filter(b => b.innings === 1); const legal = current.filter(b => b.legal).length; const runs = current.reduce((s, b) => s + (b.totalRuns ?? b.runs ?? 0), 0); const wickets = current.filter(b => b.wicket).length; return { runs, wickets, overs: `${Math.floor(legal / 6)}.${legal % 6}`, rr: legal ? (runs / (legal / 6)).toFixed(2) : "0.00" }; }, [balls]);
    const submitAuth = async e => { e.preventDefault(); setBusy(true); setNotice(""); try { const path = authMode === "login" ? "/api/auth/login" : "/api/auth/signup"; const data = await call(path, { method: "POST", body: JSON.stringify(authForm) }); localStorage.setItem("kb_token", data.token); localStorage.setItem("kb_user", JSON.stringify(data.user)); setUser(data.user); setNotice("Welcome to the stands!"); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
    const sendChat = async e => { e.preventDefault(); if (!chatText.trim()) return; try { await call("/api/matches/demo/chat", { method: "POST", body: JSON.stringify({ text: chatText }) }); setChatText(""); setNotice(""); } catch (e) { setNotice(e.message); } };
    const predict = async () => { try { const current = balls.at(-1); const over = current?.over ?? 0; await call("/api/matches/demo/predictions", { method: "POST", body: JSON.stringify({ innings: 1, over: over + 1, bucket }) }); setNotice(`Prediction locked for over ${over + 1}.`); } catch (e) { setNotice(e.message); } };
    const ask = async e => { e.preventDefault(); setAnswer("Thinking…"); try { const d = await call("/api/matches/demo/ask", { method: "POST", body: JSON.stringify({ question }) }); setAnswer(d.answer); } catch (e) { setAnswer(e.message); } };
    const logout = () => { localStorage.removeItem("kb_token"); localStorage.removeItem("kb_user"); setUser(null); };
    const recent = [...balls].slice(-12).reverse();
    return <div className="min-h-screen bg-ink text-white"><header className="border-b border-white/10 sticky top-0 z-20 bg-ink/90 backdrop-blur"><div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between"><div className="flex items-center gap-3"><div className="logo">K</div><div><div className="font-black tracking-tight text-xl">KRiK<span className="text-lime">BUZZ</span></div><div className="text-[10px] tracking-[.25em] text-muted">LIVE MATCH CENTRE</div></div></div><div className="flex items-center gap-3 text-xs"><div className="flex gap-1 rounded-lg bg-black/20 p-1"><button onClick={() => setMode("demo")} className={`tab ${mode === "demo" ? "tab-active" : ""}`}>Demo</button><button onClick={() => setMode("real")} className={`tab ${mode === "real" ? "tab-active" : ""}`}>Real matches</button></div>{mode === "demo" && (online ? <span className="text-lime flex gap-1 items-center"><Wifi size={14} /> LIVE CONNECTED</span> : <span className="text-amber-300 flex gap-1 items-center"><WifiOff size={14} /> RECONNECTING</span>)}{user ? <><span className="hidden sm:block text-muted">{user.name} · {user.role}</span><button onClick={logout} className="iconbtn" aria-label="Log out"><LogOut size={16} /></button></> : <button onClick={() => document.getElementById(mode === "real" ? "real-auth" : "auth")?.scrollIntoView({ behavior: "smooth" })} className="btn-secondary"><LogIn size={14} /> Sign in</button>}</div></div></header>
        <main className="max-w-7xl mx-auto px-4 py-6">
            {mode === "real" ? <RealMatchBrowser user={user} onUserChange={setUser} /> : <>
            {notice && <div role="status" className="mb-4 rounded-xl border border-lime/20 bg-lime/10 text-lime px-4 py-3 text-sm flex justify-between gap-3">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5"><div><div className="eyebrow"><span className="live-dot" /> MATCH 01 · DEMO ARENA</div><h1 className="text-2xl sm:text-3xl font-black mt-1">The game is <span className="text-lime">always on.</span></h1></div><div className="text-xs text-muted flex items-center gap-2"><Activity size={15} /> Ball-by-ball · Auto-updating</div></div>
            <section className="score-hero rounded-3xl p-5 sm:p-8 mb-5"><div className="flex justify-between items-center text-xs text-muted"><span className="tracking-widest">INTERNATIONAL · T20</span><span className="pill"><span className="live-dot" /> LIVE</span></div><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-8 py-7"><div><div className="flag">🇮🇳</div><div className="text-lg sm:text-2xl font-black mt-2">INDIA</div><div className="text-xs text-muted">The Men in Blue</div></div><div className="text-center"><div className="text-xs text-muted tracking-widest mb-2">VS</div><div className="text-xl sm:text-2xl font-black text-white/50">✦</div></div><div className="text-right"><div className="flag ml-auto">🇦🇺</div><div className="text-lg sm:text-2xl font-black mt-2">AUSTRALIA</div><div className="text-xs text-muted">The Aussies</div></div></div><div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 border-t border-white/10 pt-5"><div><div className="text-xs text-muted mb-1">INDIA · 1ST INNINGS</div><div className="score-number">{score.runs}<span className="text-white/50">/{score.wickets}</span></div><div className="text-sm text-muted mt-1">Overs <b className="text-white">{score.overs}</b> <span className="mx-2">·</span> CRR <b className="text-lime">{score.rr}</b></div></div><div className="grid grid-cols-3 gap-2"><Stat label="RUNS" value={score.runs} /><Stat label="WICKETS" value={score.wickets} /><Stat label="RUN RATE" value={score.rr} /></div></div></section>
            <div className="grid lg:grid-cols-[1.55fr_1fr] gap-5"><section className="panel rounded-2xl overflow-hidden"><div className="flex items-center justify-between p-4 border-b border-white/10"><div><h2 className="font-bold">Match centre</h2><p className="text-xs text-muted">Live delivery stream</p></div><div className="flex gap-1 bg-ink p-1 rounded-lg">{["live", "predictions", "leaderboard"].map(x => <button key={x} onClick={() => setTab(x)} className={`tab ${tab === x ? "tab-active" : ""}`}>{x}</button>)}</div></div>
                {tab === "live" ? <div className="p-4"><div className="flex items-center gap-2 text-xs text-muted mb-3"><Radio size={14} className="text-lime" /> BALL-BY-BALL COMMENTARY <span className="ml-auto">{balls.length} deliveries stored</span></div>{recent.length ? recent.map(b => <div key={b.seq} className="ball-row"><div className="ball-over">{b.over}.{b.ball}</div><div className="flex-1 min-w-0"><div className="text-sm font-semibold">{b.wicket ? <span className="text-rose-300">WICKET! </span> : null}{b.commentary || `${b.totalRuns} ${b.totalRuns === 1 ? "run" : "runs"}`}</div>{(b.batter || b.bowler) && <div className="text-xs text-muted mt-1">{[b.batter, b.bowler].filter(Boolean).join(" · ")}</div>}</div><div className={`run-chip ${b.wicket ? "wicket" : b.totalRuns >= 4 ? "boundary" : ""}`}>{b.wicket ? "W" : b.totalRuns}</div></div>) : <div className="empty">Waiting for the first delivery…</div>}</div> : tab === "predictions" ? <div className="p-5"><div className="eyebrow">PREDICT THE OVER</div><h3 className="text-xl font-bold mt-2">How many runs next over?</h3><p className="text-sm text-muted mt-1">Lock your call before the over begins. Exact = 10 pts · Adjacent = 3 pts.</p><div className="grid grid-cols-3 gap-2 my-5">{["0-5", "6-10", "11+"].map(x => <button key={x} onClick={() => setBucket(x)} className={`pick ${bucket === x ? "pick-active" : ""}`}>{x}<small>RUNS</small></button>)}</div><button disabled={!user} onClick={predict} className="btn-primary w-full">{user ? "Lock my prediction" : "Sign in to predict"} <ChevronRight size={16} /></button><p className="text-xs text-muted mt-3">One prediction per fan per over. Predictions lock automatically once the over starts.</p></div> : <div className="p-4"><div className="eyebrow mb-3">TOP FANS · SEASON SCORE</div>{leaderboard.length ? leaderboard.map((p, i) => <div className="leader-row" key={p._id}><span className="rank">{i + 1}</span><span className="flex-1 font-semibold">{p.name}</span><span className="text-lime font-black">{p.points} pts</span></div>) : <div className="empty">No points yet. Make the first prediction!</div>}</div>}</section>
                <div className="space-y-5"><section className="panel rounded-2xl overflow-hidden"><div className="p-4 border-b border-white/10 flex items-center gap-2"><MessageCircle size={17} className="text-lime" /><div><h2 className="font-bold">Fan zone</h2><p className="text-xs text-muted">The stands are talking</p></div><span className="ml-auto text-xs text-muted">{chat.length} messages</span></div><div className="chat-list p-4 space-y-3">{chat.length ? chat.slice(-18).map((m, i) => <div key={m._id || m.id || i} className="flex gap-2"><div className="avatar">{(m.name || "F")[0].toUpperCase()}</div><div className="min-w-0"><div className="text-xs font-bold">{m.name || "Fan"} <span className="text-muted font-normal ml-1">{m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "now"}</span></div><p className="text-sm text-white/80 break-words">{m.text}</p></div></div>) : <div className="empty">Be the first to cheer!</div>}<div ref={chatEnd} /></div><form onSubmit={sendChat} className="p-3 border-t border-white/10 flex gap-2"><input aria-label="Chat message" value={chatText} onChange={e => setChatText(e.target.value)} maxLength={300} placeholder={user ? "Say something to the fans…" : "Sign in to join chat"} disabled={!user} className="chat-input" /><button disabled={!user || !chatText.trim()} className="send" aria-label="Send message"><Send size={16} /></button></form><div className="px-4 pb-3 text-[10px] text-muted flex items-center gap-1"><ShieldCheck size={12} /> Keyword-filtered · 5 messages / 10 sec</div></section>
                    <section className="panel rounded-2xl p-4"><div className="flex items-center gap-2"><Brain size={18} className="text-lime" /><div><h2 className="font-bold">Ask the match</h2><p className="text-xs text-muted">Gemini-powered · grounded in match data</p></div></div><form onSubmit={ask} className="mt-3"><input value={question} onChange={e => setQuestion(e.target.value)} className="chat-input" placeholder="Ask about this match…" /><button className="btn-primary w-full mt-2">Ask Krikbuzz <ChevronRight size={15} /></button></form>{answer && <div className="answer mt-3"><div className="eyebrow mb-1">MATCH ANSWER</div><p className="text-sm leading-relaxed">{answer}</p></div>}</section></div></div>
            <section id="auth" className="mt-5 panel rounded-2xl p-5"><div className="flex items-center justify-between flex-wrap gap-3"><div><h2 className="font-bold">{user ? "You're in the stands!" : "Join the Krikbuzz crowd"}</h2><p className="text-xs text-muted">{user ? `Signed in as ${user.email}` : "Sign in to predict, chat and climb the leaderboard."}</p></div>{!user && <div className="flex gap-2"><button onClick={() => setAuthMode("login")} className={`tab ${authMode === "login" ? "tab-active" : ""}`}>Login</button><button onClick={() => setAuthMode("signup")} className={`tab ${authMode === "signup" ? "tab-active" : ""}`}>Sign up</button></div>}</div>{!user && <form onSubmit={submitAuth} className="grid sm:grid-cols-4 gap-2 mt-4">{authMode === "signup" && <input className="chat-input" placeholder="Your name" required value={authForm.name} onChange={e => setAuthForm({ ...authForm, name: e.target.value })} />}<input className="chat-input" type="email" placeholder="Email" required value={authForm.email} onChange={e => setAuthForm({ ...authForm, email: e.target.value })} /><input className="chat-input" type="password" minLength="8" placeholder="Password (8+ chars)" required value={authForm.password} onChange={e => setAuthForm({ ...authForm, password: e.target.value })} /><button disabled={busy} className="btn-primary">{busy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}</button></form>}</section>
            <footer className="py-8 text-center text-xs text-muted">KRIKBUZZ LIVE <span className="mx-2">·</span> Demo simulator + real cricket data</footer>
            </>}
            </main></div>
}
function RealMatchBrowser({ user, onUserChange }) {
    const [matches, setMatches] = useState([]);
    const [selected, setSelected] = useState("");
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [detailLoading, setDetailLoading] = useState(false);
    const [error, setError] = useState("");
    const [updatedAt, setUpdatedAt] = useState(null);
    const [activeTab, setActiveTab] = useState("live");
    const [chat, setChat] = useState([]);
    const [chatText, setChatText] = useState("");
    const [chatBusy, setChatBusy] = useState(false);
    const [question, setQuestion] = useState("Who is playing in this match?");
    const [answer, setAnswer] = useState("");
    const [asking, setAsking] = useState(false);
    const [leaderboard, setLeaderboard] = useState([]);
    const [authMode, setAuthMode] = useState("login");
    const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
    const [authBusy, setAuthBusy] = useState(false);
    const [feedback, setFeedback] = useState("");
    const wsRef = useRef(null);
    const chatEnd = useRef(null);

    const loadMatches = async (initial = false) => {
        if (initial) setLoading(true);
        try {
            const data = await call("/api/provider/live");
            const rows = data.matches || [];
            setMatches(rows);
            setError(data.warning || "");
            setUpdatedAt(data.checkedAt || new Date().toISOString());
            if (rows.length && !rows.some(m => m.slug === selected)) setSelected(rows[0].slug);
        } catch (e) { setError(e.message); }
        finally { setLoading(false); }
    };

    useEffect(() => {
        loadMatches(true);
        const timer = setInterval(() => loadMatches(false), 60_000);
        return () => clearInterval(timer);
    }, []);

    const selectedMatch = matches.find(m => m.slug === selected) || null;
    const matchKey = selected ? `sportscore-${selected}` : "";

    useEffect(() => {
        if (!selected) { setDetail(null); return; }
        let cancelled = false;
        const loadDetail = async () => {
            setDetailLoading(true);
            try {
                const data = await call(`/api/provider/match-by-key/${encodeURIComponent(selected)}`);
                if (!cancelled) { setDetail(data); setError(""); }
            } catch (e) {
                if (!cancelled) {
                    // The selected summary remains useful even if the provider has no detail endpoint for it.
                    setDetail({ match: selectedMatch, balls: [], ballByBallAvailable: false, summaryOnly: true });
                    setError(e.message);
                }
            } finally { if (!cancelled) setDetailLoading(false); }
        };
        loadDetail();
        const timer = setInterval(loadDetail, 30_000);
        return () => { cancelled = true; clearInterval(timer); };
    }, [selected]);

    useEffect(() => {
        if (!matchKey) return;
        let cancelled = false;
        const loadChat = async () => {
            try {
                const data = await call(`/api/matches/${encodeURIComponent(matchKey)}/chat`);
                if (!cancelled) setChat((data.messages || []).slice().reverse());
            } catch (e) { if (!cancelled) setFeedback(e.message); }
        };
        loadChat();
        const poll = setInterval(loadChat, 15_000);
        let ws;
        try {
            const base = API ? new URL(API, location.href) : location;
            const protocol = location.protocol === "https:" ? "wss:" : "ws:";
            ws = new WebSocket(`${protocol}//${base.host}/ws?matchId=${encodeURIComponent(matchKey)}&since=0`);
            wsRef.current = ws;
            ws.onmessage = event => {
                try {
                    const msg = JSON.parse(event.data);
                    if (msg.type === "chat" && msg.message) setChat(prev => [...prev.filter(x => String(x._id || x.id) !== String(msg.message._id || msg.message.id)), msg.message].slice(-60));
                } catch { /* Ignore malformed socket messages. */ }
            };
        } catch { /* Chat polling remains available if WebSocket cannot connect. */ }
        return () => { cancelled = true; clearInterval(poll); ws?.close(); };
    }, [matchKey]);

    useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);

    useEffect(() => {
        if (!matchKey) { setLeaderboard([]); return; }
        let cancelled = false;
        call(`/api/matches/${encodeURIComponent(matchKey)}/leaderboard`)
            .then(data => { if (!cancelled) setLeaderboard(data.leaderboard || []); })
            .catch(() => { if (!cancelled) setLeaderboard([]); });
        return () => { cancelled = true; };
    }, [matchKey]);

    const current = detail?.match || selectedMatch;
    // Do not show anonymous run-only rows: they look like random scores and cannot
    // be attributed to a batter, bowler, wicket, or provider commentary.
    const contextualBalls = detail?.contextualBalls || (detail?.balls || []).filter(b => b.commentary || b.batter || b.bowler || b.wicket);
    const recentBalls = contextualBalls.slice(-18).reverse();
    const selectMatch = slug => {
        setSelected(slug);
        setDetail(null);
        setAnswer("");
        setFeedback("");
        setActiveTab("live");
    };

    const submitChat = async e => {
        e.preventDefault();
        if (!chatText.trim() || !matchKey) return;
        if (!user) { setFeedback("Please sign in before sending a message."); return; }
        setChatBusy(true); setFeedback("");
        try {
            await call(`/api/matches/${encodeURIComponent(matchKey)}/chat`, { method: "POST", body: JSON.stringify({ text: chatText.trim() }) });
            setChatText("");
            setFeedback("Message sent to the match chat.");
        } catch (e) { setFeedback(e.message); }
        finally { setChatBusy(false); }
    };

    const submitQuestion = async e => {
        e.preventDefault();
        if (!question.trim() || !selected) return;
        setAsking(true); setAnswer("");
        try {
            const data = await call("/api/provider/ask", { method: "POST", body: JSON.stringify({ matchSlug: selected, question: question.trim() }) });
            setAnswer(data.answer || "I couldn't find that in the provider data.");
        } catch (e) { setAnswer(e.message); }
        finally { setAsking(false); }
    };

    const submitAuth = async e => {
        e.preventDefault(); setAuthBusy(true); setFeedback("");
        try {
            const path = authMode === "login" ? "/api/auth/login" : "/api/auth/signup";
            const data = await call(path, { method: "POST", body: JSON.stringify(authForm) });
            localStorage.setItem("kb_token", data.token);
            localStorage.setItem("kb_user", JSON.stringify(data.user));
            onUserChange?.(data.user);
            setFeedback(`Signed in as ${data.user.name}. You can now join the chat.`);
            setAuthForm({ name: "", email: "", password: "" });
        } catch (e) { setFeedback(e.message); }
        finally { setAuthBusy(false); }
    };

    return <div className="real-match-browser">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <div><div className="eyebrow"><span className="live-dot" /> REAL CRICKET DATA · SPORTSCORE</div><h1 className="text-2xl sm:text-3xl font-black mt-1">Follow actual <span className="text-lime">matches.</span></h1><p className="text-sm text-muted mt-1">Select a match to open its score, fan chat, leaderboard and match Q&amp;A.</p></div>
            <button type="button" onClick={() => loadMatches(true)} className="btn-secondary pressable-btn" disabled={loading}><Activity size={14} /> {loading ? "Refreshing…" : "Refresh matches"}</button>
        </div>
        {error && <div role="status" className="mb-4 rounded-xl border border-amber-400/20 bg-amber-400/10 text-amber-200 px-4 py-3 text-sm">{error}</div>}
        <section className="panel rounded-2xl p-3 sm:p-4 mb-5">
            <div className="flex items-center justify-between gap-2 mb-3"><div><h2 className="font-bold">Available cricket matches</h2><p className="text-xs text-muted">Tap any match to open its match centre.</p></div><span className="text-xs text-muted whitespace-nowrap">{matches.length} found</span></div>
            {loading && !matches.length ? <div className="empty">Loading matches from SportScore…</div> : matches.length ? <div className="match-grid">{matches.map(m => <button type="button" key={m.slug} aria-pressed={selected === m.slug} onClick={() => selectMatch(m.slug)} className={`match-card text-left rounded-xl border p-3 transition ${selected === m.slug ? "match-card-selected" : "border-white/10 bg-white/[.02] hover:bg-white/[.05]"}`}><div className="flex justify-between gap-2 text-[10px] text-muted uppercase"><span className="truncate">{m.competition}</span><span className="shrink-0">{m.status}</span></div><div className="font-bold mt-2 leading-snug">{m.home} <span className="text-muted">vs</span> {m.away}</div><div className="flex justify-between gap-3 mt-2 text-sm"><span>{m.homeScore}</span><span>{m.awayScore}</span></div><div className="flex justify-between items-center gap-2 text-[10px] text-muted mt-3"><span className="truncate">{m.time ? new Date(m.time).toLocaleString() : "Time not provided"}</span><span className="match-open-hint">{selected === m.slug ? "OPEN" : "VIEW MATCH →"}</span></div></button>)}</div> : <div className="empty">No matches are currently listed. Try refreshing, or switch back to Demo mode.</div>}
            <div className="text-[10px] text-muted mt-3">{updatedAt ? `Match list checked ${new Date(updatedAt).toLocaleTimeString()}.` : "Waiting for provider response."} · Refreshes about every 60 seconds.</div>
        </section>

        {current && <>
            <section className="score-hero rounded-3xl p-4 sm:p-7 mb-4" aria-live="polite">
                <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-muted"><span className="tracking-widest">{current.competition || "CRICKET"}</span><span className="pill"><span className="live-dot" /> {current.status || "MATCH"}</span></div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-8 py-6"><div className="min-w-0"><div className="text-base sm:text-2xl font-black mt-2 break-words">{current.home}</div><div className="text-xl sm:text-2xl font-black text-lime mt-2 break-words">{current.homeScore || "—"}</div></div><div className="text-center text-xs text-muted tracking-widest">VS</div><div className="text-right min-w-0"><div className="text-base sm:text-2xl font-black mt-2 break-words">{current.away}</div><div className="text-xl sm:text-2xl font-black text-lime mt-2 break-words">{current.awayScore || "—"}</div></div></div>
                <div className="border-t border-white/10 pt-4 flex flex-wrap justify-between items-center gap-2 text-xs text-muted"><span>{current.venue ? `Venue: ${current.venue}` : "Score snapshot supplied by SportScore."}</span><span>{detailLoading ? "Updating match details…" : detail?.ballByBallAvailable ? "Ball-by-ball feed available" : "Summary feed · no delivery data supplied"}</span></div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,.9fr)] gap-5 mb-5 items-start">
                <section className="panel rounded-2xl overflow-hidden">
                    <div className="p-3 sm:p-4 border-b border-white/10">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div><h2 className="font-bold">{current.home} vs {current.away} · Match centre</h2><p className="text-xs text-muted">Live match information from SportScore.</p></div>
                            <span className="text-[10px] text-lime">{detail?.summaryOnly ? "PROVIDER SUMMARY MODE" : "PROVIDER MATCH DATA"}</span>
                        </div>
                        <div className="match-tabs mt-3" role="tablist" aria-label="Match centre sections">
                            {[{id:"live",label:"Commentary"},{id:"leaderboard",label:"Leaderboard"},{id:"predictions",label:"Predictions"}].map(tab => <button type="button" role="tab" aria-selected={activeTab === tab.id} key={tab.id} onClick={() => setActiveTab(tab.id)} className={`tab ${activeTab === tab.id ? "tab-active" : ""}`}>{tab.label}</button>)}
                        </div>
                    </div>
                    {activeTab === "live" && <div className="p-3 sm:p-4">
                        <div className="flex items-center gap-2 text-xs text-muted mb-3"><Radio size={14} className="text-lime" /> BALL-BY-BALL COMMENTARY <span className="ml-auto">{recentBalls.length} shown</span></div>
                        {recentBalls.length ? recentBalls.map(b => <div key={`${b.innings}-${b.seq}`} className="ball-row"><div className="ball-over">{b.over}.{b.ball}</div><div className="flex-1 min-w-0"><div className="text-sm font-semibold">{b.wicket ? <span className="text-rose-300">WICKET! </span> : null}{b.commentary || `${b.totalRuns} ${b.totalRuns === 1 ? "run" : "runs"}`}</div>{(b.batter || b.bowler) && <div className="text-xs text-muted mt-1">{[b.batter, b.bowler].filter(Boolean).join(" · ")}</div>}</div><div className={`run-chip ${b.wicket ? "wicket" : b.totalRuns >= 4 ? "boundary" : ""}`}>{b.wicket ? "W" : b.totalRuns}</div></div>) : <div className="empty">{detailLoading ? "Checking delivery coverage…" : (detail?.rawDeliveryCount || detail?.balls?.length) ? "SportScore returned run-only delivery records without batter, bowler, wicket, or commentary context. They are hidden to avoid showing misleading numbers." : "SportScore has not supplied ball-by-ball events for this match. The actual score is shown above; no deliveries are fabricated."}</div>}
                    </div>}
                    {activeTab === "leaderboard" && <div className="p-3 sm:p-4"><h3 className="font-bold mb-1">Match leaderboard</h3><p className="text-xs text-muted mb-3">Fan points recorded for this match.</p>{leaderboard.length ? leaderboard.map((row, i) => <div className="leader-row" key={`${row.name}-${i}`}><div className="rank">{i+1}</div><div className="flex-1 font-semibold text-sm">{row.name}</div><div className="text-lime font-black">{row.points} pts</div></div>) : <div className="empty">No leaderboard entries for this match yet.</div>}</div>}
                    {activeTab === "predictions" && <div className="p-4"><div className="flex items-center gap-2"><Flame size={18} className="text-lime"/><h3 className="font-bold">Fan predictions</h3></div><div className="empty">Predictions are unavailable until SportScore supplies a verified current over and complete delivery sequence.</div></div>}
                </section>

                <div className="space-y-5">
                    <section className="panel rounded-2xl overflow-hidden">
                        <div className="p-4 border-b border-white/10 flex items-center gap-2"><MessageCircle size={17} className="text-lime"/><div><h2 className="font-bold">Fan zone</h2><p className="text-xs text-muted">The stands are talking</p></div><span className="ml-auto text-xs text-muted">{chat.length} messages</span></div>
                        <div className="chat-list real-chat-list p-4 space-y-3">{chat.length ? chat.slice(-18).map((msg,i)=><div key={msg._id||msg.id||i} className="flex gap-2"><div className="avatar">{String(msg.name||"F").slice(0,1).toUpperCase()}</div><div className="min-w-0"><div className="text-xs font-bold">{msg.name||"Fan"} <span className="text-muted font-normal ml-1">{msg.createdAt?new Date(msg.createdAt).toLocaleTimeString():""}</span></div><p className="text-sm break-words">{msg.text}</p></div></div>) : <div className="empty">Be the first to cheer!</div>}<div ref={chatEnd}/></div>
                        {user ? <form onSubmit={submitChat} className="p-3 border-t border-white/10 flex gap-2"><input className="chat-input" value={chatText} onChange={e=>setChatText(e.target.value)} maxLength={300} placeholder="Say something to the fans…"/><button className="send pressable-btn" type="submit" disabled={chatBusy||!chatText.trim()} aria-label="Send message"><Send size={16}/></button></form> : <div className="p-4 text-sm text-amber-200">Sign in below to join the chat.</div>}
                        <div className="px-4 pb-3 text-[10px] text-muted flex items-center gap-1"><ShieldCheck size={12}/> Keyword-filtered · 5 messages / 10 sec</div>
                    </section>
                    <section className="panel rounded-2xl p-4">
                        <div className="flex items-center gap-2"><Brain size={18} className="text-lime"/><div><h2 className="font-bold">Ask the match</h2><p className="text-xs text-muted">Answers grounded in available match facts</p></div></div>
                        <div className="flex flex-wrap gap-2 mt-3">{["Who is playing?","What is the current score?","What is the match status?","Who is the top scorer?"].map(q=><button type="button" key={q} className="prompt-chip" onClick={()=>setQuestion(q)}>{q}</button>)}</div>
                        <form onSubmit={submitQuestion} className="mt-3"><input className="chat-input" value={question} onChange={e=>setQuestion(e.target.value)} maxLength={500} placeholder="Ask about this match…"/><button type="submit" className="btn-primary pressable-btn w-full mt-2" disabled={asking||!question.trim()}>{asking?"Thinking…":"Ask Krikbuzz"}<ChevronRight size={15}/></button></form>
                        {answer&&<div className="answer mt-3" aria-live="polite"><div className="eyebrow mb-1">MATCH ANSWER</div><p className="text-sm leading-relaxed">{answer}</p></div>}
                    </section>
                </div>
            </div>
        </>}

        <div className="text-center text-xs text-muted mb-4">Cricket data provided by <a href="https://sportscore.com/" target="_blank" rel="noreferrer" className="text-lime underline">SportScore</a>.</div>
        {!user && <section id="real-auth" className="panel rounded-2xl p-4 sm:p-5 mb-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Join this match chat</h2><p className="text-xs text-muted">Sign in or create an account to send messages.</p></div><div className="flex gap-2"><button type="button" onClick={() => setAuthMode("login")} className={`tab ${authMode === "login" ? "tab-active" : ""}`}>Login</button><button type="button" onClick={() => setAuthMode("signup")} className={`tab ${authMode === "signup" ? "tab-active" : ""}`}>Sign up</button></div></div><form onSubmit={submitAuth} className="grid sm:grid-cols-4 gap-2 mt-4">{authMode === "signup" && <input className="chat-input" placeholder="Your name" required value={authForm.name} onChange={e => setAuthForm({ ...authForm, name: e.target.value })}/>}<input className="chat-input" type="email" placeholder="Email" required value={authForm.email} onChange={e => setAuthForm({...authForm,email:e.target.value})}/><input className="chat-input" type="password" minLength="8" placeholder="Password (8+ chars)" required value={authForm.password} onChange={e => setAuthForm({...authForm,password:e.target.value})}/><button type="submit" className="btn-primary pressable-btn" disabled={authBusy}>{authBusy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}</button></form></section>}
        {user && <div className="panel rounded-xl p-3 mb-4 flex items-center justify-between gap-3"><span className="text-sm">Signed in as <b>{user.name}</b></span><button type="button" className="btn-secondary pressable-btn" onClick={() => { localStorage.removeItem("kb_token"); localStorage.removeItem("kb_user"); onUserChange?.(null); setFeedback("You have signed out."); }}>Sign out</button></div>}
        {feedback && <div role="status" className="feedback-toast mb-4">{feedback}<button type="button" onClick={() => setFeedback("")} aria-label="Dismiss">×</button></div>}
        <div className="text-xs text-muted mt-5">Real-match chat and Q&amp;A are scoped to the selected match. Score data is read-only. Ball-by-ball details are shown only when the provider supplies them. <a href="https://sportscore.com/" target="_blank" rel="noreferrer" className="text-lime underline">Powered by SportScore</a>.</div>
    </div>;
}

function Stat({ label, value }) { return <div className="stat"><div className="text-[9px] tracking-widest text-muted">{label}</div><div className="font-black text-lg">{value}</div></div> }
export default App;
