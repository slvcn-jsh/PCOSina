import { useState } from "react";

export function PortfolioDemo({ onReset, onGenerate, busy, connected }: {
  onReset: () => void; onGenerate: () => void; busy: boolean; connected: boolean | null;
}) {
  const [about, setAbout] = useState(false);
  return <aside className="portfolio-toolbar" aria-label="Browser preview controls">
    <div><strong>PCOSina</strong><span>Genuine browser companion · separate from native Android</span></div>
    <div className="portfolio-toolbar-actions">
      <button type="button" disabled={busy} onClick={onGenerate}>{busy ? "Planning…" : "Try planning"}</button>
      <button type="button" aria-expanded={about} onClick={() => setAbout(!about)}>About</button>
      <button type="button" disabled={busy} onClick={onReset}>Restart</button>
    </div>
    <span role="note">Saved week available. New plans and swaps need the backend, authentication and App Check.</span>
    {about ? <div className="portfolio-about">
      <p>Explore the browser companion with a fictional profile. The starting week is historical captured solver output, not a newly generated plan or proof of current Android parity.</p>
      <p>{connected ? "The planner health check responded; live generation still requires successful authentication and App Check." : connected === null ? "Checking the planner connection…" : "The planner is unavailable or not configured. Saved meals can still be explored."} New plans and validated replacements require the connected backend. Nutrition and grocery prices are estimates.</p>
      <p>Browser limits: reminders do not run in the background, and support messages are not delivered. Your preview data stays separate from regular accounts.</p>
      <p>These browser controls sit outside the app. With configured access, Try planning requests another week without waiting for renewal. Native Android behavior is assessed separately.</p>
      <p>Restart clears this browser’s demo workspace and prefixed settings. It does not delete Firebase anonymous accounts or backend request records.</p>
    </div> : null}
  </aside>;
}
