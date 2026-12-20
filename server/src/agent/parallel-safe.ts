import type { Turn } from "./loop.js";

/**
 * Built-in tools that only read (the web, searches, memory, skills, guides, job output…) and may run side by side. Never
 * a tool that changes something, asks the user, or acts on the screen; remote app tools are left out too (an app's
 * server may not take parallel calls). Same idea as deepseek-harness packages/core/tools (pipeline.ts executionMode:
 * only an explicit "concurrency safe" is parallel, anything else is exclusive; batch.ts) — MIT, Copyright (c) 2026 DeepSeek.
 */
export const PARALLEL_SAFE = new Set(["web_fetch", "search_web", "page_read", "memory_search", "skill_read", "conversation_search", "guide_read", "reach_search", "reach_read", "job_output", "job_list"]);
export const parallelSafe = (turn: Pick<Turn, "builtin">, name: string) => { const b = turn.builtin.get(name); return !!b && (b.parallel === true || PARALLEL_SAFE.has(name)); };
