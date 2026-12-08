import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { PortfolioDemo } from "./PortfolioDemo";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("distinguishes a health response from authenticated planning and explains historical/reset boundaries", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() => root.render(<PortfolioDemo onReset={() => {}} onGenerate={() => {}} busy={false} connected={true} />));
    const about = [...container.querySelectorAll("button")].find((button) => button.textContent === "About");
    act(() => about?.click());
    expect(container.textContent).toContain("separate from native Android");
    expect(container.querySelector('[role="note"]')?.textContent).toContain("authentication and App Check");
    expect(container.textContent).toContain("historical captured solver output");
    expect(container.textContent).toContain("live generation still requires successful authentication and App Check");
    expect(container.textContent).not.toContain("Live planning is connected.");
    expect(container.textContent).toContain("does not delete Firebase anonymous accounts or backend request records");
    expect(about?.getAttribute("aria-expanded")).toBe("true");
  } finally {
    act(() => root.unmount());
  }
});
