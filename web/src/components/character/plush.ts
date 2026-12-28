import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  sample,
  valid,
  type Track,
} from "../../../../server/src/clientshared/plush";
const voices = new Map<string, { media: HTMLMediaElement; track: Track }>();
export function bindVoice(id: string, media: HTMLMediaElement, track: Track) {
  if (!valid(track)) throw Error("Invalid timeline");
  const entry = { media, track };
  voices.set(id, entry);
  return () => {
    if (voices.get(id) === entry) voices.delete(id);
  };
}
let active = 0;
export function mount(
  canvas: HTMLCanvasElement,
  size: number,
  mood: () => string,
  id: string,
) {
  if (active >= 2) return;
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  active++;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1.32, 1.32, 1.32, -1.32, 0.1, 12);
  camera.position.z = 5;
  const key = new T.DirectionalLight(0xfffaff, 2);
  key.position.set(-3, 4, 5);
  scene.add(key, new T.HemisphereLight(0xffffff, 0xffdbff, 1.8));
  const px = Math.min(768, Math.round(size * Math.min(devicePixelRatio, 2)));
  renderer.setSize(px, px, false);
  let dead = false,
    frame = 0,
    last = 0,
    tilt = 0,
    v = 0;
  const dispose = () => {
    if (dead) return;
    dead = true;
    active--;
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    (canvas.previousElementSibling as HTMLElement | null)?.style.removeProperty(
      "opacity",
    );
    canvas.removeEventListener("webglcontextlost", dispose);
    scene.traverse((m) => {
      if (m instanceof T.Mesh) {
        m.geometry.dispose();
        [m.material].flat().forEach((mat) => mat.dispose());
      }
      if (m instanceof T.SkinnedMesh) m.skeleton.dispose();
    });
    renderer.dispose();
  };
  canvas.addEventListener("webglcontextlost", dispose);
  new GLTFLoader()
    .loadAsync("/companions/plush/violet" + (size < 220 ? 1 : 0) + ".glb")
    .then(({ scene: model }) => {
      if (dead) {
        model.traverse((m) => {
          if (m instanceof T.Mesh) {
            m.geometry.dispose();
            [m.material].flat().forEach((mat) => mat.dispose());
          }
        });
        return;
      }
      scene.add(model);
      const meshes: T.Mesh[] = [];
      model.traverse((m) => {
        if (m instanceof T.Mesh && m.morphTargetDictionary) meshes.push(m);
      });
      const arm = model.getObjectByName("armL"),
        base = arm?.rotation.z ?? 0;
      function tick(now: number) {
        if (dead) return;
        frame = requestAnimationFrame(tick);
        if (now - last < 31) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const t = now / 1000,
          s = mood(),
          voice = voices.get(id),
          sleep = s === "sleep",
          happy = /joy|happy|wave/.test(s),
          think = s === "think";
        const pose = voice
          ? sample(
              voice.track,
              voice.media.currentTime,
              !voice.media.paused && !voice.media.ended && !voice.media.seeking,
            )
          : "rest";
        const target = think
          ? 0.16
          : s === "curious"
            ? -0.14
            : happy
              ? -0.07
              : 0;
        v += ((target - tilt) * 95 - 15 * v) * dt;
        tilt += v * dt;
        model.rotation.z = tilt;
        model.rotation.y = 0.055 * Math.sin(t * 1.6);
        model.scale.y = 1 + 0.016 * Math.sin(t * 2.7);
        model.position.y =
          model.scale.y - 1 + (happy ? 0.06 * Math.abs(Math.sin(t * 6)) : 0);
        if (arm)
          arm.rotation.z = base + (s === "wave" ? 0.36 * Math.sin(10 * t) : 0);
        const blink = sleep
          ? 1
          : Math.max(0, 1 - Math.abs((t % 3.73) - 0.2) * 9);
        const weights: Record<string, number> = {
          blinkL: s === "wink" ? 1 : blink,
          blinkR: blink,
          squint: happy ? 0.19 : 0,
          lookUp: think ? 0.7 : 0,
          lookRight: think ? 0.4 : Math.max(0, Math.sin(t * 2)) * 0.23,
          smile: happy && pose === "rest" ? 0.65 : 0,
        };
        if (pose !== "rest") weights[pose] = 1;
        for (const mesh of meshes)
          for (const [name, index] of Object.entries(
            mesh.morphTargetDictionary!,
          )) {
            const a = mesh.morphTargetInfluences!;
            a[index] +=
              ((weights[name] ?? 0) - a[index]) * Math.min(1, dt * 22);
          }
        try {
          renderer.render(scene, camera);
          canvas.hidden = false;
          (
            canvas.previousElementSibling as HTMLElement | null
          )?.style.setProperty("opacity", "0");
        } catch {
          dispose();
        }
      }
      tick(performance.now());
    })
    .catch(dispose);
  return dispose;
}
