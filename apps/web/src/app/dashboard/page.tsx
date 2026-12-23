import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { registerDevice } from "./actions";
import { signOut } from "../login/actions";
import { ArrowUpRight, Camera, Monitor, Plus, ShieldCheck, Smartphone, Wifi } from "lucide-react";

type Props = { searchParams: Promise<{ added?: string; error?: string }> };

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 48 48" role="img">
      <defs><linearGradient id="sv-logo-gradient" x1="8" y1="5" x2="40" y2="44" gradientUnits="userSpaceOnUse"><stop stopColor="#D5FF9B"/><stop offset=".52" stopColor="#9CF15C"/><stop offset="1" stopColor="#58C83D"/></linearGradient></defs>
      <path d="M35.8 10.2c-3.1-3-7.2-4.5-12.1-4.5-8.2 0-14 4.6-14 11.1 0 5.5 3.9 8.4 11.8 10.3l5.1 1.2c3.1.8 4.5 1.7 4.5 3.4 0 2-2.2 3.3-5.8 3.3-4.2 0-7.9-1.7-11.2-4.8l-5.2 6.1c4 4 9.6 6.2 16.1 6.2 9.2 0 15.1-4.6 15.1-11.7 0-5.5-3.5-8.5-11.3-10.4l-5.6-1.4c-3.2-.8-4.6-1.6-4.6-3.2 0-1.8 2-2.9 5.2-2.9 3.6 0 6.8 1.2 9.8 3.6l2.2-6.3Z" fill="url(#sv-logo-gradient)"/>
      <path d="M12.4 10.2 8.9 16c-.5.9-.7 1.9-.4 2.9.8 2.7 3.5 4.7 8.1 6.2l8.1 2.4c3.1.9 4.4 1.8 4.4 3.5 0 1.1-.7 2-1.9 2.6 3.1-.3 5.5-1.8 6.4-4.1 1.1-2.9-.7-5.3-5.3-6.8l-9.7-3.1c-3.3-1.1-4.8-2.1-4.8-3.9 0-2 1.8-3.6 4.7-4.3-2.2-.6-4.3-.9-6.1-1.2Z" fill="#E5FFBF" opacity=".32"/>
    </svg>
  </span>;
}

export default async function DashboardPage({ searchParams }: Props) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: devices }, { data: cameras }] = await Promise.all([
    supabase.from("devices").select("id,label,platform,user_agent_family,last_seen_at,created_at").is("revoked_at", null).order("created_at", { ascending: false }),
    supabase.from("cameras").select("id,name,status,created_at").order("created_at", { ascending: false }),
  ]);
  const deviceCount = devices?.length ?? 0;
  const cameraCount = cameras?.length ?? 0;
  return <main className="dashboard-shell">
    <header className="dash-header">
      <Link href="/" className="brand"><BrandMark/><span>Secure<span className="brand-light">View</span></span></Link>
      <div className="header-right"><span className="user-email">{user.email}</span><form action={signOut}><button className="text-button">Sair</button></form></div>
    </header>

    <section className="dash-welcome">
      <div><div className="eyebrow">WORKSPACE <span className="welcome-separator">/</span> VISÃO GERAL</div><h1>Seu espaço de monitoramento</h1><p className="muted">Gerencie seus dispositivos e conexões em um só lugar.</p></div>
      <span className="status-pill"><i/> Conta protegida</span>
    </section>

    {params.added && <div className="notice success">Dispositivo cadastrado com sucesso.</div>}
    {params.error && <div className="notice error">Não foi possível salvar. Atualize a página e tente novamente.</div>}

    <section className="stat-grid" aria-label="Resumo da conta">
      <article className="stat-card"><span><Smartphone size={15}/> DISPOSITIVOS</span><strong>{deviceCount.toString().padStart(2,"0")}</strong><small>Vinculados à conta</small></article>
      <article className="stat-card"><span><Camera size={15}/> CÂMERAS</span><strong>{cameraCount.toString().padStart(2,"0")}</strong><small>Registradas</small></article>
      <article className="stat-card"><span><Wifi size={15}/> AO VIVO</span><strong>—</strong><small>Confira dentro da sessão</small></article>
    </section>

    <section className="workspace-grid">
      <div className="dash-panel devices-panel">
        <div className="section-heading"><div><div className="panel-kicker">SEUS EQUIPAMENTOS</div><h2>Dispositivos cadastrados</h2><p className="muted">Aparelhos vinculados e autorizados nesta conta.</p></div><span className="count-chip">{deviceCount} {deviceCount === 1 ? "aparelho" : "aparelhos"}</span></div>
        {!devices?.length ? <div className="empty-state"><div className="empty-icon"><Smartphone size={23}/></div><strong>Sua central ainda está vazia</strong><p className="muted">Adicione o primeiro aparelho para começar a configurar seu ambiente.</p></div> :
          <div className="device-list">{devices.map((device) => <div className="device-row" key={device.id}><div className="device-icon">{device.user_agent_family === "camera" ? <Camera size={19}/> : <Monitor size={19}/>}</div><div className="device-info"><strong>{device.label}</strong><small>{device.user_agent_family === "camera" ? "Dispositivo de câmera" : "Dispositivo visualizador"} <span>·</span> Navegador</small></div><span className="offline-pill"><i/> Cadastrado</span></div>)}</div>}
      </div>

      <aside className="dash-panel setup-panel">
        <div className="setup-topline"><span className="setup-icon"><Plus size={18}/></span><span className="panel-kicker">CONFIGURAÇÃO</span></div>
        <h2>Adicionar dispositivo</h2><p className="muted">Registre um aparelho e escolha como ele será utilizado. A câmera só será ativada com sua permissão.</p>
        <form action={registerDevice} className="auth-form">
          <label htmlFor="label">Nome do dispositivo</label><input id="label" name="label" required maxLength={80} placeholder="Ex.: POCO — câmera da sala" />
          <label htmlFor="kind">Utilizar este aparelho como</label><select id="kind" name="kind" defaultValue="camera"><option value="camera">Câmera</option><option value="viewer">Visualizador</option></select>
          <button className="primary-button">Cadastrar dispositivo <ArrowUpRight size={16}/></button>
          <Link href="/connect" className="secondary-button setup-secondary">Conectar como visualizador <ArrowUpRight size={15}/></Link>
        </form>
        <div className="privacy-note"><ShieldCheck size={16}/><span>Cadastro protegido. Nenhuma transmissão começa automaticamente.</span></div>
      </aside>
    </section>

    {cameras?.length ? <section className="dash-panel camera-management"><div className="section-heading"><div><div className="panel-kicker">GERENCIAMENTO</div><h2>Controles das câmeras</h2></div></div><div className="device-list">{cameras.map((camera) => <div className="device-row" key={camera.id}><div className="device-icon"><Camera size={19}/></div><div className="device-info"><strong>{camera.name}</strong><small>Prévia local e solicitações de acesso</small></div><Link className="inline-link" href={`/camera/${camera.id}`}>Abrir câmera <ArrowUpRight size={14}/></Link></div>)}</div></section> : null}

    <section className="dash-panel roadmap-panel"><div className="section-heading"><div><div className="panel-kicker">STATUS DO PROJETO</div><h2>Etapas de configuração</h2><p className="muted">Recursos implementados. A confirmação final depende do teste entre os dois celulares.</p></div></div>
      <div className="roadmap"><div className="roadmap-item done"><span>✓</span><div><strong>Conta e autenticação</strong><small>Cadastro e sessão protegida</small></div><em>Concluído</em></div><div className="roadmap-item done"><span>✓</span><div><strong>Cadastro de dispositivos</strong><small>Registro vinculado à sua conta</small></div><em>Concluído</em></div><div className="roadmap-item done"><span>✓</span><div><strong>Pareamento temporário</strong><small>Código com aprovação do aparelho transmissor</small></div><em>Implementado · testar</em></div><div className="roadmap-item done"><span>✓</span><div><strong>Transmissão WebRTC</strong><small>Vídeo, áudio e alertas entre celulares</small></div><em>Implementado · testar</em></div></div>
    </section>
    <section className="dash-panel roadmap-panel"><div className="section-heading"><div><div className="panel-kicker">ANTES DE DEIXAR A CÂMERA NO LOCAL</div><h2>Checklist de demonstração</h2><p className="muted">Faça esta verificação no POCO e no iPhone antes de apresentar.</p></div></div><div className="roadmap"><div className="roadmap-item"><span>01</span><div><strong>Energia e rede</strong><small>Deixe o aparelho-câmera carregando e conectado a uma rede estável.</small></div></div><div className="roadmap-item"><span>02</span><div><strong>Permissões</strong><small>Autorize câmera e microfone ao iniciar, com a tela visível.</small></div></div><div className="roadmap-item"><span>03</span><div><strong>Áudio e alertas</strong><small>No iPhone, toque em Conectar e em Ativar áudio se o navegador pedir.</small></div></div><div className="roadmap-item"><span>04</span><div><strong>Teste presencial</strong><small>Peça à sua mãe para participar do teste e confirme imagem e alertas juntos.</small></div></div></div></section><footer className="dash-footer"><BrandMark/> <span>SecureView</span><span className="footer-note">Privacidade e controle em cada conexão.</span></footer>
  </main>;
}
