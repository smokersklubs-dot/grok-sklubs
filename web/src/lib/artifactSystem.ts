/** ART-09: device capabilities offered to an approved artifact request. Executed by the parent page only,
 * from the click on the approval button (a user gesture), never from the sandboxed frame. */
import { FILE_MAX_BYTES } from "./artifactBridge.ts";

export type PickedFile={name:string;text:string};

/** Shows a system notification. Resolves false when the browser or device refuses it, or when the request was
 * withdrawn (`still()` false) while the browser was asking for the permission. */
export async function showNotification(title:string,body:string,still:()=>boolean):Promise<boolean> {
  if(typeof Notification==="undefined")return false;
  let permission=Notification.permission;
  if(permission==="default")permission=await Notification.requestPermission();
  if(permission!=="granted"||!still())return false;
  try { new Notification(title,{body}); return true; } catch { return false; }
}

/** Writes text to the clipboard; falls back to a hidden text field where the asynchronous API is missing. */
export async function copyText(text:string):Promise<boolean> {
  try { if(navigator.clipboard){await navigator.clipboard.writeText(text);return true;} } catch { return false; }
  const area=document.createElement("textarea");
  area.value=text;area.setAttribute("readonly","");area.style.position="fixed";area.style.opacity="0";
  document.body.append(area);area.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
}

/** Offers the text as a download: the browser or desktop app decides where it goes. */
export function downloadText(name:string,text:string,mime:string) {
  const url=URL.createObjectURL(new Blob([text],{type:mime+";charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download=name;link.rel="noopener";link.style.display="none";
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

/** Opens the system file picker. Resolves null if the person closes it, "too_large" over 1 MiB or for binary content. */
export function pickTextFile(accept:string):Promise<PickedFile|null|"too_large"> {
  return new Promise(resolve=>{
    const input=document.createElement("input");
    input.type="file";if(accept)input.accept=accept;
    input.addEventListener("cancel",()=>resolve(null),{once:true});
    input.addEventListener("change",async ()=>{
      const file=input.files?.[0];
      if(!file)return resolve(null);
      if(file.size>FILE_MAX_BYTES)return resolve("too_large");
      try {
        const text=await file.text();
        resolve(text.includes("\u0000")?"too_large":{name:file.name.slice(0,120),text});
      } catch { resolve(null); }
    },{once:true});
    input.click();
  });
}
