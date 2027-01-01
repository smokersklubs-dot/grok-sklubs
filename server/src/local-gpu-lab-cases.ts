/** Fixed synthetic qualification cases. No arbitrary prompts or execution of model code. */
import { LOCAL_GPU_MODELS } from "./local-gpu-policy.js";
export const NATIVE_TEXT_CASES = ["arithmetic-v1", "json-v1", "coding-v1", "french-v1", "classification-v1", "reasoning-v1"] as const;
// Original Kaggle prompt suite. JSON is shared with the existing native probe.
export const KAGGLE_TEXT_CASES = ["kaggle-arithmetic", "json-v1", "kaggle-code", "kaggle-french", "kaggle-classification", "kaggle-reasoning"] as const;
export const TEXT_CASES = [...new Set([...NATIVE_TEXT_CASES, ...KAGGLE_TEXT_CASES])] as const;
export type TextCase = typeof TEXT_CASES[number];
export const TEXT_CASE_DEFS: Record<TextCase, { prompt: string; expected?: string }> = {
  "arithmetic-v1": { prompt: "Calculate 31 times 12. Reply with only the integer.", expected: "372" },
  "json-v1": { prompt: "Return only valid JSON with keys status set to ok and count set to 3." },
  "coding-v1": { prompt: "Write only the Python expression that reverses string variable s using slicing; no Markdown.", expected: "s[::-1]" },
  "french-v1": { prompt: "Quelle est la capitale de la France ? Réponds uniquement par le nom de la ville.", expected: "Paris" },
  "classification-v1": { prompt: "Classify 'The recipient received the parcel' as pending, delivered or cancelled. Reply with one label only.", expected: "delivered" },
  "reasoning-v1": { prompt: "A shop has 5 boxes of 4 items and sells 7 items. How many items remain? Reply only with the integer.", expected: "13" },
  "kaggle-arithmetic": {prompt:"Return only the integer: 17 * 23",expected:"391"},
  "kaggle-code": {prompt:"Return only Python code defining a function add(a,b) that returns their sum. No markdown."},
  "kaggle-french": {prompt:"Traduis en français, sans explication : The package is ready."},
  "kaggle-classification": {prompt:'Classify the message "The parcel has arrived" as delivered or pending. Return only the label.',expected:"delivered"},
  "kaggle-reasoning": {prompt:"Return only the integer. A box contains 5 red and 7 blue items; remove 2 blue items and add 3 red items. How many items remain?",expected:"13"},
};
export function isTextCase(value: string): value is TextCase {
  return TEXT_CASES.some(testCase => testCase === value);
}
export function checkTextCase(testCase: TextCase, answer: string, normalizedJson: string | null): boolean {
  if (testCase === "json-v1") {
    if (normalizedJson === null) return false;
    try {
      const parsed = JSON.parse(normalizedJson);
      return !!parsed && typeof parsed === "object" && !Array.isArray(parsed)
        && Object.keys(parsed).length === 2 && parsed.status === "ok" && parsed.count === 3;
    } catch { return false; }
  }
  const text=answer.trim();
  if(testCase==="kaggle-classification") return text.toLowerCase()==="delivered";
  if(testCase==="kaggle-french") return /^le (?:colis|paquet) est prêt\.?$/iu.test(text.normalize("NFC"));
  // Conservative structural comparison: accept the observed single-function outputs,
  // including an optional single-line docstring; never execute generated code.
  // May reject other correct implementations; not the historical Kaggle AST scorer.
  if(testCase==="kaggle-code") return /^def add\([ \t]*a[ \t]*,[ \t]*b[ \t]*\)[ \t]*:[ \t]*\r?\n([ \t]+)(?:(?:"""[^"\r\n]*"""|\x27\x27\x27[^\x27\r\n]*\x27\x27\x27)[ \t]*\r?\n\1)?return[ \t]+(?:a[ \t]*\+[ \t]*b|b[ \t]*\+[ \t]*a)[ \t]*$/u.test(text);
  return text === TEXT_CASE_DEFS[testCase].expected;
}

/** Read-only qualification plan; no dispatch, config change, qualification claim or fallback. */
export function localGpuQualificationPlan() {
  return {
    dispatchEnabled:false,
    nativeInferenceVerified:false,
    ordinarySelectorEnabled:false,
    repetitionsPerKaggleCase:2,
    retainedModelCases:KAGGLE_TEXT_CASES.length*2*LOCAL_GPU_MODELS.length,
    candidates:[
      {task:"fast-text",model:"minicpm5-15b",evidence:"kaggle-v2-basic-text",nativeQualified:false},
      {task:"general-text",model:"muse-glimmer-30b",evidence:"kaggle-v3-basic-text",nativeQualified:false},
      {task:"reasoning-code-evaluation",model:"qwen4-35b-a3b",evidence:"kaggle-v3-basic-text",nativeQualified:false},
      {task:"image",model:"flux2-klein-4b",evidence:"kaggle-v1-two-images",nativeQualified:false},
      {task:"video",model:"wan22-ti2v-5b",evidence:"kaggle-v4-two-videos-visual-quality-unqualified",nativeQualified:false},
    ],
    // The Transformers notebook used a separate bridge, not the native GGUF
    // worker. These results inform planning only and never grant model eligibility.
    externalTextEvidence: {
      notebookVersion:391080395,
      source:"489-5daf3e99-lab-transformers-v7",
      protocol:"bounded-thinking-v7",
      qualifiedScope:"isolated-synthetic-bridge",
      dispatchEnabled:false,
      nativeInferenceVerified:false,
      total:42,
      passed:29,
      cudaObserved:42,
      models:[
        {model:"qwen3-8b",passed:14,total:14,jsonPassed:3,successUnder800ms:7,medianBridgeMs:765.5,recommendation:"general-and-reasoning-candidate",nativeQualified:false},
        {model:"qwen3-4b",passed:12,total:14,jsonPassed:3,successUnder800ms:7,medianBridgeMs:475,recommendation:"light-text-excluding-reasoning",nativeQualified:false},
        {model:"deepseek-r1-0528-qwen3-8b",passed:3,total:14,jsonPassed:0,successUnder800ms:0,medianBridgeMs:955,recommendation:"blocked",nativeQualified:false},
      ],
    },
    unsupported:["agent","tools","voice","vision-input"],
  };
}
