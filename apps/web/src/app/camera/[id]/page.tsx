import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createPairingSession, reviewPairingRequest } from "../actions";
import CameraPreview from "./preview";
import SessionPeer from "@/components/SessionPeer";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ session?: string; code?: string; error?: string; reviewed?: string }> };

export default async function CameraPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: camera } = await supabase.from("cameras").select("id,name,owner_id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!camera) notFound();

  let requests: { id: string; requester_id: string; created_at: string; status: string }[] = [];
  let approvedViewer: string | null = null;
  if (query.session && /^[0-9a-f-]{36}$/i.test(query.session)) {
    const [{ data: pending }, { data: participants }] = await Promise.all([
      supabase.from("pairing_requests").select("id,requester_id,created_at,status").eq("session_id", query.session).eq("status", "pending").order("created_at", { ascending: true }),
      supabase.from("session_participants").select("user_id").eq("session_id", query.session).eq("role", "viewer").is("revoked_at", null).limit(1),
    ]);
    requests = pending ?? [];
    approvedViewer = participants?.[0]?.user_id ?? null;
  }

  return <main className="dashboard-shell">
    <header className="dash-header"><Link href="/dashboard" className="brand"><span className="brand-mark">S</span> SecureView</Link><Link href="/dashboard" className="text-button">Voltar ao painel</Link></header>
    <section className="dash-welcome"><div><div className="eyebrow">DISPOSITIVO TRANSMISSOR</div><h1>{camera.name}</h1><p className="muted">Gerencie a câmera e aprove cada aparelho que solicitar acesso.</p></div><span className="status-pill"><i/> Controle do proprietário</span></section>
    {query.error && <div className="notice error">Não foi possível concluir esta etapa. Confira a sessão e tente novamente.</div>}
    {query.reviewed && <div className="notice success">Solicitação analisada.</div>}
    {!approvedViewer && <CameraPreview />}
    <section className="dash-panel">
      <div className="eyebrow">PAREAMENTO TEMPORÁRIO</div><h2>Gerar código de acesso</h2>
      <p className="muted">O código vale por cinco minutos e só pode ser usado uma vez. O visualizador ainda precisará da sua aprovação neste aparelho.</p>
      {!query.code ? <form action={createPairingSession}><input type="hidden" name="camera_id" value={camera.id}/><button className="primary-button">Gerar código de pareamento</button></form> :
        <div className="notice success" style={{ marginTop: 16 }}><strong style={{ display: "block", fontSize: 30, letterSpacing: 8 }}>{query.code}</strong><span>Compartilhe este código apenas com o seu outro aparelho. Ele expira automaticamente.</span></div>}
    </section>
    {query.session && <section className="dash-panel approval-panel" style={{ marginTop: 20 }}>
      <div className="section-heading"><div><div className="eyebrow">CONTROLE DE ACESSO</div><h2>Solicitações de dispositivos</h2><p className="muted">Revise quem está tentando acessar esta transmissão. Nenhum aparelho entra sem sua autorização.</p></div><span className="offline-pill">{requests.length} aguardando</span></div>
      {!requests.length ? <div className="approval-empty">Tudo tranquilo por aqui. Novas solicitações aparecerão nesta área.</div> :
        <div className="approval-list">{requests.map((request) => <article className="approval-card" key={request.id}>
          <div className="approval-identity"><div className="approval-avatar">▣</div><div className="approval-copy"><strong>Dispositivo solicitante</strong><small>Pedido recebido em {new Date(request.created_at).toLocaleString("pt-BR")}</small><small>ID de solicitação: {request.id.slice(0, 8).toUpperCase()}</small></div></div>
          <div className="approval-actions">
            <form action={reviewPairingRequest}><input type="hidden" name="request_id" value={request.id}/><input type="hidden" name="camera_id" value={camera.id}/><input type="hidden" name="session_id" value={query.session}/><input type="hidden" name="decision" value="approve"/><button className="primary-button">✓ Aprovar</button></form>
            <form action={reviewPairingRequest}><input type="hidden" name="request_id" value={request.id}/><input type="hidden" name="camera_id" value={camera.id}/><input type="hidden" name="session_id" value={query.session}/><input type="hidden" name="decision" value="reject"/><button className="secondary-button">Recusar</button></form>
          </div>
        </article>)}</div>}
    </section>}
    {query.session && approvedViewer ? <SessionPeer sessionId={query.session} peerId={approvedViewer} userId={user.id} role="camera"/> : null}
    <p className="dash-footer">A transmissão só começa após aprovação explícita do visualizador e autorização da câmera no navegador.</p>
  </main>;
}
