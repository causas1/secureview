"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Props = { sessionId: string; peerId: string; userId: string; role: "camera" | "viewer"; requestId?: string };
type Signal = { id: string; sender_id: string; message_type: "offer" | "answer" | "ice" | "hangup"; payload: Record<string, unknown> };
type DetectionMessage = { type: "detection"; persons: number; animals?: string[] };
type RemoteCommand = { type: "command"; action: "switch-camera" };
type PeerMessage = DetectionMessage | CameraTelemetry | RemoteCommand;
type CameraTelemetry = { type: "telemetry"; battery: number | null; charging: boolean | null; online: boolean; network: string };
type AlertCategory = "motion" | "connection" | "system";
type AlertEntry = { id: string; at: number; title: string; detail: string; level: "warning" | "info"; category: AlertCategory };

const ANIMAL_LABELS = new Set(["bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"]);

export default function SessionPeer({ sessionId, peerId, userId, role, requestId }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const cameraSender = useRef<RTCRtpSender | null>(null);
  const dataChannel = useRef<RTCDataChannel | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const seen = useRef(new Set<string>());
  const queuedIce = useRef<RTCIceCandidateInit[]>([]);
  const polling = useRef(false);
  const lastStats = useRef<{ bytes: number; at: number } | null>(null);
  const detectionCancelled = useRef(false);
  const previousPersonCount = useRef(0);
  const previousAnimalDetected = useRef(false);
  const alertTimer = useRef<number | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const reconnectAttempts = useRef(0);
  const telemetryTimer = useRef<number | null>(null);
  const cameraFacing = useRef<"environment" | "user">("environment");
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [pendingCameraSwitch, setPendingCameraSwitch] = useState(false);
  const [cameraInfo, setCameraInfo] = useState<CameraTelemetry | null>(null);
  const [alertHistory, setAlertHistory] = useState<AlertEntry[]>([]);
  const [alertFilter, setAlertFilter] = useState<"all" | AlertCategory>("all");
  const [reconnecting, setReconnecting] = useState(false);
  const [status, setStatus] = useState("Aguardando início");
  const [busy, setBusy] = useState(false);
  const [localAspect, setLocalAspect] = useState<number | null>(null);
  const [remoteAspect, setRemoteAspect] = useState<number | null>(null);
  const [metrics, setMetrics] = useState({ fps: 0, bitrate: 0, resolution: "—" });
  const [aiStatus, setAiStatus] = useState("IA aguardando");
  const [personCount, setPersonCount] = useState(0);
  const [animalDetected, setAnimalDetected] = useState(false);
  const [personAlert, setPersonAlert] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);

  const addAlert = useCallback((title: string, detail: string, level: AlertEntry["level"] = "info") => {
    const category: AlertCategory = /pessoa|animal|movimento/i.test(title) ? "motion" : /conexão|conexao|reconect|rede/i.test(title) ? "connection" : "system";
    const entry: AlertEntry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), title, detail, level, category };
    setAlertHistory((current) => [entry, ...current].slice(0, 30));
  }, []);

  useEffect(() => {
    if (role !== "viewer" || !requestId) return;
    try { window.localStorage.setItem("secureview-last-approved-request-v1", requestId); } catch { /* Optional persistence. */ }
  }, [requestId, role]);

  useEffect(() => {
    if (role !== "viewer") return;
    try {
      const raw = window.localStorage.getItem("secureview-alert-history-v1");
      if (raw) { const parsed = JSON.parse(raw) as Partial<AlertEntry>[]; if (Array.isArray(parsed)) setAlertHistory(parsed.slice(0, 30).map((item) => ({ ...item, category: item.category ?? (/pessoa|animal|movimento/i.test(item.title ?? "") ? "motion" : /conexão|conexao|reconect|rede/i.test(item.title ?? "") ? "connection" : "system") })) as AlertEntry[]); }
    } catch { /* Storage unavailable. */ }
  }, [role]);
  useEffect(() => {
    if (role !== "viewer") return;
    try { window.localStorage.setItem("secureview-alert-history-v1", JSON.stringify(alertHistory)); } catch { /* Optional persistence. */ }
  }, [alertHistory, role]);

  const playWarningBeep = useCallback(() => {
    try {
      const ctx = audioContext.current;
      if (!ctx || ctx.state !== "running") return;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      // Emergency alert: alternating two-tone pulses for exactly two seconds.
      const startAt = ctx.currentTime;
      oscillator.type = "square";
      oscillator.frequency.setValueAtTime(880, startAt);
      for (let i = 1; i < 8; i++) {
        oscillator.frequency.setValueAtTime(i % 2 ? 660 : 880, startAt + i * 0.25);
      }
      gain.gain.setValueAtTime(0.0001, startAt);
      for (let i = 0; i < 20; i++) {
        const pulseAt = startAt + i * 0.1;
        gain.gain.setValueAtTime(0.0001, pulseAt);
        gain.gain.setValueAtTime(0.18, pulseAt + 0.012);
        gain.gain.setValueAtTime(0.0001, pulseAt + 0.075);
      }
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + 2);
    } catch { /* Audio may be blocked until the viewer interacts with the page. */ }
  }, []);

  const receiveDetection = useCallback((message: DetectionMessage) => {
    const count = Math.max(0, Number(message.persons) || 0);
    const hasAnimal = Array.isArray(message.animals) && message.animals.length > 0;
    setPersonCount(count);
    setAnimalDetected(hasAnimal);
    if (hasAnimal && !previousAnimalDetected.current) addAlert("Animal detectado", message.animals.join(", "), "info");
    previousAnimalDetected.current = hasAnimal;
    if (count > 0 && previousPersonCount.current === 0) {
      addAlert("Pessoa detectada", `${count} pessoa(s) identificada(s) pelo detector local.`, "warning");
      setPersonAlert(true);
      playWarningBeep();
      if (alertTimer.current) window.clearTimeout(alertTimer.current);
      alertTimer.current = window.setTimeout(() => setPersonAlert(false), 2000);
    }
    previousPersonCount.current = count;
  }, [addAlert, playWarningBeep]);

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
      setStatus(s === "connected" ? "Conectado" : s === "failed" ? "Conexão falhou — tentando recuperar" : s === "disconnected" ? "Conexão interrompida" : s === "connecting" ? "Reconectando…" : s);
      if (s === "connected") {
        reconnectAttempts.current = 0;
        setReconnecting(false);
        addAlert("Conexão restabelecida", "O vídeo voltou a ficar ativo.", "info");
      } else if (s === "disconnected" || s === "failed") {
        addAlert("Conexão instável", "A transmissão foi interrompida ou está tentando se recuperar.", "warning");
        if (role === "camera" && reconnectTimer.current === null) {
          setReconnecting(true);
          const retryIce = async () => {
          reconnectTimer.current = null;
          if (pcRef.current !== pc || pc.connectionState === "closed" || pc.connectionState === "connected") return;
          if (reconnectAttempts.current >= 5) { setReconnecting(false); setStatus("Reconexão esgotada — verifique a rede"); return; }
          reconnectAttempts.current += 1;
          try { pc.restartIce(); await negotiate(pc); } catch { setStatus("Tentando recuperar a conexão…"); }
          reconnectTimer.current = window.setTimeout(() => {
            reconnectTimer.current = null;
            if (pc.connectionState !== "connected") void retryIce();
          }, 6000);
        };
          reconnectTimer.current = window.setTimeout(() => void retryIce(), (s === "failed" ? 1000 : 3000) * Math.min(4, 2 ** reconnectAttempts.current));
        }
      }
    };
    pc.ondatachannel = (event) => {
      dataChannel.current = event.channel;
      event.channel.onmessage = (messageEvent) => {
        try {
          const data = JSON.parse(String(messageEvent.data)) as PeerMessage;
          if (data.type === "detection" && alertsEnabled) receiveDetection(data);
          if (data.type === "telemetry") setCameraInfo(data as CameraTelemetry);
          if (data.type === "command" && data.action === "switch-camera" && role === "camera") {
            setPendingCameraSwitch(true);
            setStatus("O visualizador solicitou alternar a câmera — confirme neste aparelho");
          }
        } catch { /* Ignore malformed data-channel messages. */ }
      };
    };
    pc.ontrack = (event) => {
      if (remoteVideo.current) {
        remoteVideo.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        const receiver = pc.getReceivers().find((item) => item.track.id === event.track.id);
        if (receiver && "playoutDelayHint" in receiver) {
          (receiver as RTCRtpReceiver & { playoutDelayHint?: number }).playoutDelayHint = 0;
        }
        if (receiver && "jitterBufferTarget" in receiver) {
          (receiver as RTCRtpReceiver & { jitterBufferTarget?: number }).jitterBufferTarget = 0;
        }
        void remoteVideo.current.play().then(() => setAudioEnabled(true)).catch(() => setAudioEnabled(false));
      }
    };
    pcRef.current = pc;
    return pc;
  }, [addAlert, alertsEnabled, negotiate, receiveDetection, role, send]);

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
      parameters.encodings[0].maxBitrate = 4_000_000;
      parameters.encodings[0].maxFramerate = 30;
      parameters.degradationPreference = "balanced";
      await sender.setParameters(parameters);
    } catch { /* Let WebRTC negotiate safely on browsers with fewer controls. */ }
  }, []);

  const startPersonAnimalDetection = useCallback(async (stream: MediaStream) => {
    detectionCancelled.current = false;
    setAiStatus("Carregando modelo de detecção…");
    try {
      const tf = await import("@tensorflow/tfjs");
      try { await tf.setBackend("webgl"); } catch { /* The default backend may still work. */ }
      await tf.ready();
      const cocoSsd = await import("@tensorflow-models/coco-ssd");
      const model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
      if (detectionCancelled.current || cameraStream.current !== stream) return;
      setAiStatus("Detecção de pessoas e animais ativa");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const detectFrame = async () => {
        if (detectionCancelled.current || cameraStream.current !== stream) return;
        if (document.hidden) {
          window.setTimeout(() => void detectFrame(), 1500);
          return;
        }
        const video = localVideo.current;
        if (video && video.readyState >= 2 && video.videoWidth && video.videoHeight && context) {
          const width = 192;
          const height = Math.max(180, Math.round(width * video.videoHeight / video.videoWidth));
          canvas.width = width;
          canvas.height = height;
          context.drawImage(video, 0, 0, width, height);
          const predictions = await model.detect(canvas, 8, 0.5);
          const persons = predictions.filter((item) => item.class === "person" && item.score >= 0.55).length;
          const animals = [...new Set(predictions
            .filter((item) => ANIMAL_LABELS.has(item.class) && item.score >= 0.58)
            .map((item) => item.class))];
          const channel = dataChannel.current;
          if (channel?.readyState === "open") {
            const payload: DetectionMessage = { type: "detection", persons, animals };
            channel.send(JSON.stringify(payload));
          }
        }
        if (!detectionCancelled.current && cameraStream.current === stream) {
          window.setTimeout(() => void detectFrame().catch(() => setAiStatus("Falha na análise; vídeo continua ativo")), document.hidden ? 1800 : 450);
        }
      };
      void detectFrame();
    } catch (error) {
      console.error("SecureView detection model:", error);
      setAiStatus("IA indisponível neste navegador");
    }
  }, []);

  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const pc = ensurePeer();
      if (role === "viewer") {
        // Mark old signaling messages as seen so a stale offer cannot block re-entry.
        polling.current = true;
        try {
          const { data: oldMessages } = await supabase.from("signaling_messages").select("id").eq("session_id", sessionId).eq("recipient_id", userId);
          for (const message of oldMessages ?? []) seen.current.add(message.id);
          await send("hangup", { reason: "viewer-reconnect" });
        } finally { polling.current = false; }
      }
      if (role === "camera") {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador não disponibiliza acesso à câmera. Abra o SecureView em HTTPS no Chrome ou Safari.");
        // A câmera é essencial; o microfone é opcional e nunca deve impedir o vídeo.
        const videoOnly = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: cameraFacing.current },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
        const stream = new MediaStream(videoOnly.getVideoTracks());
        let microphoneAvailable = false;
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          });
          audioOnly.getAudioTracks().forEach((track) => stream.addTrack(track));
          microphoneAvailable = audioOnly.getAudioTracks().length > 0;
        } catch {
          // Continue with video if microphone permission/device is unavailable.
        }
        cameraStream.current = stream;
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          await localVideo.current.play().catch(() => setStatus("Câmera autorizada; aguardando reprodução da prévia."));
        }
        if (!dataChannel.current || dataChannel.current.readyState === "closed") {
          const channel = pc.createDataChannel("secureview-detections");
          dataChannel.current = channel;
          channel.onmessage = (event) => {
            try {
              const data = JSON.parse(String(event.data)) as PeerMessage;
              if (data.type === "command" && data.action === "switch-camera") setPendingCameraSwitch(true);
            } catch { /* Ignore malformed control messages. */ }
          };
        }
        for (const track of stream.getTracks()) {
          const sender = pc.addTrack(track, stream);
          if (track.kind === "video") {
            track.contentHint = "motion";
            cameraSender.current = sender;
            await configureHighQuality(sender);
          }
        }
        setCameraActive(true);
        setMicEnabled(microphoneAvailable);
        const videoTrack = stream.getVideoTracks()[0];
        const actual = videoTrack?.getSettings();
        setStatus(`Câmera ligada · ${actual?.frameRate ? Math.round(actual.frameRate) + " FPS" : "taxa automática"} · microfone ${microphoneAvailable ? "ativo" : "indisponível"}`);
        void startPersonAnimalDetection(stream);
        const sendTelemetry = async () => {
          let battery: number | null = null;
          let charging: boolean | null = null;
          const batteryApi = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
          try { if (batteryApi.getBattery) { const info = await batteryApi.getBattery(); battery = Math.round(info.level * 100); charging = info.charging; } } catch { /* Battery API optional. */ }
          const connection = (navigator as Navigator & { connection?: { effectiveType?: string; type?: string } }).connection;
          const payload: CameraTelemetry = { type: "telemetry", battery, charging, online: navigator.onLine, network: connection?.effectiveType || connection?.type || "não informado" };
          setCameraInfo(payload);
          if (dataChannel.current?.readyState === "open") dataChannel.current.send(JSON.stringify(payload));
        };
        void sendTelemetry();
        if (telemetryTimer.current) window.clearInterval(telemetryTimer.current);
        telemetryTimer.current = window.setInterval(() => void sendTelemetry(), 15000);
        await negotiate(pc);
        setStatus("Transmissão de vídeo e áudio iniciada");
      } else {
        const AudioContextClass = window.AudioContext;
        if (AudioContextClass) {
          audioContext.current = new AudioContextClass();
          await audioContext.current.resume().catch(() => undefined);
        }
        setStatus("Pronto para receber câmera, áudio e alertas");
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Não foi possível iniciar a câmera.";
      const errorName = error instanceof DOMException ? error.name : "";
      setStatus(errorName === "NotAllowedError" || reason.toLowerCase().includes("permission")
        ? "Permissão negada. Autorize a câmera nas configurações do navegador e tente novamente."
        : errorName === "NotFoundError" ? "Nenhuma câmera disponível neste aparelho."
        : errorName === "NotReadableError" ? "A câmera está sendo usada por outro aplicativo. Feche-o e tente novamente."
        : reason);
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null;
      setCameraActive(false);
      detectionCancelled.current = true;
      dataChannel.current?.close();
      dataChannel.current = null;
      pcRef.current?.close();
      pcRef.current = null;
    } finally {
      setBusy(false);
    }
  }, [busy, configureHighQuality, ensurePeer, negotiate, role, send, sessionId, startPersonAnimalDetection, supabase, userId]);

  const enableAudio = async () => {
    const video = remoteVideo.current;
    if (!video) return;
    try {
      video.muted = false;
      await video.play();
      if (audioContext.current?.state === "suspended") await audioContext.current.resume();
      setAudioEnabled(true);
    } catch {
      setAudioEnabled(false);
    }
  };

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
            detectionCancelled.current = true;
            cameraStream.current?.getTracks().forEach((track) => track.stop());
            cameraStream.current = null;
            dataChannel.current?.close();
            dataChannel.current = null;
            pc.close();
            pcRef.current = null;
            if (localVideo.current) localVideo.current.srcObject = null;
            setPersonCount(0);
            setAnimalDetected(false);
            setPersonAlert(false);
            setAiStatus("IA aguardando");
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
    return () => window.clearInterval(timer);
  }, [role, status]);

  const updateLocalAspect = () => {
    const video = localVideo.current;
    if (video?.videoWidth && video.videoHeight) setLocalAspect(video.videoWidth / video.videoHeight);
  };
  const updateRemoteAspect = () => {
    const video = remoteVideo.current;
    if (video?.videoWidth && video.videoHeight) setRemoteAspect(video.videoWidth / video.videoHeight);
  };

  const confirmCameraSwitch = async () => {
    try {
      const nextFacing = cameraFacing.current === "environment" ? "user" : "environment";
      const replacement = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
      const nextTrack = replacement.getVideoTracks()[0];
      const sender = cameraSender.current;
      if (!nextTrack || !sender) { replacement.getTracks().forEach((track) => track.stop()); return; }
      nextTrack.contentHint = "motion";
      await sender.replaceTrack(nextTrack);
      const current = cameraStream.current;
      current?.getVideoTracks().forEach((track) => { current.removeTrack(track); track.stop(); });
      current?.addTrack(nextTrack);
      if (localVideo.current && current) localVideo.current.srcObject = current;
      cameraFacing.current = nextFacing;
      setPendingCameraSwitch(false);
      setStatus(nextFacing === "environment" ? "Câmera traseira ativa" : "Câmera frontal ativa");
      addAlert("Câmera alternada", "A troca foi confirmada no aparelho transmissor.", "info");
    } catch { setStatus("Alternância cancelada ou indisponível"); setPendingCameraSwitch(false); }
  };

  const sendViewerCommand = (action: RemoteCommand["action"]) => {
    const channel = dataChannel.current;
    if (role !== "viewer" || channel?.readyState !== "open") { addAlert("Comando não enviado", "O canal de controle ainda não está conectado.", "warning"); return; }
    channel.send(JSON.stringify({ type: "command", action } satisfies RemoteCommand));
    addAlert("Comando enviado", action === "switch-camera" ? "Solicitação para alternar a câmera enviada." : "Comando enviado ao aparelho da câmera.", "info");
  };

  const captureSnapshot = () => {
    const video = remoteVideo.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) { addAlert("Captura indisponível", "A transmissão ainda não possui um quadro válido.", "warning"); return; }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0);
    const link = document.createElement("a");
    link.download = `secureview-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
    link.href = canvas.toDataURL("image/jpeg", 0.88);
    link.click();
    addAlert("Imagem capturada", "Captura manual salva no dispositivo visualizador.", "info");
  };

  const stop = async () => {
    try { await send("hangup", {}); } catch { /* expired session */ }
    detectionCancelled.current = true;
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    dataChannel.current?.close();
    dataChannel.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    cameraSender.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    if (audioContext.current) { void audioContext.current.close(); audioContext.current = null; }
    if (alertTimer.current) window.clearTimeout(alertTimer.current);
    setPersonAlert(false);
    setPersonCount(0);
    setAnimalDetected(false);
    setAudioEnabled(false);
    setCameraActive(false);
    setMicEnabled(true);
    setAiStatus("IA aguardando");
    previousPersonCount.current = 0;
    setLocalAspect(null);
    setRemoteAspect(null);
    setMetrics({ fps: 0, bitrate: 0, resolution: "—" });
    queuedIce.current = [];
    seen.current.clear();
    if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
    reconnectTimer.current = null;
    if (telemetryTimer.current) window.clearInterval(telemetryTimer.current);
    telemetryTimer.current = null;
    reconnectAttempts.current = 0;
    setReconnecting(false);
    setCameraInfo(null);
    setStatus("Sessão encerrada");
  };

  useEffect(() => () => {
    detectionCancelled.current = true;
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    pcRef.current?.close();
    if (audioContext.current) void audioContext.current.close();
    if (alertTimer.current) window.clearTimeout(alertTimer.current);
    if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
    if (telemetryTimer.current) window.clearInterval(telemetryTimer.current);
  }, []);

  const aspect = role === "camera" ? localAspect : remoteAspect;
  const frameStyle = aspect
    ? { aspectRatio: String(aspect), width: "100%" }
    : { aspectRatio: "16 / 9", width: "100%" };

  return (
    <section className="dash-panel session-panel">
      <div className="section-heading session-heading">
        <div><div className="eyebrow">SECUREVIEW · LIVE</div><h2>{role === "camera" ? "Estação de transmissão" : "Central de visualização"}</h2><p className="muted">Vídeo e áudio via WebRTC; análise de pessoas e animais feita localmente no aparelho da câmera.</p></div>
        <span className="status-pill"><i />{status}</span>
      </div>
      <div className="camera-frame session-camera-frame" style={frameStyle}>
        {role === "camera"
          ? <video ref={localVideo} autoPlay muted playsInline onLoadedMetadata={updateLocalAspect} onResize={updateLocalAspect} aria-label="Prévia local da câmera" />
          : <video ref={remoteVideo} autoPlay playsInline controls onLoadedMetadata={updateRemoteAspect} onResize={updateRemoteAspect} aria-label="Vídeo e áudio da câmera" />}
        {role === "viewer" && personAlert && <div className="sv-person-warning" role="alert"><strong>WARNING</strong><span>PESSOA DETECTADA</span>{personCount > 0 && <small>{personCount} pessoa(s)</small>}</div>}
        {role === "viewer" && animalDetected && <div className="sv-animal-warning">Animal detectado</div>}
        {!aspect && <div className="camera-frame-empty"><span className="camera-frame-icon">◉</span><strong>{role === "camera" ? "Estação pronta para transmitir" : "Aguardando sinal de vídeo"}</strong><span>A proporção será adaptada à fonte recebida.</span></div>}
        {aspect && <span className="camera-format-tag">{aspect < 1 ? "RETRATO" : aspect > 1.08 ? "PAISAGEM" : "QUADRADO"} · {Math.round(aspect * 100) / 100}</span>}
      </div>
      <div className="camera-actions session-actions sv-main-controls">
        {role === "camera" ? <>
          <button className="primary-button sv-record-button" type="button" onClick={start} disabled={busy || cameraActive}>{busy ? "Ligando câmera…" : cameraActive ? "Câmera ligada" : "Ligar câmera"}</button>
          <button className="secondary-button" type="button" onClick={() => void confirmCameraSwitch()} disabled={!cameraActive}>Trocar câmera</button>
          <button className="secondary-button" type="button" onClick={() => {
            const track = cameraStream.current?.getAudioTracks()[0];
            if (!track) { setStatus("Microfone indisponível ou sem permissão."); return; }
            track.enabled = !track.enabled;
            setMicEnabled(track.enabled);
          }} disabled={!cameraActive || !cameraStream.current?.getAudioTracks().length}>{micEnabled ? "Silenciar microfone" : "Ativar microfone"}</button>
          <button className="secondary-button sv-stop-button" type="button" onClick={stop} disabled={!cameraActive && !pcRef.current}>Encerrar transmissão</button>
        </> : <>
          <button className="primary-button" type="button" onClick={start} disabled={busy || status === "Conectado"}>{busy ? "Conectando…" : requestId ? "Reentrar na transmissão" : "Conectar à câmera"}</button>
          {!audioEnabled && <button className="secondary-button" type="button" onClick={() => void enableAudio()}>Ativar áudio</button>}
          <button className="secondary-button sv-stop-button" type="button" onClick={stop}>Encerrar sessão</button>
        </>}
      </div>
      {role === "camera" && <p className="sv-ai-status">{aiStatus} · análise no aparelho, sem enviar imagens para um serviço de IA.</p>}
      {role === "camera" && <div className="sv-camera-health"><span>REDE <strong>{cameraInfo?.online ? "Online" : "Sem conexão"}</strong></span><span>BATERIA <strong>{cameraInfo?.battery == null ? "Não disponível" : String(cameraInfo.battery) + "%"}</strong></span><span>CARREGAMENTO <strong>{cameraInfo?.charging == null ? "Desconhecido" : cameraInfo.charging ? "Sim" : "Não"}</strong></span></div>}
      {role === "camera" && pendingCameraSwitch && <div className="sv-camera-confirm"><strong>Solicitação do visualizador</strong><span>Deseja alternar entre a câmera frontal e traseira?</span><div><button type="button" className="primary-button" onClick={() => void confirmCameraSwitch()}>Confirmar troca</button><button type="button" className="secondary-button" onClick={() => setPendingCameraSwitch(false)}>Recusar</button></div></div>}
      {role === "viewer" && <div className="sv-alert-summary"><span>{personCount ? `Pessoas detectadas: ${personCount}` : "Nenhuma pessoa detectada"}</span></div>}
      {role === "viewer" && <div className="sv-live-toolbar" aria-label="Ferramentas do visualizador">
        <button type="button" className="secondary-button" onClick={captureSnapshot}>Capturar imagem</button>
        <button type="button" className="secondary-button" onClick={() => sendViewerCommand("switch-camera")}>Alternar câmera</button>
        <button type="button" className="secondary-button" onClick={() => { if (remoteVideo.current) remoteVideo.current.muted = !remoteVideo.current.muted; setAudioEnabled(!!remoteVideo.current && !remoteVideo.current.muted); }}>Ativar / silenciar áudio</button>
        <button type="button" className="secondary-button" onClick={() => { setAlertsEnabled((value) => !value); addAlert("Alertas atualizados", alertsEnabled ? "Alertas visuais e sonoros pausados neste visualizador." : "Alertas reativados neste visualizador.", "info"); }}>{alertsEnabled ? "Pausar alertas" : "Ativar alertas"}</button>
      </div>}
      {role === "viewer" && <section className="sv-control-center" aria-label="Central de alertas e estado da câmera">
        <div className="sv-control-head"><div><strong>Central de alertas</strong><small>Até 30 eventos salvos neste navegador</small></div><button type="button" className="sv-clear-alerts" onClick={() => setAlertHistory([])}>Limpar histórico</button></div>
        <div className="sv-diagnostic-strip"><strong>Diagnóstico</strong><span>{status.includes("falh") || status.includes("interromp") ? "Verifique a rede e mantenha a câmera aberta" : status === "Conectado" ? "Vídeo conectado · monitorando estabilidade" : "Aguardando conexão WebRTC"}</span><span>{cameraInfo ? (cameraInfo.online ? "Internet disponível na câmera" : "Câmera sem internet") : "Aguardando diagnóstico da câmera"}</span></div>
        <div className="sv-device-indicators">
          <div><span>BATERIA DA CÂMERA</span><strong>{cameraInfo?.battery == null ? "Não disponível" : `${cameraInfo.battery}%`}</strong><small>{cameraInfo?.charging == null ? "Estado desconhecido" : cameraInfo.charging ? "Carregando" : "Não está carregando"}</small></div>
          <div><span>REDE DA CÂMERA</span><strong>{cameraInfo?.online ? "Online" : cameraInfo ? "Offline" : "Aguardando"}</strong><small>{cameraInfo?.network || "Tipo de rede não informado"}</small></div>
          <div><span>CONEXÃO</span><strong>{reconnecting ? "Reconectando" : status}</strong><small>{reconnecting ? "Tentativas automáticas" : "Estado do WebRTC"}</small></div>
        </div>
        <div className="sv-alert-filters" role="tablist" aria-label="Filtrar alertas">
          {([["all","Todos"],["motion","Movimento"],["connection","Conexão"],["system","Sistema"]] as const).map(([value,label]) => <button key={value} type="button" role="tab" aria-selected={alertFilter === value} className={alertFilter === value ? "active" : ""} onClick={() => setAlertFilter(value)}>{label}<span>{value === "all" ? alertHistory.length : alertHistory.filter((item) => item.category === value).length}</span></button>)}
        </div>
        <div className="sv-alert-list">{alertHistory.filter((entry) => alertFilter === "all" || entry.category === alertFilter).length ? alertHistory.filter((entry) => alertFilter === "all" || entry.category === alertFilter).map((entry) => <article key={entry.id} className={`sv-alert-entry ${entry.level} ${entry.category}`}><span className="sv-alert-time">{new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span><div><strong>{entry.title}</strong><small>{entry.detail}</small></div><span className="sv-alert-category">{entry.category === "motion" ? "MOVIMENTO" : entry.category === "connection" ? "CONEXÃO" : "SISTEMA"}</span></article>) : <p className="sv-alert-empty">Nenhum evento nesta categoria.</p>}</div>
      </section>}
      <div className="session-metrics">
        <div><span>RESOLUÇÃO</span><strong>{metrics.resolution}</strong></div>
        <div><span>FPS</span><strong>{metrics.fps || "—"}</strong></div>
        <div><span>BITRATE</span><strong>{metrics.bitrate ? metrics.bitrate + " Mbps" : "—"}</strong></div>
        <div><span>TRANSPORTE</span><strong>WebRTC</strong></div>
      </div>

      <p className="dash-footer">A câmera e o microfone só são ativados após autorização do sistema. A detecção automática de pessoas pode errar e não substitui uma avaliação humana. A transmissão solicita até 30 FPS para priorizar estabilidade; a taxa real depende dos aparelhos e da rede.</p>
    </section>
  );
}
