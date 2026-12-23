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
  const streamRef = useRef<MediaStream | null>(null);
  const seen = useRef(new Set<string>());
  const queuedIce = useRef<RTCIceCandidateInit[]>([]);
  const polling = useRef(false);
  const [status, setStatus] = useState("Aguardando início");
  const [busy, setBusy] = useState(false);
  const [localAspect, setLocalAspect] = useState<number | null>(null);
  const [remoteAspect, setRemoteAspect] = useState<number | null>(null);

  const send = useCallback(async (type: Signal["message_type"], payload: Record<string, unknown> = {}) => {
    const { error } = await supabase.rpc("send_signaling_message", {
      p_session_id: sessionId, p_recipient_id: peerId, p_message_type: type, p_payload: payload,
    });
    if (error) throw error;
  }, [peerId, sessionId, supabase]);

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
      setStatus(s === "connected" ? "Conectado" : s === "failed" ? "Conexão falhou — a rede pode exigir TURN" : s === "disconnected" ? "Conexão interrompida" : s === "connecting" ? "Conectando…" : s);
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
    const pending = queuedIce.current.splice(0);
    for (const candidate of pending) {
      try { await pc.addIceCandidate(candidate); } catch { /* Ignore stale ICE after teardown. */ }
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
          video: { facingMode: { ideal: "environment" } },
        });
        streamRef.current = stream;
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          await localVideo.current.play().catch(() => undefined);
        }
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await send("offer", { sdp: offer });
        setStatus("Oferta enviada; aguardando o visualizador");
      } else {
        setStatus("Aguardando oferta do aparelho transmissor");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível iniciar a conexão");
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    } finally {
      setBusy(false);
    }
  }, [busy, ensurePeer, role, send]);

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
            streamRef.current?.getTracks().forEach((track) => track.stop());
            pc.close();
            pcRef.current = null;
            setStatus("O outro aparelho encerrou a sessão");
            continue;
          }
          if (raw.message_type === "offer" && role === "viewer") {
            await pc.setRemoteDescription(raw.payload.sdp as RTCSessionDescriptionInit);
            await applyIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await send("answer", { sdp: answer });
            setStatus("Resposta enviada; estabelecendo conexão");
          } else if (raw.message_type === "answer" && role === "camera") {
            await pc.setRemoteDescription(raw.payload.sdp as RTCSessionDescriptionInit);
            await applyIce(pc);
          } else if (raw.message_type === "ice") {
            const candidate = raw.payload.candidate as RTCIceCandidateInit | undefined;
            if (candidate) {
              if (pc.remoteDescription) {
                try { await pc.addIceCandidate(candidate); } catch { /* Ignore invalid/stale ICE. */ }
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
    const timer = window.setInterval(() => void poll(), 1200);
    void poll();
    return () => { alive = false; window.clearInterval(timer); };
  }, [applyIce, role, send, sessionId, supabase, userId]);

  const updateLocalAspect = () => {
    const video = localVideo.current;
    if (video?.videoWidth && video.videoHeight) setLocalAspect(video.videoWidth / video.videoHeight);
  };
  const updateRemoteAspect = () => {
    const video = remoteVideo.current;
    if (video?.videoWidth && video.videoHeight) setRemoteAspect(video.videoWidth / video.videoHeight);
  };

  const stop = async () => {
    try { await send("hangup", {}); } catch { /* Session may already have expired. */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    setLocalAspect(null);
    setRemoteAspect(null);
    queuedIce.current = [];
    seen.current.clear();
    setStatus("Sessão encerrada");
  };

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    pcRef.current?.close();
  }, []);

  const aspect = role === "camera" ? localAspect : remoteAspect;
  const frameStyle = aspect
    ? { aspectRatio: String(aspect), width: aspect < 1 ? `min(100%, ${aspect * 72}vh)` : "100%" }
    : { aspectRatio: "16 / 9", width: "100%" };

  return (
    <section className="dash-panel session-panel">
      <div className="section-heading">
        <div><h2>{role === "camera" ? "Transmissão ao vivo" : "Visualização remota"}</h2><p className="muted">Conexão WebRTC entre aparelhos pareados e aprovados.</p></div>
        <span className="status-pill"><i />{status}</span>
      </div>
      <div className="camera-frame session-camera-frame" style={frameStyle}>
        {role === "camera"
          ? <video ref={localVideo} autoPlay muted playsInline onLoadedMetadata={updateLocalAspect} onResize={updateLocalAspect} aria-label="Prévia da câmera transmissora" />
          : <video ref={remoteVideo} autoPlay playsInline controls onLoadedMetadata={updateRemoteAspect} onResize={updateRemoteAspect} aria-label="Vídeo da câmera remota" />}
        {!aspect && <div className="camera-frame-empty"><span className="camera-frame-icon">◉</span><strong>{role === "camera" ? "Transmissão aguardando início" : "Aguardando vídeo da câmera"}</strong><span>O enquadramento será ajustado automaticamente.</span></div>}
        {aspect && <span className="camera-format-tag">{aspect < 1 ? "RETRATO" : aspect > 1.08 ? "PAISAGEM" : "QUADRADO"} · {Math.round(aspect * 100) / 100}</span>}
      </div>
      <div className="camera-actions">
        <button className="primary-button" type="button" onClick={start} disabled={busy || status === "Conectado" || (role === "camera" && !!streamRef.current)}>{role === "camera" ? (busy ? "Ativando câmera…" : "Iniciar transmissão") : (busy ? "Preparando…" : "Conectar à câmera")}</button>
        <button className="secondary-button" type="button" onClick={stop}>Encerrar sessão</button>
      </div>
      <p className="dash-footer">A câmera só é ativada após o toque e a permissão do navegador. O formato é detectado pelo vídeo real, sem rotação forçada; algumas redes exigirão TURN.</p>
    </section>
  );
}
