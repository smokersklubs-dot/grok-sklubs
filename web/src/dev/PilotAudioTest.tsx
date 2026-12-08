import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";

/** User-selected local audio only. No microphone, upload or speech service. */
export function PilotAudioTest({ onLevel, onPlaying }: {
  onLevel: (level: number) => void; onPlaying: (playing: boolean) => void;
}) {
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) { setUrl(""); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <div className="pilot-audio-test">
    <label className="pilot-file-label">{t("plush3d.testVoice")}
      <input type="file" accept="audio/*" data-testid="pilot-audio-file"
        onChange={event => { setFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
    </label>
    <p>{t("plush3d.localVoice")}</p>
    {url && <AudioSample key={url} url={url} onLevel={onLevel} onPlaying={onPlaying} />}
    {file && <button type="button" className="pilot-text-button" onClick={() => setFile(null)}>{t("plush3d.audioStop")}</button>}
  </div>;
}

function AudioSample({ url, onLevel, onPlaying }: {
  url: string; onLevel: (level: number) => void; onPlaying: (playing: boolean) => void;
}) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const graph = useRef<{ context: AudioContext; analyser: AnalyserNode; source: MediaElementAudioSourceNode } | null>(null);
  const callbacks = useRef({ onLevel, onPlaying });
  callbacks.current = { onLevel, onPlaying };
  const raf = useRef(0);
  const alive = useRef(true);
  const [error, setError] = useState(false);
  const stop = () => {
    cancelAnimationFrame(raf.current);
    callbacks.current.onLevel(0);
    callbacks.current.onPlaying(false);
  };
  useEffect(() => {
    alive.current = true;
    const media = audio.current;
    return () => {
      alive.current = false;
      cancelAnimationFrame(raf.current);
      media?.pause();
      const current = graph.current;
      current?.source.disconnect();
      current?.analyser.disconnect();
      void current?.context.close().catch(() => undefined);
      graph.current = null;
      callbacks.current.onLevel(0);
      callbacks.current.onPlaying(false);
    };
  }, []);
  const play = async () => {
    const media = audio.current;
    if (!media) return;
    try {
      if (!graph.current) {
        const context = new AudioContext();
        let analyser: AnalyserNode | null = null;
        let source: MediaElementAudioSourceNode | null = null;
        try {
          analyser = context.createAnalyser();
          analyser.fftSize = 512;
          source = context.createMediaElementSource(media);
          source.connect(analyser);
          analyser.connect(context.destination);
          graph.current = { context, analyser, source };
        } catch (reason) {
          // Until graph is assigned, the unmount cleanup cannot own these nodes.
          source?.disconnect();
          analyser?.disconnect();
          void context.close().catch(() => undefined);
          throw reason;
        }
      }
      await graph.current.context.resume();
      if (!alive.current || media.paused) return;
      setError(false);
      callbacks.current.onPlaying(true);
      const analyser = graph.current.analyser;
      const samples = new Float32Array(analyser.fftSize);
      let last = 0;
      cancelAnimationFrame(raf.current);
      const sample = (now: number) => {
        if (!alive.current || media.paused || media.ended) return;
        if (now - last >= 50) {
          last = now;
          if (document.hidden) callbacks.current.onLevel(0);
          else {
            analyser.getFloatTimeDomainData(samples);
            let energy = 0;
            for (const value of samples) energy += value * value;
            callbacks.current.onLevel(Math.min(1, Math.sqrt(energy / samples.length) * 5));
          }
        }
        raf.current = requestAnimationFrame(sample);
      };
      raf.current = requestAnimationFrame(sample);
    } catch { if (alive.current) { setError(true); media.pause(); stop(); } }
  };
  return <>
    <audio ref={audio} src={url} controls preload="metadata" data-testid="pilot-audio"
      onPlay={() => void play()} onPause={stop} onEnded={stop}
      onError={() => { setError(true); stop(); }} />
    {error && <p role="alert">{t("plush3d.audioError")}</p>}
  </>;
}
