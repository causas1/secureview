"use client";

import { useEffect, useRef, useState } from "react";

export default function CameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "active" | "error">("idle");
  const [aspect, setAspect] = useState<number | null>(null);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("error");
      return;
    }
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setState("active");
    } catch {
      setState("error");
    }
  }

  function updateAspect() {
    const video = videoRef.current;
    if (video?.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight);
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setAspect(null);
    setState("idle");
  }

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const frameStyle = aspect
    ? { aspectRatio: String(aspect), width: aspect < 1 ? `min(100%, ${aspect * 72}vh)` : "100%" }
    : { aspectRatio: "16 / 9", width: "100%" };

  return (
    <section className="dash-panel camera-control-panel">
      <div className="section-heading">
        <div><h2>Prévia local da câmera</h2><p className="muted">A câmera só liga após tocar no botão e conceder a permissão do navegador. Esta prévia ainda não transmite para outro aparelho.</p></div>
        <span className="status-pill"><i />{state === "active" ? "Câmera ligada" : state === "starting" ? "Iniciando…" : "Câmera desligada"}</span>
      </div>
      <div className="camera-frame" style={frameStyle}>
        <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={updateAspect} onResize={updateAspect} aria-label="Prévia da câmera deste dispositivo" />
        {state !== "active" && <div className="camera-frame-empty"><span className="camera-frame-icon">◉</span><strong>{state === "error" ? "Não foi possível abrir a câmera" : "Prévia desativada"}</strong><span>{state === "error" ? "Confira as permissões do navegador." : "Ative a câmera para visualizar o enquadramento."}</span></div>}
        {state === "active" && aspect && <span className="camera-format-tag">{aspect < 1 ? "RETRATO" : aspect > 1.08 ? "PAISAGEM" : "QUADRADO"} · {Math.round(aspect * 100) / 100}</span>}
      </div>
      <div className="camera-actions">
        {state !== "active" ? <button className="primary-button" type="button" onClick={startCamera} disabled={state === "starting"}>{state === "starting" ? "Solicitando permissão…" : "Ativar prévia da câmera"}</button> : <button className="secondary-button" type="button" onClick={stopCamera}>Desligar câmera</button>}
        {state === "error" && <span className="notice error">Não foi possível acessar a câmera. Verifique a permissão do navegador e tente novamente.</span>}
      </div>
    </section>
  );
}
