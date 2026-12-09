import { useCallback, useEffect, useState } from "react";

const API = "";
const money = (cents, currency = "USD") => new Intl.NumberFormat(undefined, { style: "currency", currency }).format((Number(cents) || 0) / 100);
const date = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

async function call(path, { token, method = "GET", body } = {}) {
  let response;
  try {
    response = await fetch(`${API}/api${path}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Cannot reach the Harbor API. Start the app with `npm run dev` and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function Field({ label, children }) { return <label className="field"><span>{label}</span>{children}</label>; }
function AmountInput({ name = "amount", label = "Amount", required = true }) {
  return <Field label={label}><input name={name} type="number" min="0.01" max="1000000" step="0.01" placeholder="0.00" required={required} /></Field>;
}
function Panel({ title, description, children }) {
  return <section className="panel"><div className="panel-head"><div><h2>{title}</h2>{description && <p className="muted">{description}</p>}</div></div>{children}</section>;
}
function ActionForm({ onSubmit, children, button = "Continue", className = "form-grid", disabled = false }) {
  return <form className={className} onSubmit={onSubmit}>{children}<button className="button primary" type="submit" disabled={disabled}>{button}</button></form>;
}

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(""); setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await call(`/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", body: form });
      onAuth(result.token);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <main className="auth-wrap">
    <div className="auth-brand"><span className="brand-mark">H</span><span>Harbor</span></div>
    <section className="auth-card">
      <div className="eyebrow">BANKING SANDBOX</div>
      <h1>{mode === "login" ? "Welcome back" : "Open your sandbox account"}</h1>
      <p className="muted">Explore everyday banking workflows with simulated funds.</p>
      <form onSubmit={submit} className="form-stack">
        {mode === "register" && <Field label="Full name"><input name="fullName" autoComplete="name" minLength="2" maxLength="80" required placeholder="Your name" /></Field>}
        <Field label="Email"><input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength="10" maxLength="128" required placeholder="At least 10 characters" /></Field>
        {error && <div className="alert error">{error}</div>}
        <button className="button primary full" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
      </form>
      <p className="switch-auth">{mode === "login" ? "New to Harbor?" : "Already registered?"} <button onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "Create an account" : "Sign in"}</button></p>
    </section>
    <p className="auth-foot">Demo only · Never enter real banking credentials</p>
  </main>;
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("harbor_demo_token"));
  const [dashboard, setDashboard] = useState(null);
  const [dashboardError, setDashboardError] = useState("");
  const [tab, setTab] = useState("Overview");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async (activeToken = token) => {
    if (!activeToken) return;
    setDashboardError("");
    const data = await call("/dashboard", { token: activeToken });
    setDashboard(data);
  }, [token]);

  useEffect(() => {
    if (!token) { setDashboard(null); return; }
    refresh().catch((err) => {
      if (err.status === 401) {
        localStorage.removeItem("harbor_demo_token");
        setToken(null);
        setDashboard(null);
        return;
      }
      setDashboardError(err.message || "Could not load your account.");
    });
  }, [token, refresh]);

  function acceptAuth(nextToken) { localStorage.setItem("harbor_demo_token", nextToken); setToken(nextToken); }
  function signOut() { localStorage.removeItem("harbor_demo_token"); setToken(null); setDashboard(null); setNotice(""); setError(""); }

  async function perform(path, form, message) {
    setBusy(true); setError(""); setNotice("");
    const body = Object.fromEntries(new FormData(form));
    try {
      const result = await call(path, { token, method: "POST", body });
      setDashboard(result);
      setNotice(result.notice || message || "Done.");
      form.reset();
    } catch (err) {
      if (err.status === 401) { signOut(); return; }
      setError(err.message);
    }
    finally { setBusy(false); }
  }

  if (!token) return <AuthScreen onAuth={acceptAuth} />;
  if (!dashboard) return <div className="loading-screen">{dashboardError ? <><p>{dashboardError}</p><button className="button primary" onClick={() => refresh().catch((err) => { if (err.status === 401) signOut(); else setDashboardError(err.message || "Could not load your account."); })}>Try again</button><button className="button outline" onClick={signOut}>Sign out</button></> : "Loading your sandbox account…"}</div>;

  const fmt = (cents) => money(cents, dashboard.currency);
  const nav = ["Overview", "Move money", "Pay bills", "Loans", "Save"];
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">H</span><span>Harbor</span></div>
      <div className="sidebar-label">YOUR BANKING</div>
      <nav>{nav.map((item, index) => <button key={item} className={tab === item ? "nav-item active" : "nav-item"} onClick={() => { setTab(item); setError(""); setNotice(""); }}><span className="nav-icon">{["▦", "↗", "▤", "◈", "◉"][index]}</span>{item}</button>)}</nav>
      <div className="side-account"><div className="avatar">{dashboard.user.fullName.slice(0, 1).toUpperCase()}</div><div className="side-user"><strong>{dashboard.user.fullName}</strong><span>Sandbox customer</span></div><button title="Sign out" onClick={signOut}>↗</button></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div><div className="eyebrow">PERSONAL BANKING · SANDBOX</div><h1>{tab === "Overview" ? `Good day, ${dashboard.user.fullName.split(" ")[0]}` : tab}</h1></div><div className="top-actions"><span className="demo-pill"><i /> DEMO MODE</span><button className="button outline" onClick={signOut}>Sign out</button></div></header>
      <div className="demo-banner"><span>ⓘ</span><p><strong>Sandbox only.</strong> All balances and payments are simulated. No real bank, biller, lender, card network, or payment provider is contacted.</p></div>
      {(error || notice) && <div className={`alert ${error ? "error" : "success"}`} role="status">{error || notice}<button onClick={() => { setError(""); setNotice(""); }} aria-label="Dismiss">×</button></div>}

      {tab === "Overview" && <>
        <section className="overview-grid">
          <div className="balance-card"><div className="balance-top"><span>Available sandbox balance</span><span className="balance-dot">●</span></div><div className="balance-amount">{fmt(dashboard.balanceCents)}</div><div className="account-line">Harbor demo account <span>{dashboard.user.accountNumber}</span></div><div className="balance-footer"><span>Personal account</span><span>Updated just now</span></div></div>
          <div className="quick-card"><div className="eyebrow">QUICK DEPOSIT</div><h2>Add demo funds</h2><p className="muted">Adds simulated funds to your sandbox wallet.</p><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/wallet/deposit", event.currentTarget, "Demo funds added to your wallet."); }} button={busy ? "Processing…" : "Add funds"}>
            <AmountInput label="Amount to add" />
          </ActionForm></div>
        </section>
        <div className="stats-row"><div className="mini-stat"><span>Fixed deposits</span><strong>{dashboard.fixedDeposits.length}</strong></div><div className="mini-stat"><span>Savings goals</span><strong>{dashboard.savings.length}</strong></div><div className="mini-stat"><span>Loan applications</span><strong>{dashboard.loans.length}</strong></div></div>
        <Panel title="Recent activity" description="Your latest sandbox ledger entries.">
          {dashboard.transactions.length ? <div className="table-wrap"><table><thead><tr><th>Activity</th><th>Date</th><th>Status</th><th className="align-right">Amount</th></tr></thead><tbody>{dashboard.transactions.map((tx) => <tr key={tx.id}><td><div className="activity-cell"><span className={`activity-icon ${tx.direction}`}>{tx.direction === "in" ? "↓" : "↑"}</span><div><strong>{tx.description}</strong><small>{tx.kind.replaceAll("_", " ")}{tx.counterparty ? ` · ${tx.counterparty}` : ""}</small></div></div></td><td>{date(tx.created_at)}</td><td><span className="status-tag">{tx.status}</span></td><td className={`align-right ${tx.direction === "in" ? "positive" : ""}`}>{tx.direction === "in" ? "+" : "−"}{fmt(tx.amount_cents)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><span>⌁</span><strong>No activity yet</strong><p>Use Add demo funds to start exploring the sandbox.</p></div>}
        </Panel>
      </>}

      {tab === "Move money" && <div className="two-col">
        <Panel title="Deposit" description="Simulate adding funds from an external source."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/wallet/deposit", event.currentTarget, "Deposit simulated."); }} button={busy ? "Processing…" : "Deposit funds"}><AmountInput /><Field label="Source note"><input name="note" placeholder="e.g. Test funding" /></Field></ActionForm></Panel>
        <Panel title="Withdraw" description="Simulate a cash withdrawal from your wallet."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/wallet/withdraw", event.currentTarget, "Withdrawal simulated."); }} button={busy ? "Processing…" : "Withdraw funds"}><AmountInput /><Field label="Withdrawal note"><input name="note" placeholder="Optional note" /></Field></ActionForm></Panel>
        <Panel title="Inter-bank transfer" description="Creates a simulated transfer record. It never leaves this sandbox."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/transfers", event.currentTarget, "Transfer simulated."); }} button={busy ? "Processing…" : "Review & simulate transfer"}>
          <Field label="Destination bank"><input name="bankName" required minLength="2" placeholder="Bank name" /></Field><Field label="Recipient name"><input name="recipientName" required minLength="2" placeholder="Account holder" /></Field><Field label="Account number"><input name="accountNumber" inputMode="numeric" pattern="[0-9]{8,16}" required placeholder="8–16 digits" /></Field><AmountInput />
        </ActionForm></Panel>
      </div>}

      {tab === "Pay bills" && <Panel title="Bill payment" description="Try airtime, electricity, or betting payments. Provider services are simulated."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/bills/pay", event.currentTarget, "Bill payment simulated."); }} button={busy ? "Processing…" : "Pay bill (simulate)"}>
        <Field label="Bill type"><select name="billType" required defaultValue="airtime"><option value="airtime">Airtime</option><option value="electricity">Electricity</option><option value="betting">Betting wallet</option></select></Field>
        <Field label="Provider"><input name="provider" required placeholder="e.g. Demo Mobile" /></Field>
        <Field label="Phone, meter, or account reference"><input name="recipient" required placeholder="Demo recipient reference" /></Field><AmountInput />
      </ActionForm></Panel>}

      {tab === "Loans" && <div className="two-col"><Panel title="Apply for a sandbox loan" description="Applications are stored as pending examples. No credit check, approval, or funds are provided."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/loans/apply", event.currentTarget, "Loan application saved."); }} button={busy ? "Submitting…" : "Submit application"}>
        <AmountInput label="Requested amount" /><Field label="Repayment term"><select name="termMonths" defaultValue="6"><option value="3">3 months</option><option value="6">6 months</option><option value="12">12 months</option><option value="24">24 months</option><option value="36">36 months</option></select></Field><Field label="Purpose"><textarea name="purpose" minLength="5" maxLength="300" required placeholder="What would this loan be for?" /></Field>
      </ActionForm></Panel><Panel title="Your applications">{dashboard.loans.length ? <div className="record-list">{dashboard.loans.map((loan) => <div className="record-item" key={loan.id}><div><strong>{fmt(loan.amount_cents)}</strong><small>{loan.term_months} month term · {loan.purpose}</small></div><span className="status-tag">{loan.status.replaceAll("_", " ")}</span></div>)}</div> : <div className="empty-state compact"><strong>No applications</strong><p>Submitted examples will appear here.</p></div>}</Panel></div>}

      {tab === "Save" && <div className="two-col">
        <Panel title="Open a fixed deposit" description="Moves funds out of your wallet and locks principal until maturity. No interest is calculated."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/fixed-deposits", event.currentTarget, "Fixed deposit opened."); }} button={busy ? "Opening…" : "Open fixed deposit"}><AmountInput /><Field label="Term"><select name="termDays" defaultValue="90"><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">365 days</option></select></Field></ActionForm>
          {dashboard.fixedDeposits.length > 0 && <div className="record-list">{dashboard.fixedDeposits.map((item) => <div className="record-item" key={item.id}><div><strong>{fmt(item.principal_cents)} · {item.term_days} days</strong><small>Matures {date(item.matures_at)}</small></div><span className="status-tag">{item.status}</span></div>)}</div>}
        </Panel>
        <Panel title="Savings goals" description="Create a goal, then move money into or back out of it."><ActionForm disabled={busy} onSubmit={(event) => { event.preventDefault(); perform("/savings", event.currentTarget, "Savings goal created."); }} button={busy ? "Creating…" : "Create savings goal"}><Field label="Goal name"><input name="name" required minLength="2" maxLength="80" placeholder="e.g. Holiday fund" /></Field><AmountInput name="targetAmount" label="Target amount" /></ActionForm>
          {dashboard.savings.length > 0 && <div className="record-list">{dashboard.savings.map((goal) => <div className="goal-item" key={goal.id}><div className="goal-heading"><div><strong>{goal.name}</strong><small>{fmt(goal.saved_cents)} saved of {fmt(goal.target_cents)}</small></div><span>{goal.target_cents ? Math.min(100, Math.round(goal.saved_cents / goal.target_cents * 100)) : 0}%</span></div><div className="progress"><i style={{ width: `${goal.target_cents ? Math.min(100, goal.saved_cents / goal.target_cents * 100) : 0}%` }} /></div><div className="goal-actions"><form onSubmit={(event) => { event.preventDefault(); perform(`/savings/${goal.id}/contributions`, event.currentTarget, "Money moved into savings."); }}><input name="amount" type="number" min="0.01" step="0.01" placeholder="Amount" required /><button className="button small primary" disabled={busy}>Add</button></form><form onSubmit={(event) => { event.preventDefault(); perform(`/savings/${goal.id}/withdrawals`, event.currentTarget, "Money moved back to wallet."); }}><input name="amount" type="number" min="0.01" step="0.01" placeholder="Amount" required /><button className="button small outline" disabled={busy}>Withdraw</button></form></div></div>)}</div>}
        </Panel>
      </div>}
      <footer className="page-foot">Harbor Banking Sandbox · Simulated balances only · {dashboard.currency}</footer>
    </main>
  </div>;
}
