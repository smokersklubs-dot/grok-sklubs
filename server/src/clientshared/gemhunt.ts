/** The gem hunt's routine (gemhunt.ts), told apart in any language: its prompt always asks memory_search "gem hunt". Older ones start with "Gem hunt.". */
export const GEM_HUNT_MARK = 'memory_search "gem hunt"';
export const isGemHuntPrompt = (prompt: string): boolean => prompt.startsWith("Gem hunt.") || prompt.includes(GEM_HUNT_MARK);
