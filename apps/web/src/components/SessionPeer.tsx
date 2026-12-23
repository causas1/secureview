"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Props = { sessionId: string; peerId: string; userId: string; role: "camera" | "viewer" };
type Signal = { id: string; sender_id: string; message_type: "offer" | "answer" | "ice" | "hangup"; payload: Record<string, unknown> };

export default function SessionPeer({ sessionId, peerId, userId, role }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const cameraSender = useRef<RTCRtpSender | null>(null);
  const seen = useRef(new Set<string>());
  const queuedIce = useRef<RTCIceCandidateInit[]>([]);
  const polling = useRef(false);
  const lastStats = useRef<{ bytes: number; at: number } | null>(null);
  const [status, setStatus] = useState("Aguardando início");
  const [busy, setBusy] = useState(false);
  const [localAspect, setLocalAspect] = useState<number | null>(null);
  const [remoteAspect, setRemoteAspect] = useState<number | null>(null);
  const [metrics, setMetrics] = useState({ fps: 0, bitrate: 0, resolution: "—" });

  const send = useCallback(async (type: Signal["message_type"], payload: Record<string, unknown> = {}) => {
    const { error } = await supabase.rpc("send_signaling_message", {
      p_session_id: sessionId, p_recipient_id: peerId, p_message_type: type, p_payload: payload,
    });
    if (error) throw error;
  }, [peerId, sessionId, supabase]);

  const negotiate = useCallback(async (pc: RTCPeerConnection) => {
    if (pc.signalingState !== "stable") return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await send("offer", { sdp: offer });
  }, [send]);

  const ensurePeer = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
    });
    pc.onicecandidate = (event) => {
      if (event.candidate) void send("ice", { candidate: event.candidate.toJSON() }).catch(() => setStatus("Falha ao enviar candidato de conexão"));
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      setStatus(s === "connected" ? "Conectado" : s === "failed" ? "Conexão falhou — esta rede pode exigir TURN" : s === "disconnected" ? "Conexão interrompida" : s === "connecting" ? "Conectando…" : s);
    };
    pc.ontrack = (event) => {
      if (remoteVideo.current) {
        remoteVideo.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        // Ask supported browsers for the smallest practical receiver buffer.
        const receiver = pc.getReceivers().find((item) => item.track.id === event.track.id);
        if (receiver && "playoutDelayHint" in receiver) {
          (receiver as RTCRtpReceiver & { playoutDelayHint?: number }).playoutDelayHint = 0;
        }
        if (receiver && "jitterBufferTarget" in receiver) {
          (receiver as RTCRtpReceiver & { jitterBufferTarget?: number }).jitterBufferTarget = 0;
        }
        void remoteVideo.current.play().catch(() => undefined);
      }
    };
    pcRef.current = pc;
    return pc;
  }, [send]);

  const applyIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    for (const candidate of queuedIce.current.splice(0)) {
      try { await pc.addIceCandidate(candidate); } catch { /* stale candidate */ }
    }
  }, []);

  const configureHighQuality = useCallback(async (sender: RTCRtpSender) => {
    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings?.length) parameters.encodings = [{}];
      parameters.encodings[0].maxBitrate = 8_000_000;
      parameters.encodings[0].maxFramerate = 120;
      // Prefer keeping motion smooth; WebRTC may lower resolution under bandwidth pressure.
      parameters.degradationPreference = "maintain-framerate";
      await sender.setParameters(parameters);
    } catch {
      // Some mobile browsers expose fewer encoder controls; let WebRTC negotiate safely.
    }
  }, []);

  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const pc = ensurePeer();
      if (role === "camera") {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Câmera indisponível neste navegador.");
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920, max: 1920 },
            height: { ideal: 1920, max: 1920 },
            frameRate: { ideal: 60, max: 120 },
          },
        });
        cameraStream.current = stream;
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          await localVideo.current.play().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        if (track) {
          track.contentHint = "motion";
          cameraSender.current = pc.addTrack(track, stream);
          await configureHighQuality(cameraSender.current);
          const actual = track.getSettings();
          setStatus(`Câmera ativa · ${actual.frameRate ? Math.round(actual.frameRate) + " FPS" : "taxa automática"}`);
        }
        await negotiate(pc);
        setStatus("Transmissão iniciada; aguardando o visualizador");
      } else {
        setStatus("Pronto para receber a câmera");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível iniciar");
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null;
    } finally {
      setBusy(false);
    }
  }, [busy, configureHighQuality, ensurePeer, negotiate, role]);


  useEffect(() => {
    let alive = true;
    const poll = async () => {
      if (!alive || polling.current || !pcRef.current) return;
      polling.current = true;
      try {
        const { data, error } = await supabase.from("signaling_messages")
          .select("id,sender_id,message_type,payload")
          .eq("session_id", sessionId).eq("recipient_id", userId)
          .order("created_at", { ascending: true }).limit(40);
        if (error) throw error;
        for (const raw of (data ?? []) as Signal[]) {
          if (!alive || seen.current.has(raw.id)) continue;
          seen.current.add(raw.id);
          const pc = pcRef.current;
          if (!pc) break;
          if (raw.message_type === "hangup") {
            cameraStream.current?.getTracks().forEach((track) => track.stop());
            pc.close();
            pcRef.current = null;
            setStatus("O outro aparelho encerrou a sessão");
          } else if (raw.message_type === "offer") {
            if (pc.signalingState !== "stable") continue;
            await pc.setRemoteDescription(raw.payload.sdp as RTCSessionDescriptionInit);
            await applyIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await send("answer", { sdp: answer });
          } else if (raw.message_type === "answer") {
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(raw.payload.sdp as RTCSessionDescriptionInit);
              await applyIce(pc);
            }
          } else if (raw.message_type === "ice") {
            const candidate = raw.payload.candidate as RTCIceCandidateInit | undefined;
            if (candidate) {
              if (pc.remoteDescription) {
                try { await pc.addIceCandidate(candidate); } catch { /* invalid or stale candidate */ }
              } else queuedIce.current.push(candidate);
            }
          }
        }
      } catch {
        if (alive) setStatus("Falha ao consultar sinalização");
      } finally {
        polling.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 1000);
    void poll();
    return () => { alive = false; window.clearInterval(timer); };
  }, [applyIce, send, sessionId, supabase, userId]);

  useEffect(() => {
    const pc = pcRef.current;
    if (!pc) return;
    const timer = window.setInterval(async () => {
      const stats = await pc.getStats();
      let bytes = 0;
      let fps = 0;
      let resolution = "—";
      stats.forEach((report) => {
        const expectedType = role === "camera" ? "outbound-rtp" : "inbound-rtp";
        if (report.type === expectedType && report.kind === "video" && !report.isRemote) {
          bytes = Number(role === "camera" ? report.bytesSent ?? 0 : report.bytesReceived ?? 0);
          fps = Number(report.framesPerSecond ?? 0);
          if (report.frameWidth && report.frameHeight) resolution = report.frameWidth + "×" + report.frameHeight;
        }
      });
      const now = Date.now();
      const previous = lastStats.current;
      const bitrate = previous && now > previous.at && bytes >= previous.bytes
        ? Math.max(0, Math.round((((bytes - previous.bytes) * 8) / (now - previous.at) / 1000) * 100) / 100)
        : 0;
      lastStats.current = { bytes, at: now };
      setMetrics({ fps: Math.round(fps), bitrate, resolution });
    }, 2000);
    return () => { window.clearInterval(timer); };
  }, [role, status]);

  const updateLocalAspect = () => {
    const video = localVideo.current;
    if (video?.videoWidth && video.videoHeight) setLocalAspect(video.videoWidth / video.videoHeight);
  };
  const updateRemoteAspect = () => {
    const video = remoteVideo.current;
    if (video?.videoWidth && video.videoHeight) setRemoteAspect(video.videoWidth / video.videoHeight);
  };

  const stop = async () => {
    try { await send("hangup", {}); } catch { /* expired session */ }
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    cameraSender.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    setLocalAspect(null);
    setRemoteAspect(null);
    setMetrics({ fps: 0, bitrate: 0, resolution: "—" });
    queuedIce.current = [];
    seen.current.clear();
    setStatus("Sessão encerrada");
  };

  useEffect(() => () => {
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    pcRef.current?.close();
  }, []);

  const aspect = role === "camera" ? localAspect : remoteAspect;
  // Keep the preview as wide as its available column. The previous
  // aspect * 72vh width cap made portrait feeds look like a tiny thumbnail.
  // "contain" preserves the complete camera field of view without cropping.
  const frameStyle = aspect
    ? { aspectRatio: String(aspect), width: "100%" }
    : { aspectRatio: "16 / 9", width: "100%" };

  return (
    <section className="dash-panel session-panel">
      <div className="section-heading session-heading">
        <div><div className="eyebrow">SECUREVIEW · LIVE</div><h2>{role === "camera" ? "Estação de transmissão" : "Central de visualização"}</h2><p className="muted">Vídeo criptografado em trânsito via WebRTC entre dispositivos autorizados.</p></div>
        <span className="status-pill"><i />{status}</span>
      </div>
      <div className="camera-frame session-camera-frame" style={frameStyle}>
        {role === "camera"
          ? <video ref={localVideo} autoPlay muted playsInline onLoadedMetadata={updateLocalAspect} onResize={updateLocalAspect} aria-label="Prévia da transmissão" />
          : <video ref={remoteVideo} autoPlay playsInline controls onLoadedMetadata={updateRemoteAspect} onResize={updateRemoteAspect} aria-label="Vídeo remoto" />}
        {!aspect && <div className="camera-frame-empty"><span className="camera-frame-icon">◉</span><strong>{role === "camera" ? "Estação pronta para transmitir" : "Aguardando sinal de vídeo"}</strong><span>A proporção será adaptada à fonte recebida.</span></div>}
        {aspect && <span className="camera-format-tag">{aspect < 1 ? "RETRATO" : aspect > 1.08 ? "PAISAGEM" : "QUADRADO"} · {Math.round(aspect * 100) / 100}</span>}
      </div>
      <div className="session-metrics">
        <div><span>RESOLUÇÃO</span><strong>{metrics.resolution}</strong></div>
        <div><span>FPS</span><strong>{metrics.fps || "—"}</strong></div>
        <div><span>BITRATE</span><strong>{metrics.bitrate ? metrics.bitrate + " Mbps" : "—"}</strong></div>
        <div><span>TRANSPORTE</span><strong>WebRTC</strong></div>
      </div>
      <div className="camera-actions session-actions">
        <button className="primary-button" type="button" onClick={start} disabled={busy || status === "Conectado" || (role === "camera" && !!cameraStream.current)}>{role === "camera" ? (busy ? "Ativando…" : "Iniciar câmera") : (busy ? "Preparando…" : "Conectar")}</button>
        <button className="secondary-button" type="button" onClick={stop}>Encerrar sessão</button>
      </div>
      <p className="dash-footer">A captura só começa após autorização do sistema. A transmissão solicita até 120 FPS e prioriza baixa latência; a taxa real depende da câmera, navegador, tela e rede.</p>
    </section>
  );
}
