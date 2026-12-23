"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Request = { id: string; requester_id: string; created_at: string; status: string };

export default function ApprovalRequests({ cameraId, sessionId, initialRequests }: {
  cameraId: string; sessionId: string; initialRequests: Request[];
}) {
  const router = useRouter();
  const [requests, setRequests] = useState(initialRequests);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    const load = async () => {
      const { data } = await supabase.from("pairing_requests")
        .select("id,requester_id,created_at,status")
        .eq("session_id", sessionId).eq("status", "pending")
        .order("created_at", { ascending: true });
      if (alive && data) setRequests(data as Request[]);
    };
    void load();
    const timer = window.setInterval(() => void load(), 1800);
    const channel = supabase.channel(`approval-${sessionId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pairing_requests", filter: `session_id=eq.${sessionId}` }, () => void load())
      .subscribe();
    return () => { alive = false; window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [sessionId]);

  const decide = async (requestId: string, approve: boolean) => {
    setBusyId(requestId); setMessage("");
    const supabase = createClient();
    const { error } = await supabase.rpc("review_pairing_request", {
      p_request_id: requestId, p_approve: approve,
    });
    if (error) {
      setMessage("Não foi possível concluir. Atualize a página e tente novamente.");
      setBusyId(null);
      return;
    }
    setRequests((current) => current.filter((item) => item.id !== requestId));
    setMessage(approve ? "Dispositivo aprovado. Preparando a conexão…" : "Solicitação recusada.");
    setBusyId(null);
    if (approve) router.refresh();
  };

  return <section className="dash-panel approval-panel" style={{ marginTop: 20 }}>
    <div className="section-heading"><div><div className="eyebrow">CONTROLE DE ACESSO</div><h2>Solicitações de dispositivos</h2><p className="muted">Os pedidos aparecem automaticamente. Aprove ou recuse sem recarregar a página.</p></div><span className="offline-pill">{requests.length} aguardando</span></div>
    {message && <div className="notice success" role="status">{message}</div>}
    {!requests.length ? <div className="approval-empty">Aguardando solicitações. Esta lista é atualizada automaticamente.</div> :
      <div className="approval-list">{requests.map((request) => <article className="approval-card" key={request.id}>
        <div className="approval-identity"><div className="approval-avatar">▣</div><div className="approval-copy"><strong>Dispositivo solicitante</strong><small>Pedido recebido em {new Date(request.created_at).toLocaleString("pt-BR")}</small><small>ID: {request.id.slice(0, 8).toUpperCase()}</small></div></div>
        <div className="approval-actions">
          <button className="primary-button" disabled={busyId !== null} onClick={() => void decide(request.id, true)}>{busyId === request.id ? "Processando…" : "✓ Aprovar"}</button>
          <button className="secondary-button" disabled={busyId !== null} onClick={() => void decide(request.id, false)}>Recusar</button>
        </div>
      </article>)}</div>}
  </section>;
}
