import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createPairingSession } from "../actions";
import ApprovalRequests from "@/components/ApprovalRequests";
import CameraPreview from "./preview";
import CameraBroadcaster from "@/components/CameraBroadcaster";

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
  let approvedViewers: string[] = [];
  if (query.session && /^[0-9a-f-]{36}$/i.test(query.session)) {
    const [{ data: pending }, { data: participants }] = await Promise.all([
      supabase.from("pairing_requests").select("id,requester_id,created_at,status").eq("session_id", query.session).eq("status", "pending").order("created_at", { ascending: true }),
      supabase.from("session_participants").select("user_id").eq("session_id", query.session).eq("role", "viewer").is("revoked_at", null).limit(2),
    ]);
    requests = pending ?? [];
    approvedViewers = (participants ?? []).map((participant) => participant.user_id);
  }

  return <main className="dashboard-shell">
    <header className="dash-header"><Link href="/dashboard" className="brand"><BrandMark/> SecureView</Link><Link href="/dashboard" className="text-button">Voltar ao painel</Link></header>
    <section className="dash-welcome"><div><div className="eyebrow">DISPOSITIVO TRANSMISSOR</div><h1>{camera.name}</h1><p className="muted">Gerencie a câmera e aprove cada aparelho que solicitar acesso.</p></div><span className="status-pill"><i/> Controle do proprietário</span></section>
    {query.error && <div className="notice error">Não foi possível concluir esta etapa. Confira a sessão e tente novamente.</div>}
    {query.reviewed && <div className="notice success">Solicitação analisada.</div>}
    {approvedViewers.length === 0 && <CameraPreview />}
    <section className="dash-panel">
      <div className="eyebrow">PAREAMENTO TEMPORÁRIO</div><h2>Gerar código de acesso</h2>
      <p className="muted">O código vale por cinco minutos e permite até duas solicitações de visualizadores. Cada aparelho precisa da sua aprovação.</p>
      {!query.code ? <form action={createPairingSession}><input type="hidden" name="camera_id" value={camera.id}/><button className="primary-button">Gerar código de pareamento</button></form> :
        <div className="notice success" style={{ marginTop: 16 }}><strong style={{ display: "block", fontSize: 30, letterSpacing: 8 }}>{query.code}</strong><span>Compartilhe este código apenas com o seu outro aparelho. Ele expira automaticamente.</span></div>}
    </section>
    {query.session && <ApprovalRequests cameraId={camera.id} sessionId={query.session} initialRequests={requests} />}
    {query.session && approvedViewers.length > 0 ? <CameraBroadcaster sessionId={query.session} peerIds={approvedViewers} userId={user.id}/> : null}
    <p className="dash-footer">A transmissão só começa após aprovação explícita do visualizador e autorização da câmera no navegador.</p>
  </main>;
}
