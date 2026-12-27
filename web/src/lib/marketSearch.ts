const aliases: Record<string,string> = {
  github: "git code projet dépôt bug développeur", vercel: "deploy déploiement hébergement site",
  figma: "design maquette prototype interface", cloudflare: "dns domaine hébergement worker",
  supabase: "sql postgres base de données", gmail: "email mail courriel", slack: "messagerie équipe",
  gdrive: "fichiers documents drive", gcalendar: "agenda calendrier", searchconsole: "seo référencement trafic",
  stripe: "factures vente paiement", atlassian: "jira confluence projets tickets", expo: "mobile ios android",
  groq: "gpt oss", xai: "grok", google: "gemini", zai: "glm", moonshot: "kimi", qwen: "alibaba",
  openai: "chatgpt gpt", mistral: "codestral", ollama: "local", lmstudio: "local"
};
function norm(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
export function matchesMarket(query: string, key: string, ...text: string[]) {
  const terms = norm(query).split(" ");
  const extra = key.replace(/^native-/,"").split("-").map(k => aliases[k] ?? "");
  const all = norm([key,...text,...extra].join(" "));
  return terms.every(t => all.includes(t));
}
