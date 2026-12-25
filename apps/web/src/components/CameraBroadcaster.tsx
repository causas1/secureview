"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Signal = { id: string; sender_id: string; message_type: "answer" | "ice" | "hangup"; payload: Record<string, unknown> };
type Peer = { pc: RTCPeerConnection; channel: RTCDataChannel; queuedIce: RTCIceCandidateInit[] };
type DetectionMessage = { type: "detection"; persons: number };

export default function CameraBroadcaster({ sessionId, peerIds, userId }: { sessionId: string; peerIds: string[]; userId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const video = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const seen = useRef(new Set<string>());
  const pollBusy = useRef(false);
  const detectionCancelled = useRef(false);
  const [aiStatus, setAiStatus] = useState("Sensor de pessoas aguardando");
  const [personCount, setPersonCount] = useState(0);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Pronto para transmitir");
  const [micOn, setMicOn] = useState(true);
  const [connected, setConnected] = useState(0);
  const [switchRequested, setSwitchRequested] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [fps, setFps] = useState(0);
  const [resolution, setResolution] = useState("—");

  const signal = useCallback(async (recipient: string, type: string, payload: Record<string, unknown> = {}) => {
    const { error } = await supabase.rpc("send_signaling_message", {
      p_session_id: sessionId, p_recipient_id: recipient, p_message_type: type, p_payload: payload,
    });
    if (error) throw error;
  }, [sessionId, supabase]);

  const addViewer = useCallback(async (viewerId: string, stream: MediaStream) => {
    if (peers.current.has(viewerId)) return;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] });
    const channel = pc.createDataChannel("secureview-control");
    const entry: Peer = { pc, channel, queuedIce: [] };
    peers.current.set(viewerId, entry);
    channel.onopen = () => setConnected((n) => n + 1);
    channel.onclose = () => setConnected((n) => Math.max(0, n - 1));
    channel.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data));
        if (message.type === "command" && message.action === "switch-camera") setSwitchRequested(true);
      } catch { /* Ignore invalid control messages. */ }
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) void signal(viewerId, "ice", { candidate: event.candidate.toJSON() }).catch(() => setStatus("Falha ao enviar sinalização"));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setStatus("Transmissão ativa");
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") setStatus("Um visualizador perdeu conexão; tentando recuperar");
    };
    for (const track of stream.getTracks()) {
      const sender = pc.addTrack(track, stream);
      if (track.kind === "video") {
        track.contentHint = "motion";
        try {
          const params = sender.getParameters();
          if (!params.encodings?.length) params.encodings = [{}];
          // Keep aggregate uplink near 3 Mbps for two viewers.
          params.encodings[0].maxBitrate = 1_500_000;
          params.encodings[0].maxFramerate = 30;
          params.degradationPreference = "maintain-framerate";
          await sender.setParameters(params);
        } catch { /* Browser may not expose sender tuning. */ }
      }
    }
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await signal(viewerId, "offer", { sdp: offer });
  }, [signal]);

  const startPersonDetection = useCallback(async (stream: MediaStream) => {
    detectionCancelled.current = false;
    setAiStatus("Carregando sensor de pessoas…");
    try {
      const tf = await import("@tensorflow/tfjs");
      let backendReady = false;
      for (const backend of ["webgl", "cpu"] as const) {
        try { if (await tf.setBackend(backend)) { backendReady = true; break; } } catch { /* Try the next supported backend. */ }
      }
      await tf.ready();
      if (!backendReady) throw new Error("Nenhum mecanismo de IA compatível está disponível.");
      const cocoSsd = await import("@tensorflow-models/coco-ssd");
      const model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
      if (detectionCancelled.current || streamRef.current !== stream) return;
      setAiStatus("Sensor de pessoas ativo · análise local");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const detectFrame = async () => {
        if (detectionCancelled.current || streamRef.current !== stream) return;
        if (document.hidden) {
          window.setTimeout(() => void detectFrame(), 1800);
          return;
        }
        const source = video.current;
        if (source && source.readyState >= 2 && source.videoWidth && source.videoHeight && context) {
          const width = 320;
          const height = Math.max(144, Math.round(width * source.videoHeight / source.videoWidth));
          canvas.width = width;
          canvas.height = height;
          context.drawImage(source, 0, 0, width, height);
          const predictions = await model.detect(canvas, 10, 0.35);
          const persons = predictions.filter((item) => item.class === "person" && item.score >= 0.35).length;
          setPersonCount(persons);
          const payload: DetectionMessage = { type: "detection", persons };
          const encoded = JSON.stringify(payload);
          for (const peer of peers.current.values()) {
            if (peer.channel.readyState === "open" && peer.channel.bufferedAmount < 64_000) {
              try { peer.channel.send(encoded); } catch { /* Skip a temporarily unavailable viewer. */ }
            }
          }
        }
        if (!detectionCancelled.current && streamRef.current === stream) {
          window.setTimeout(() => void detectFrame().catch(() => setAiStatus("Sensor indisponível; vídeo continua ativo")), document.hidden ? 1800 : 350);
        }
      };
      void detectFrame();
    } catch (error) {
      console.error("SecureView person detector:", error);
      setAiStatus("Sensor de pessoas indisponível neste navegador");
    }
  }, []);

  const start = useCallback(async () => {
    if (busy || active) return;
    setBusy(true);
    try {
      const videoOnly = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 30, max: 30 } },
      });
      const media = new MediaStream(videoOnly.getVideoTracks());
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
        audioOnly.getAudioTracks().forEach((track) => media.addTrack(track));
      } catch {
        // A missing microphone must never block camera video.
      }
      streamRef.current = media;
      if (video.current) {
        video.current.srcObject = media;
        await video.current.play().catch(() => undefined);
      }
      setMicOn(media.getAudioTracks().length > 0);
      setActive(true);
      void startPersonDetection(media);
      const targets = peerIds.slice(0, 2);
      for (const id of targets) await addViewer(id, media);
      setStatus(targets.length ? "Conectando até dois visualizadores…" : "Câmera ligada; aguardando aprovação");
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const name = error instanceof DOMException ? error.name : "";
      setStatus(name === "NotAllowedError" ? "Permita o acesso à câmera e ao microfone." : name === "NotFoundError" ? "Nenhuma câmera disponível." : "Não foi possível iniciar a câmera.");
    } finally { setBusy(false); }
  }, [active, addViewer, busy, facing, peerIds, startPersonDetection]);

  useEffect(() => {
    if (!active || !streamRef.current) return;
    for (const id of peerIds.slice(0, 2)) void addViewer(id, streamRef.current).catch(() => setStatus("Falha ao conectar um visualizador"));
  }, [active, addViewer, peerIds]);

  // Keep the approved viewer list synchronized while the camera is already live.
  // This avoids relying only on a full page refresh when the second phone is approved.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let syncing = false;
    const syncApprovedViewers = async () => {
      if (!alive || syncing || !streamRef.current) return;
      syncing = true;
      try {
        const { data, error } = await supabase
          .from("session_participants")
          .select("user_id")
          .eq("session_id", sessionId)
          .eq("role", "viewer")
          .is("revoked_at", null)
          .limit(2);
        if (error) throw error;
        const stream = streamRef.current;
        if (!stream || !alive) return;
        for (const participant of data ?? []) {
          const viewerId = participant.user_id as string;
          if (viewerId && !peers.current.has(viewerId)) {
            await addViewer(viewerId, stream);
          }
        }
      } catch {
        if (alive) setStatus("Atualizando a lista de visualizadores…");
      } finally {
        syncing = false;
      }
    };
    void syncApprovedViewers();
    const timer = window.setInterval(() => void syncApprovedViewers(), 1500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active, addViewer, sessionId, supabase]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const poll = async () => {
      if (!alive || pollBusy.current) return;
      pollBusy.current = true;
      try {
        const { data, error } = await supabase.from("signaling_messages").select("id,sender_id,message_type,payload")
          .eq("session_id", sessionId).eq("recipient_id", userId).order("created_at", { ascending: true }).limit(80);
        if (error) throw error;
        for (const message of (data ?? []) as Signal[]) {
          if (seen.current.has(message.id)) continue;
          seen.current.add(message.id);
          const peer = peers.current.get(message.sender_id);
          if (!peer) continue;
          if (message.message_type === "answer" && peer.pc.signalingState === "have-local-offer") {
            await peer.pc.setRemoteDescription(message.payload.sdp as RTCSessionDescriptionInit);
            for (const candidate of peer.queuedIce.splice(0)) await peer.pc.addIceCandidate(candidate).catch(() => undefined);
          } else if (message.message_type === "ice") {
            const candidate = message.payload.candidate as RTCIceCandidateInit | undefined;
            if (candidate) {
              if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(candidate).catch(() => undefined);
              else peer.queuedIce.push(candidate);
            }
          } else if (message.message_type === "hangup") {
            peer.channel.close();
            peer.pc.close();
            peers.current.delete(message.sender_id);
            if (message.payload.reason === "viewer-reconnect" && streamRef.current) {
              const activeStream = streamRef.current;
              window.setTimeout(() => {
                if (streamRef.current === activeStream) void addViewer(message.sender_id, activeStream).catch(() => setStatus("Não foi possível reabrir a conexão; tente novamente."));
              }, 250);
            }
          }
        }
      } catch { if (alive) setStatus("Sinalização instável; verificando novamente"); }
      finally { pollBusy.current = false; }
    };
    const timer = window.setInterval(() => void poll(), 700);
    void poll();
    return () => { alive = false; window.clearInterval(timer); };
  }, [active, addViewer, sessionId, supabase, userId]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      const track = streamRef.current?.getVideoTracks()[0];
      const settings = track?.getSettings();
      setFps(Math.round(settings?.frameRate || 0));
      if (settings?.width && settings?.height) setResolution(settings.width + "×" + settings.height);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [active]);

  const stop = async () => {
    for (const [id, peer] of peers.current) {
      void signal(id, "hangup").catch(() => undefined);
      peer.channel.close(); peer.pc.close();
    }
    peers.current.clear();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (video.current) video.current.srcObject = null;
    setConnected(0); setActive(false); setStatus("Transmissão encerrada"); setSwitchRequested(false);
  };

  const switchCamera = async () => {
    const current = streamRef.current;
    if (!current) return;
    const nextFacing = facing === "environment" ? "user" : "environment";
    try {
      const replacement = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 30, max: 30 } } });
      const nextTrack = replacement.getVideoTracks()[0];
      const oldTrack = current.getVideoTracks()[0];
      for (const peer of peers.current.values()) {
        const sender = peer.pc.getSenders().find((item) => item.track?.kind === "video");
        if (sender) await sender.replaceTrack(nextTrack);
      }
      current.removeTrack(oldTrack); oldTrack.stop(); current.addTrack(nextTrack);
      if (video.current) { video.current.srcObject = current; await video.current.play().catch(() => undefined); }
      setFacing(nextFacing); setSwitchRequested(false);
    } catch { setStatus("Não foi possível alternar a câmera neste aparelho"); }
  };

  useEffect(() => () => {
    peers.current.forEach(({ pc, channel }) => { channel.close(); pc.close(); });
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return <section className="dash-panel session-panel">
    <div className="section-heading session-heading"><div><div className="eyebrow">SECUREVIEW · LIVE</div><h2>Transmissão para até 2 visualizadores</h2><p className="muted">Uma captura de câmera, duas conexões WebRTC independentes. Perfil de estabilidade: 720p, até 30 FPS.</p></div><span className="status-pill"><i />{status}</span></div>
    <div className="camera-frame session-camera-frame" style={{ width: "100%", aspectRatio: "16 / 9" }}><video ref={video} autoPlay muted playsInline aria-label="Prévia da câmera" />{!active && <div className="camera-frame-empty"><strong>Câmera pronta</strong><span>Inicie a transmissão após aprovar os visualizadores.</span></div>}</div>
    <div className="session-metrics"><div><span>VISUALIZADORES</span><strong>{connected}/2</strong></div><div><span>FPS SOLICITADO</span><strong>{fps || "até 30"}</strong></div><div><span>RESOLUÇÃO</span><strong>{resolution}</strong></div><div><span>BITRATE MÁX.</span><strong>1,5 Mbps por aparelho</strong></div></div>
    <div className="sv-alert-summary"><span>{aiStatus}</span><strong>{personCount > 0 ? `${personCount} pessoa(s) detectada(s)` : "Nenhuma pessoa detectada"}</strong></div>\n    {switchRequested && <div className="sv-camera-confirm"><strong>O visualizador pediu para trocar a câmera.</strong><span>Confirme no aparelho transmissor.</span><div><button className="primary-button" onClick={() => void switchCamera()}>Confirmar troca</button><button className="secondary-button" onClick={() => setSwitchRequested(false)}>Recusar</button></div></div>}
    <div className="camera-actions session-actions sv-main-controls">
      <button className="primary-button sv-record-button" type="button" onClick={() => void start()} disabled={busy || active}>{busy ? "Ligando câmera…" : active ? "Câmera ligada" : "Ligar câmera"}</button>
      <button className="secondary-button" type="button" disabled={!active || !streamRef.current?.getAudioTracks().length} onClick={() => { const track = streamRef.current?.getAudioTracks()[0]; if (track) { track.enabled = !track.enabled; setMicOn(track.enabled); } }}>{micOn ? "Silenciar microfone" : "Ativar microfone"}</button>
      <button className="secondary-button" type="button" disabled={!active} onClick={() => void switchCamera()}>Trocar câmera</button>
      <button className="secondary-button sv-stop-button" type="button" disabled={!active} onClick={() => void stop()}>Encerrar transmissão</button>
    </div>
    <p className="dash-footer">A câmera e o microfone só são ativados após autorização do sistema. O sensor reconhece pessoas no próprio celular e envia apenas a contagem aos visualizadores. Para priorizar a fluidez com duas conexões, a análise ocorre a cada 350 ms em primeiro plano e é reduzida em segundo plano.</p>
  </section>;
}
