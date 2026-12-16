/**
 * COM19 / COM12: commercial supplier discovery, NOT execution or a second
 * provider router. Public leads only. A catalogue entry is not a contract,
 * an available SKU, a verified price, a credential, or a spending grant.
 */
type Route = "reseller-review" | "embedded-review" | "customer-account" | "self-hosted";
type Lead = readonly [id: string, label: string, url: string];
type Group = { category: string; route: Route; leads: readonly Lead[] };
const groups: readonly Group[] = [
  { category: "vps", route: "reseller-review", leads: [
    ["ovhcloud","OVHcloud","https://www.ovhcloud.com/fr/vps/vps-reseller/"],
    ["kamatera","Kamatera","https://www.kamatera.com/partners-program/"],
    ["upcloud","UpCloud","https://upcloud.com/global/partner-program/"],
    ["noded","NODED.CLOUD","https://noded.cloud/reseller-api"],
    ["oceanichost","OceanicHost","https://oceanichost.com/vps-reseller-api/"],
    ["buran","Buran","https://buran.host/vps-reseller"],
    ["hetzner","Hetzner","https://www.hetzner.com/"],
    ["vultr","Vultr","https://www.vultr.com/"],
    ["digitalocean","DigitalOcean","https://www.digitalocean.com/"],
  ]},
  { category: "linux-desktop", route: "self-hosted", leads: [
    ["proxmox","Proxmox VE","https://www.proxmox.com/"],
    ["cloudstack","Apache CloudStack","https://cloudstack.apache.org/"],
  ]},
  { category: "windows-desktop", route: "reseller-review", leads: [
    ["v2cloud","V2 Cloud","https://v2cloud.com/"],
    ["azure","Microsoft Azure","https://azure.microsoft.com/"],
    ["nerdio","Nerdio","https://getnerdio.com/"],
    ["aws-workspaces","AWS WorkSpaces","https://aws.amazon.com/workspaces/"],
    ["shadow","Shadow PC","https://shadow.tech/"],
  ]},
  { category: "mac-desktop", route: "reseller-review", leads: [
    ["macstadium","MacStadium","https://macstadium.com/company/partners"],
    ["scaleway","Scaleway","https://www.scaleway.com/"],
    ["macincloud","MacinCloud","https://www.macincloud.com/"],
    ["aws-mac","AWS EC2 Mac","https://aws.amazon.com/ec2/instance-types/mac/"],
    ["macweb","MacWeb","https://macweb.com/"],
    ["orgo","Orgo","https://www.orgo.ai/"],
  ]},
  { category: "gpu-compute", route: "embedded-review", leads: [
    ["runpod","Runpod","https://www.runpod.io/"],
    ["vast","Vast.ai","https://vast.ai/"],
    ["tensordock","TensorDock","https://tensordock.com/"],
    ["lambda","Lambda","https://lambda.ai/"],
    ["nebius","Nebius","https://nebius.com/"],
    ["hyperstack","Hyperstack","https://www.hyperstack.cloud/"],
    ["coreweave","CoreWeave","https://www.coreweave.com/"],
  ]},
  { category: "ai-aggregation", route: "embedded-review", leads: [
    ["eden-ai","Eden AI","https://www.edenai.co/"],
    ["aimlapi","AI/ML API","https://aimlapi.com/"],
    ["kie","Kie.ai","https://kie.ai/"],
    ["deepinfra","DeepInfra","https://deepinfra.com/"],
    ["together","Together AI","https://www.together.ai/"],
    ["fireworks","Fireworks AI","https://fireworks.ai/"],
    ["groq","Groq","https://groq.com/"],
    ["cerebras","Cerebras","https://www.cerebras.ai/"],
    ["siliconflow","SiliconFlow","https://siliconflow.com/"],
    ["novita","Novita AI","https://novita.ai/"],
  ]},
  { category: "ai-models", route: "customer-account", leads: [
    ["openrouter","OpenRouter","https://openrouter.ai/"],
    ["openai","OpenAI","https://platform.openai.com/"],
    ["anthropic","Anthropic","https://www.anthropic.com/api"],
    ["google-ai","Google AI","https://ai.google.dev/"],
    ["xai","xAI","https://x.ai/api"],
    ["mistral","Mistral AI","https://mistral.ai/"],
    ["deepseek","DeepSeek","https://platform.deepseek.com/"],
    ["moonshot","Moonshot AI","https://platform.moonshot.ai/"],
    ["minimax","MiniMax","https://www.minimax.io/"],
    ["alibaba","Alibaba Cloud","https://www.alibabacloud.com/"],
    ["zai","Z.ai","https://z.ai/"],
    ["huggingface","Hugging Face","https://huggingface.co/"],
    ["cohere","Cohere","https://cohere.com/"],
  ]},
  { category: "creative", route: "embedded-review", leads: [
    ["fal","fal.ai","https://fal.ai/"],
    ["wavespeed","WaveSpeedAI","https://wavespeed.ai/"],
    ["replicate","Replicate","https://replicate.com/"],
    ["segmind","Segmind","https://www.segmind.com/"],
    ["piapi","PiAPI","https://piapi.ai/"],
    ["runware","Runware","https://runware.ai/"],
    ["higgsfield","Higgsfield","https://higgsfield.ai/"],
    ["runway","Runway","https://runwayml.com/"],
    ["kling","Kling","https://klingai.com/"],
    ["luma","Luma AI","https://lumalabs.ai/"],
    ["pixverse","PixVerse","https://pixverse.ai/"],
    ["vidu","Vidu","https://www.vidu.com/"],
    ["bfl","Black Forest Labs","https://bfl.ai/"],
    ["ideogram","Ideogram","https://ideogram.ai/"],
    ["recraft","Recraft","https://www.recraft.ai/"],
    ["stability","Stability AI","https://stability.ai/"],
    ["meshy","Meshy","https://www.meshy.ai/"],
    ["tripo","Tripo","https://www.tripo3d.ai/"],
    ["hyper3d","Hyper3D","https://hyper3d.ai/"],
  ]},
  { category: "voice-telephony", route: "embedded-review", leads: [
    ["elevenlabs","ElevenLabs","https://elevenlabs.io/"],
    ["fish","Fish Audio","https://fish.audio/"],
    ["cartesia","Cartesia","https://cartesia.ai/"],
    ["deepgram","Deepgram","https://deepgram.com/"],
    ["assemblyai","AssemblyAI","https://www.assemblyai.com/"],
    ["speechmatics","Speechmatics","https://www.speechmatics.com/"],
    ["twilio","Twilio","https://www.twilio.com/"],
    ["telnyx","Telnyx","https://telnyx.com/"],
    ["vonage","Vonage","https://www.vonage.com/"],
    ["vapi","Vapi","https://vapi.ai/"],
    ["retell","Retell AI","https://www.retellai.com/"],
    ["heygen","HeyGen","https://www.heygen.com/"],
    ["synthesia","Synthesia","https://www.synthesia.io/"],
  ]},
  { category: "web-agents", route: "embedded-review", leads: [
    ["browserbase","Browserbase","https://www.browserbase.com/"],
    ["browserless","Browserless","https://www.browserless.io/"],
    ["firecrawl","Firecrawl","https://www.firecrawl.dev/"],
    ["exa","Exa","https://exa.ai/"],
    ["tavily","Tavily","https://tavily.com/"],
    ["brave","Brave Search","https://brave.com/search/api/"],
    ["serpapi","SerpAPI","https://serpapi.com/"],
    ["apify","Apify","https://apify.com/"],
    ["dataforseo","DataForSEO","https://dataforseo.com/"],
    ["scrapingbee","ScrapingBee","https://www.scrapingbee.com/"],
    ["jina","Jina AI","https://jina.ai/"],
    ["e2b","E2B","https://e2b.dev/"],
    ["daytona","Daytona","https://www.daytona.io/"],
  ]},
  { category: "app-hosting", route: "reseller-review", leads: [
    ["hostinger","Hostinger","https://www.hostinger.com/"],
    ["vercel","Vercel","https://vercel.com/"],
    ["netlify","Netlify","https://www.netlify.com/"],
    ["railway","Railway","https://railway.com/"],
    ["render","Render","https://render.com/"],
    ["supabase","Supabase","https://supabase.com/"],
    ["neon","Neon","https://neon.tech/"],
    ["upstash","Upstash","https://upstash.com/"],
  ]},
  { category: "storage", route: "embedded-review", leads: [
    ["r2","Cloudflare R2","https://developers.cloudflare.com/r2/"],
    ["backblaze","Backblaze B2","https://www.backblaze.com/cloud-storage"],
    ["wasabi","Wasabi","https://wasabi.com/"],
    ["aws-s3","AWS S3","https://aws.amazon.com/s3/"],
    ["bunny","Bunny.net","https://bunny.net/"],
  ]},
  { category: "business", route: "customer-account", leads: [
    ["brevo","Brevo","https://www.brevo.com/"],
    ["resend","Resend","https://resend.com/"],
    ["mailgun","Mailgun","https://www.mailgun.com/"],
    ["aws-ses","Amazon SES","https://aws.amazon.com/ses/"],
    ["postiz","Postiz","https://postiz.com/"],
    ["ayrshare","Ayrshare","https://www.ayrshare.com/"],
    ["metricool","Metricool","https://metricool.com/"],
    ["apollo","Apollo","https://www.apollo.io/"],
    ["hunter","Hunter","https://hunter.io/"],
    ["dropcontact","Dropcontact","https://www.dropcontact.com/"],
    ["klaviyo","Klaviyo","https://www.klaviyo.com/"],
    ["hubspot","HubSpot","https://www.hubspot.com/"],
    ["windsor","Windsor.ai","https://windsor.ai/"],
    ["n8n","n8n","https://n8n.io/"],
    ["make","Make","https://www.make.com/"],
  ]},
  { category: "documents", route: "embedded-review", leads: [
    ["deepl","DeepL","https://www.deepl.com/"],
    ["google-document-ai","Google Document AI","https://cloud.google.com/document-ai"],
    ["textract","AWS Textract","https://aws.amazon.com/textract/"],
    ["mathpix","Mathpix","https://mathpix.com/"],
    ["unstructured","Unstructured","https://unstructured.io/"],
    ["cloudconvert","CloudConvert","https://cloudconvert.com/"],
    ["removebg","Remove.bg","https://www.remove.bg/"],
    ["photoroom","PhotoRoom","https://www.photoroom.com/"],
  ]},
];
export function commercialProviderCatalog() {
  const suppliers = groups.flatMap(({category, route, leads}) => leads.map(([id, label, referenceUrl]) => ({
    id, label, category, route, referenceUrl, contractStatus: "unverified" as const,
    pricingStatus: "unverified" as const, sku: null, saleEnabled: false as const,
    executionAuthorized: false as const,
  })));
  return { schemaVersion: 1, purpose: "operator-discovery-only" as const, executionAuthorized: false as const, suppliers };
}

/** Indicative EUR micro-unit arithmetic only; caller-supplied costs are NOT authoritative quotes. */
export function commercialPricePreview(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("Invalid price preview.");
  const v = input as Record<string, unknown>;
  const fields = ["supplierMicros", "fixedMicros", "reserveBps", "marginBps", "paymentFeeBps"];
  if (Object.keys(v).some(k => !fields.includes(k))) throw Error("Invalid price preview.");
  function integer(k: string, max: number): bigint {
    const n = v[k];
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > max) throw Error("Invalid price preview.");
    return BigInt(n);
  }
  const supplier = integer("supplierMicros", 1_000_000_000_000);
  const fixed = integer("fixedMicros", 1_000_000_000_000);
  const reserveRate = integer("reserveBps", 10_000);
  const marginRate = integer("marginBps", 9_000);
  const feeRate = integer("paymentFeeBps", 9_000);
  const scale = BigInt(10_000), one = BigInt(1);
  const den = scale - marginRate - feeRate;
  if (den < BigInt(500) || supplier + fixed === BigInt(0)) throw Error("Invalid price preview.");
  const ceil = (n: bigint, d: bigint) => (n + d - one) / d;
  const reserve = ceil(supplier * reserveRate, scale);
  const base = supplier + fixed + reserve;
  // Add two micro-units for conservative rounding of both fee and target margin.
  const price = ceil((base + BigInt(2)) * scale, den);
  const fee = ceil(price * feeRate, scale);
  return { currency: "EUR", unit: "micros", taxIncluded: false, supplierMicros: Number(supplier),
    fixedMicros: Number(fixed), reserveMicros: Number(reserve), feeMicros: Number(fee),
    indicativePriceMicros: Number(price), contributionMicros: Number(price - base - fee),
    indicativeOnly: true as const, executionAuthorized: false as const };
}
