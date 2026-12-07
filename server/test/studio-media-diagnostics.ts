/** Diagnostic branch only: annotate media errors in the template sent to Python, without changing production files. */
const MEDIA_ERROR = String.raw`el.addEventListener('error',async () => {
    el.removeEventListener(isVideo ? 'loadeddata' : 'load',resolve);
    const text = value => String(value ?? "").split("\n",1)[0]
        .replace(/(?:file|blob):[^ ]+/g,"[media-url]")
        .replace(/\/(?:tmp|proc|home|root|workspace)\/[^ ]+/g,"[path]").slice(0,240);
    const details = {file:{name:text(file.name)},selectedKind:isVideo ? "video" : "image"};
    let timer;
    try {
        const probe=document.createElement("video");
        details.canPlayType={
            h264:probe.canPlayType('video/mp4; codecs="avc1.42E01E"'),
            h264Aac:probe.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
            aac:probe.canPlayType('audio/mp4; codecs="mp4a.40.2"')
        };
        details.mediaError=el.error ? {code:el.error.code,message:text(el.error.message)} : null;
        details.readyState=el.readyState; details.networkState=el.networkState;
        details.file.type=text(file.type); details.file.size=file.size;
        const bytes=new Uint8Array(await Promise.race([
            file.slice(0,32).arrayBuffer(),
            new Promise((_,reject) => {timer=setTimeout(() => reject(new Error("prefix read timeout")),1000)})
        ]));
        details.prefix={bytes:bytes.length,hex:Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")};
    } catch(error) {
        details.diagnosticError={name:text(error?.name),message:text(error?.message)};
    } finally {
        clearTimeout(timer);
        reject(new Error("STUDIO_MEDIA_DIAGNOSTIC "+JSON.stringify(details).slice(0,1800)));
    }
},{once:true});`;

const PYTHON_ERROR = [
  "details = response['exceptionDetails']",
  "            description = str(details.get('exception', {}).get('description') or details.get('text') or '')",
  "            description = description.splitlines()[0][:2400] if description else 'JavaScript media error'",
  "            try:",
  "                version = self.call('Browser.getVersion')",
  "                browser = {key: str(version.get(key, ''))[:160] for key in ('product', 'protocolVersion', 'jsVersion')}",
  "            except Exception as error:",
  "                browser = {'error': type(error).__name__}",
  '            raise ValueError("The studio could not draw the project media: " + json.dumps({"javascript": description, "browser": browser}))',
].join("\n");

function replaceOnce(source: string, before: string, after: string) {
  if (!source.includes(before) || source.indexOf(before) !== source.lastIndexOf(before)) {
    throw new Error("The Studio diagnostic no longer matches the original frames.py template");
  }
  return source.replace(before, after);
}

export function studioMediaDiagnostics(input: string | undefined) {
  if (!input || !input.includes('"frames.py"')) return input;
  const job = JSON.parse(input) as Record<string, unknown>;
  if (typeof job["frames.py"] !== "string") return input;
  // frames.py embeds this JavaScript in a Python string: preserve the JavaScript's backslashes through Python.
  const frames = replaceOnce(job["frames.py"], "el.addEventListener('error',reject,{once:true});",
    MEDIA_ERROR.replaceAll("\\", "\\\\"));
  job["frames.py"] = replaceOnce(frames, 'raise ValueError("The studio could not draw the project media")', PYTHON_ERROR);
  return JSON.stringify(job);
}
