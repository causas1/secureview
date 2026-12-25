import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { registerDevice } from "./actions";
import { signOut } from "../login/actions";
import BrandMark from "@/components/BrandMark";
import {
  ArrowUpRight, Camera, CircleHelp, LayoutDashboard, MonitorSmartphone,
  Plus, ShieldCheck, Smartphone, Wifi,
} from "lucide-react";
import styles from "./dashboard.module.css";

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

  const deviceCount = devices?.length ?? 0;
  const cameraCount = cameras?.length ?? 0;

  return (
    <main className={styles.app}>
      <aside className={styles.sidebar}>
        <Link href="/" className={styles.brand}><BrandMark /><span>Secure<span>View</span></span></Link>
        <div className={styles.workspaceLabel}>WORKSPACE</div>
        <nav className={styles.navigation} aria-label="Navegação principal">
          <a className={styles.navActive} href="#overview"><LayoutDashboard size={17} /> Visão geral</a>
          <a href="#cameras"><Camera size={17} /> Câmeras <span>{cameraCount}</span></a>
          <a href="#devices"><MonitorSmartphone size={17} /> Dispositivos <span>{deviceCount}</span></a>
        </nav>
        <div className={styles.sidebarBottom}>
          <div className={styles.privacyCard}><ShieldCheck size={18} /><div><strong>Privacidade ativa</strong><small>Conexões autorizadas por você.</small></div></div>
          <a className={styles.helpLink} href="mailto:suporte@secureview.app"><CircleHelp size={16} /> Ajuda e suporte</a>
          <div className={styles.sidebarCredit}>SECUREVIEW <span>BY DAVI</span></div>
        </div>
      </aside>

      <section className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.breadcrumb}>Workspace <span>/</span> <strong>Visão geral</strong></div>
          <div className={styles.topActions}>
            <div className={styles.account}><span className={styles.accountDot} /> {user.email}</div>
            <form action={signOut}><button className={styles.logout}>Sair</button></form>
          </div>
        </header>

        <div className={styles.content} id="overview">
          <section className={styles.hero}>
            <div><div className={styles.eyebrow}><span /> CENTRAL DE MONITORAMENTO</div><h1>Bom ter você de volta.</h1><p>Visualize seus equipamentos e gerencie suas conexões em um só lugar.</p></div>
            <Link href="/connect" className={styles.heroAction}><Plus size={17} /> Conectar dispositivo <ArrowUpRight size={15} /></Link>
          </section>

          {params.added && <div className={styles.success}>Dispositivo cadastrado com sucesso.</div>}
          {params.error && <div className={styles.error}>Não foi possível salvar. Confira os dados e tente novamente.</div>}

          <section className={styles.stats} aria-label="Resumo do workspace">
            <article className={styles.statCard}><div className={styles.statIcon}><Smartphone size={18} /></div><div><small>DISPOSITIVOS</small><strong>{deviceCount.toString().padStart(2, "0")}</strong><span>Vinculados à conta</span></div><div className={styles.statAccent} /></article>
            <article className={styles.statCard}><div className={styles.statIcon}><Camera size={18} /></div><div><small>CÂMERAS</small><strong>{cameraCount.toString().padStart(2, "0")}</strong><span>Registradas no workspace</span></div><div className={styles.statAccent} /></article>
            <article className={styles.statCard}><div className={styles.statIcon}><Wifi size={18} /></div><div><small>TRANSMISSÃO</small><strong className={styles.statusText}>Sob demanda</strong><span>Inicie pela página da câmera</span></div><div className={styles.statAccent} /></article>
          </section>

          <section className={`${styles.section} ${styles.cameraSection}`} id="cameras">
            <div className={styles.sectionHeader}><div><div className={styles.sectionEyebrow}>MONITORAMENTO</div><h2>Suas câmeras</h2><p>Acesse uma câmera para visualizar a transmissão e os controles.</p></div><span className={styles.counter}>{cameraCount} {cameraCount === 1 ? "câmera" : "câmeras"}</span></div>
            {!cameras?.length ? (
              <div className={styles.emptyCameras}><div className={styles.emptyIcon}><Camera size={23} /></div><div><strong>Nenhuma câmera cadastrada</strong><p>Cadastre um dispositivo como câmera para começar a montar seu ambiente.</p></div><Link href="#add-device">Adicionar câmera <ArrowUpRight size={14} /></Link></div>
            ) : (
              <div className={styles.cameraGrid}>{cameras.map((camera) => (
                <Link href={`/camera/${camera.id}`} className={styles.cameraCard} key={camera.id}>
                  <div className={styles.cameraVisual}><div className={styles.cameraVisualGrid} /><div className={styles.cameraPlaceholder}><Camera size={25} /><span>PRÉ-VISUALIZAÇÃO</span></div><span className={styles.cameraTag}>SECUREVIEW</span></div>
                  <div className={styles.cameraMeta}><div><strong>{camera.name}</strong><small>Dispositivo de monitoramento</small></div><span className={styles.openCamera}>Abrir <ArrowUpRight size={14} /></span></div>
                </Link>
              ))}</div>
            )}
          </section>

          <section className={styles.lowerGrid}>
            <div className={styles.section} id="devices">
              <div className={styles.sectionHeader}><div><div className={styles.sectionEyebrow}>EQUIPAMENTOS</div><h2>Dispositivos vinculados</h2><p>Aparelhos associados à sua conta.</p></div></div>
              {!devices?.length ? <div className={styles.emptyDevices}>Nenhum dispositivo vinculado até agora.</div> : <div className={styles.deviceList}>{devices.map((device) => (
                <div className={styles.deviceRow} key={device.id}><div className={styles.deviceIcon}>{device.user_agent_family === "camera" ? <Camera size={18} /> : <MonitorSmartphone size={18} />}</div><div className={styles.deviceInfo}><strong>{device.label}</strong><small>{device.user_agent_family === "camera" ? "Câmera" : "Visualizador"} · Navegador</small></div><span className={styles.registered}>VINCULADO</span></div>
              ))}</div>}
            </div>

            <aside className={styles.addPanel} id="add-device">
              <div className={styles.addIcon}><Plus size={19} /></div><div className={styles.sectionEyebrow}>EXPANDA SEU AMBIENTE</div><h2>Adicionar dispositivo</h2><p>Cadastre um aparelho e defina como ele será utilizado. A câmera só é ativada quando você autoriza.</p>
              <form action={registerDevice} className={styles.form}>
                <label htmlFor="label">Nome do dispositivo</label><input id="label" name="label" required maxLength={80} placeholder="Ex.: Câmera da sala" />
                <label htmlFor="kind">Função do aparelho</label><select id="kind" name="kind" defaultValue="camera"><option value="camera">Câmera</option><option value="viewer">Visualizador</option></select>
                <button type="submit">Cadastrar dispositivo <ArrowUpRight size={15} /></button>
              </form>
              <Link href="/connect" className={styles.connectLink}>Já tem um código? Conectar como visualizador <ArrowUpRight size={14} /></Link>
              <div className={styles.secureNote}><ShieldCheck size={15} /> Nenhuma transmissão começa automaticamente.</div>
            </aside>
          </section>

          <footer className={styles.footer}><span>SecureView <b>by: davi</b></span><span>Monitoramento privado. Você no controle.</span></footer>
        </div>
      </section>
    </main>
  );
}
