// A display error stays on its screen (components/ErrorBoundary.tsx, App.tsx `screenLayout`): the boundary keeps the
// error, « Réessayer » clears it, and its words exist in every language file the reference has.
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { readFileSync } from "fs";
import { join } from "path";

describe("display errors", () => {
  it("catches the error of its screen, and lets it be drawn again", () => {
    const err = new Error("boom");
    expect(ErrorBoundary.getDerivedStateFromError(err)).toEqual({ error: err });
    const b = new ErrorBoundary({ children: null });
    expect(b.state.error).toBeNull();
  });
  it("wraps every screen of the stack and of the tabs, and the whole app", () => {
    const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");
    expect(app.match(/screenLayout=\{\(\{ children, route \}\) => <ErrorBoundary area=\{route\.name\}>/g)?.length).toBe(2);
    expect(app).toMatch(/<ErrorBoundary area="app">/);
  });
  it("has its words in French and English", () => {
    for (const k of ["display.errorTitle", "display.errorHint", "display.retry"] as const) { expect(fr[k]).toBeTruthy(); expect(en[k]).toBeTruthy(); }
  });
});
