import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useDemoSet } from "./demoStorage";

vi.mock("./demoMode", () => ({ isPortfolioDemo: () => true, DEMO_UID: "portfolio-demo" }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("demo grocery persistence", () => {
  it("keeps checks across remounts but does not carry them into another plan", () => {
    localStorage.clear();
    const container = document.createElement("div");
    const root = createRoot(container);
    function Checklist({ plan }: { plan: string }) {
      const [checked, setChecked] = useDemoSet(`grocery-checked:${plan}`);
      return <button type="button" onClick={() => setChecked((current) => new Set([...current, "tomato"]))}>{checked.has("tomato") ? "Bought" : "Need"}</button>;
    }
    try {
      act(() => root.render(<Checklist plan="sample" />));
      act(() => container.querySelector("button")!.click());
      expect(container.textContent).toBe("Bought");
      act(() => root.render(<Checklist plan="live" />));
      expect(container.textContent).toBe("Need");
      act(() => root.render(<Checklist plan="sample" />));
      expect(container.textContent).toBe("Bought");
      act(() => root.render(null));
      act(() => root.render(<Checklist plan="sample" />));
      expect(container.textContent).toBe("Bought");
    } finally { act(() => root.unmount()); }
  });
});
