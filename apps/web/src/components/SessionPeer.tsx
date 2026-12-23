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
  const displayStream = useRef<MediaStream | null>(null);
  const displaySender = useRef<RTCRtpSender | null>(null);
  const cameraSender = useRef<RTCRtpSender | null>(null);
  const seen = useRef(new Set<string>());
  const queuedIce = useRef<RTCIceCandidateInit[]>([]);
  const polling = useRef(false);
  const statsTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastStats = useRef<{ bytes: number; at: number } | null>(null);
  const [status, setStatus] = useState("Aguardando início");
  const [busy, setBusy] = useState(false);
  const [localAspect, setLocalAspect] = useState<number | null>(null);
  const [remoteAspect, setRemoteAspect] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [screenSupported, setScreenSupported] = useState(false);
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
      parameters.encodings[0].maxBitrate = 12_000_000;
      parameters.encodings[0].maxFramerate = 60;
      parameters.degradationPreference = "maintain-resolution";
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
          video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 60, max: 60 } },
        });
        cameraStream.current = stream;
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          await localVideo.current.play().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        if (track) { cameraSender.current = pc.addTrack(track, stream); await configureHighQuality(cameraSender.current); }
        await negotiate(pc);
        setStatus("Transmissão iniciada; aguardando o visualizador");
      } else {
        setStatus("Pronto para receber a câmera ou compartilhar sua tela");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível iniciar");
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null;
    } finally {
      setBusy(false);
    }
  }, [busy, configureHighQuality, ensurePeer, negotiate, role]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || !pcRef.current || busy || sharing) return;
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60, max: 60 } },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("O navegador não disponibilizou a faixa de tela.");
      displayStream.current = stream;
      track.contentHint = "detail";
      if (role === "camera" && cameraSender.current) {
        await cameraSender.current.replaceTrack(track);
        displaySender.current = cameraSender.current;
      } else {
        displaySender.current = pcRef.current.addTrack(track, stream);
        await configureHighQuality(displaySender.current);
        await negotiate(pcRef.current);
      }
      if (localVideo.current) {
        localVideo.current.srcObject = stream;
        await localVideo.current.play().catch(() => undefined);
      }
      setSharing(true);
      setStatus("Compartilhamento de tela ativo");
      track.addEventListener("ended", () => {
        void (async () => {
          if (role === "camera" && cameraSender.current && cameraStream.current?.getVideoTracks()[0]) {
            await cameraSender.current.replaceTrack(cameraStream.current.getVideoTracks()[0]).catch(() => undefined);
            if (localVideo.current) localVideo.current.srcObject = cameraStream.current;
          } else if (role === "viewer" && displaySender.current && pcRef.current) {
            pcRef.current.removeTrack(displaySender.current);
            await negotiate(pcRef.current).catch(() => undefined);
          }
          displayStream.current = null;
          displaySender.current = null;
          setSharing(false);
          setStatus("Compartilhamento encerrado");
        })();
      }, { once: true });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Compartilhamento cancelado ou indisponível");
    } finally {
      setBusy(false);
    }
  }, [busy, configureHighQuality, negotiate, role, sharing]);

  const stopScreenShare = useCallback(() => {
    // The track's "ended" handler performs the correct restore/renegotiation once.
    displayStream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    setScreenSupported(typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia);
  }, []);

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
            displayStream.current?.getTracks().forEach((track) => track.stop());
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
        if (report.type === "outbound-rtp" && report.kind === "video" && !report.isRemote) {
          bytes = Number(report.bytesSent ?? 0);
          fps = Number(report.framesPerSecond ?? 0);
          if (report.frameWidth && report.frameHeight) resolution = report.frameWidth + "×" + report.frameHeight;
        }
        if (report.type === "inbound-rtp" && report.kind === "video" && !report.isRemote) {
          bytes = Number(report.bytesReceived ?? 0);
          fps = Number(report.framesPerSecond ?? 0);
          if (report.frameWidth && report.frameHeight) resolution = report.frameWidth + "×" + report.frameHeight;
        }
      });
      const now = Date.now();
      const previous = lastStats.current;
      const bitrate = previous && now > previous.at ? Math.max(0, Math.round(((bytes - previous.bytes) * 8) / (now - previous.at) * 1000 / 1000)) : 0;
      lastStats.current = { bytes, at: now };
      setMetrics({ fps: Math.round(fps), bitrate, resolution });
    }, 2000);
    statsTimer.current = timer;
    return () => { window.clearInterval(timer); statsTimer.current = null; };
  }, [status]);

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
    displayStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    displayStream.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    cameraSender.current = null;
    displaySender.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    setLocalAspect(null);
    setRemoteAspect(null);
    setSharing(false);
    setMetrics({ fps: 0, bitrate: 0, resolution: "—" });
    queuedIce.current = [];
    seen.current.clear();
    setStatus("Sessão encerrada");
  };

  useEffect(() => () => {
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    displayStream.current?.getTracks().forEach((track) => track.stop());
    pcRef.current?.close();
  }, []);

  const aspect = role === "camera" ? localAspect : remoteAspect;
  const frameStyle = aspect
    ? { aspectRatio: String(aspect), width: `min(100%, ${aspect * 72}vh)` }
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
        <button className="secondary-button" type="button" onClick={startScreenShare} disabled={busy || sharing || !screenSupported || !pcRef.current}>▣ Compartilhar tela</button>
        {sharing && <button className="secondary-button" type="button" onClick={stopScreenShare}>Parar compartilhamento</button>}
        <button className="secondary-button" type="button" onClick={stop}>Encerrar sessão</button>
      </div>
      {!screenSupported && <p className="notice">Este navegador não oferece captura de tela nesta página. Tente um navegador compatível ou use o aplicativo nativo quando disponível.</p>}
      <p className="dash-footer">A captura só começa após autorização do sistema. A qualidade e a taxa de quadros são negociadas conforme o aparelho, navegador e rede; 60 FPS é uma meta, não uma garantia.</p>
    </section>
  );
}
