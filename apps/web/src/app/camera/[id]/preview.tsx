"use client";

import { useEffect, useRef, useState } from "react";

export default function CameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "active" | "error">("idle");

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("error");
      return;
    }
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setState("active");
    } catch {
      setState("error");
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState("idle");
  }

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return (
    <section className="dash-panel" style={{ marginBottom: 20 }}>
      <div className="section-heading">
        <div><h2>Prévia local da câmera</h2><p className="muted">A câmera só liga depois de tocar no botão e conceder a permissão do navegador. Esta prévia ainda não transmite para outro aparelho.</p></div>
        <span className="status-pill"><i />{state === "active" ? "Câmera ligada" : "Câmera desligada"}</span>
      </div>
      <video ref={videoRef} autoPlay muted playsInline style={{ width: "100%", maxHeight: 360, background: "#080d16", borderRadius: 14, objectFit: "contain" }} />
      <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
        {state !== "active" ? <button className="primary-button" type="button" onClick={startCamera} disabled={state === "starting"}>{state === "starting" ? "Solicitando permissão…" : "Ativar prévia da câmera"}</button> : <button className="secondary-button" type="button" onClick={stopCamera}>Desligar câmera</button>}
        {state === "error" && <span className="notice error">Não foi possível acessar a câmera. Verifique a permissão do navegador e tente novamente.</span>}
      </div>
    </section>
  );
}
