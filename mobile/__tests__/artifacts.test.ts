import { artifactHistory, artifactsForBot, editSource, previewUrl, readProject, replacement, validToken, type History, type Project } from "../src/lib/artifacts";

const token = "new_Tok-en_0123456789";
const original = "old_Tok-en_0123456789";
const origin = "https://app.example";
const preview = `/p/${token}/v/8/1781234567.${"x".repeat(32)}/`;
const current = { id: 8, n: 2, current: true, createdAt: 123000, preview };
const previous = { ...current, id: 3, n: 1, current: false, preview: preview.replace("/8/", "/3/") };
const data: History = {
  token, botId: "a", artifact: true, title: "Budget", files: ["artifact-project.json"], versions: [current, previous],
};

test("library limits results to the bot's artifacts and drops raw links", () => {
  const page = { token, botId: "a", artifact: true, title: "Budget", url: "https://example.com/private" };
  expect(artifactsForBot([page, { ...page, botId: "b" }, { ...page, artifact: false }, { ...page, token: "../x" }], "a"))
    .toEqual([{ token, title: page.title }]);
  expect(validToken(token + "?draft")).toBe(false);
});

test("reopening an old conversation uses the canonical token and latest version", () => {
  const history = artifactHistory(data, "a", original);
  expect(history.token).toBe(token);
  expect(history.react).toBe(true);
  expect(history.versions[0].id).toBe(8);
  expect(artifactHistory({ ...data, token: undefined }, "a", original).token).toBe(original);
});

test("non-artifacts, mismatched bots and ambiguous histories cannot be edited", () => {
  expect(() => artifactHistory(data, "b", original)).toThrow();
  for (const change of [{ artifact: false }, { token: "../../other" }, { versions: [] },
    { versions: [previous, current] }, { versions: [current, current] }, { versions: [{ ...current, id: 1.5 }] }]) {
    expect(() => artifactHistory({ ...data, ...change }, "a", original)).toThrow();
  }
});

test("open signed previews through the configured server even when using a separate pages origin", () => {
  expect(previewUrl(origin, token, current)).toBe(origin + preview);
  expect(previewUrl(origin, token, { ...current, preview: "https://pages.example:8443" + preview })).toBe(origin + preview);
  expect(previewUrl(origin, token, previous)).toBe(origin + previous.preview);
});

test("never follow links to a different version, token, endpoint or scheme", () => {
  for (const invalid of ["javascript:alert(1)", "//example.com" + preview, "/p/" + token + "/", preview + "?a=1",
    preview + "../", "https://example.com@evil.example" + preview, previous.preview, preview.replace(token, original)]) {
    expect(() => previewUrl(origin, token, { ...current, preview: invalid })).toThrow();
  }
});

const project: Project = { format: "sklubot-react-project", version: 1, entry: "App.tsx",
  files: [{ path: "App.tsx", content: "component" }, { path: "style.css", content: "body{}" }] };

test("editing one file preserves the other files, entry point and original draft", () => {
  const source = readProject({ versionId: 8, project }, 8);
  const updated = editSource(source, "style.css", "div{}");
  expect(updated.entry).toBe(source.entry);
  expect(updated.files[0]).toBe(source.files[0]);
  expect(updated.files[1].content).toBe("div{}");
  expect(source.files[1].content).toBe("body{}");
});

test("source must come from the selected version and contain a single entry file", () => {
  expect(() => readProject({ versionId: 7, project }, 8)).toThrow();
  expect(() => readProject({ versionId: 8, project: { ...project, entry: "missing" } }, 8)).toThrow();
  expect(() => readProject({ versionId: 8, project: { ...project, files: [...project.files, project.files[0]] } }, 8)).toThrow();
});

test("data edits cannot silently delete values, round large integers or exceed the byte quota", () => {
  for (const raw of ["null", "", "{", "1e999", "[9007199254740993]", JSON.stringify("é".repeat(33000))]) {
    expect(replacement(raw)).toBe(null);
  }
  expect(replacement("false")).toEqual({ value: false });
});
