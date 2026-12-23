import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { registerDevice } from "./actions";
import { signOut } from "../login/actions";

type Props = { searchParams: Promise<{ added?: string; error?: string }> };

export default async function DashboardPage({ searchParams }: Props) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: devices }, { data: cameras }] = await Promise.all([
    supabase.from("devices").select("id,label,platform,user_agent_family,last_seen_at,created_at").is("revoked_at", null).order("created_at", { ascending: false }),
    supabase.from("cameras").select("id,name,status,created_at").order("created_at", { ascending: false }),
  ]);
  return <main className="dashboard-shell">
    <header className="dash-header">
      <Link href="/" className="brand"><span className="brand-mark">S</span> SecureView</Link>
      <div className="header-right"><span className="user-email">{user.email}</span><form action={signOut}><button className="text-button">Sair</button></form></div>
    </header>
    <section className="dash-welcome">
      <div><div className="eyebrow">CENTRAL DE CONTROLE</div><h1>Seus dispositivos</h1><p className="muted">Gerencie os aparelhos autorizados e prepare suas câmeras.</p></div>
      <span className="status-pill"><i/> Conta conectada</span>
    </section>
    {params.added && <div className="notice success">Dispositivo cadastrado com sucesso.</div>}
    {params.error && <div className="notice error">Não foi possível salvar. Atualize a página e tente novamente.</div>}
    <section className="stat-grid">
      <article className="stat-card"><span className="muted">Dispositivos ativos</span><strong>{devices?.length ?? 0}</strong><small>Associados à sua conta</small></article>
      <article className="stat-card"><span className="muted">Câmeras cadastradas</span><strong>{cameras?.length ?? 0}</strong><small>Prontas para configuração</small></article>
      <article className="stat-card"><span className="muted">Sessões ao vivo</span><strong>0</strong><small>Transmissão ainda não habilitada</small></article>
    </section>
    <section className="dash-grid">
      <div className="dash-panel">
        <div className="section-heading"><div><h2>Dispositivos cadastrados</h2><p className="muted">Aparelhos vinculados à sua conta.</p></div></div>
        {!devices?.length ? <div className="empty-state"><div className="empty-icon">⌁</div><strong>Nenhum dispositivo ainda</strong><p className="muted">Cadastre primeiro o aparelho que será usado como câmera.</p></div> :
          <div className="device-list">{devices.map((device) => <div className="device-row" key={device.id}><div className="device-icon">▣</div><div className="device-info"><strong>{device.label}</strong><small>{device.user_agent_family === "camera" ? "Dispositivo de câmera" : "Dispositivo visualizador"} · Navegador</small></div><span className="offline-pill">Não conectado</span></div>)}</div>}
      </div>
      {cameras?.length ? <section className="dash-panel" style={{ marginTop: 20 }}><h2>Controles das câmeras</h2><div className="device-list">{cameras.map((camera) => <div className="device-row" key={camera.id}><div className="device-info"><strong>{camera.name}</strong><small>Prévia local e solicitações de acesso</small></div><Link className="inline-link" href={`/camera/${camera.id}`}>Abrir câmera</Link></div>)}</div></section> : null}
      <aside className="dash-panel setup-panel">
        <div className="eyebrow">NOVO DISPOSITIVO</div><h2>Adicionar aparelho</h2><p className="muted">Dê um nome para identificar o celular. O cadastro não ativa a câmera nem inicia transmissão.</p>
        <form action={registerDevice} className="auth-form">
          <label htmlFor="label">Nome do aparelho</label><input id="label" name="label" required maxLength={80} placeholder="Ex.: POCO — câmera da sala" />
          <label htmlFor="kind">Função</label><select id="kind" name="kind" defaultValue="camera"><option value="camera">Usar como câmera</option><option value="viewer">Usar para visualizar</option></select>
          <button className="primary-button">Cadastrar dispositivo</button>\n          <Link href="/connect" className="secondary-button" style={{ textAlign: "center" }}>Conectar como visualizador</Link>
        </form>
      </aside>
    </section>
    <section className="dash-panel roadmap-panel"><div className="section-heading"><div><h2>Próximas etapas</h2><p className="muted">O que falta para ativar a transmissão com segurança.</p></div></div>
      <div className="roadmap"><div className="roadmap-item done"><span>✓</span><div><strong>Conta e autenticação</strong><small>Cadastro e sessão protegida</small></div><em>Concluído</em></div><div className="roadmap-item done"><span>✓</span><div><strong>Cadastro de dispositivos</strong><small>Registro vinculado à sua conta</small></div><em>Concluído</em></div><div className="roadmap-item"><span>3</span><div><strong>Pareamento temporário</strong><small>QR/código com aprovação do aparelho transmissor</small></div><em>Pendente</em></div><div className="roadmap-item"><span>4</span><div><strong>Transmissão WebRTC</strong><small>Prévia local, sinalização e conexão entre celulares</small></div><em>Pendente</em></div></div>
    </section>
    <footer className="dash-footer">SecureView · A câmera só será ativada mediante permissão explícita e com indicador visível.</footer>
  </main>;
}
