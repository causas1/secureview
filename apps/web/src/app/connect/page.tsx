import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requestCameraAccess } from "./actions";
import SessionPeer from "@/components/SessionPeer";
import PairingWaiter from "@/components/PairingWaiter";
import ReconnectEntry from "@/components/ReconnectEntry";

type Props = { searchParams: Promise<{ error?: string; request?: string }> };

export default async function ConnectPage({ searchParams }: Props) {
  const query = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let pairing: { session_id: string; camera_id: string; owner_id: string; requester_id: string; request_status: string; session_expires_at: string } | null = null;
  if (query.request && /^[0-9a-f-]{36}$/i.test(query.request)) {
    const { data } = await supabase.rpc("get_pairing_request_status", { p_request_id: query.request });
    pairing = data?.[0] ?? null;
  }

  const sessionActive = !!pairing && new Date(pairing.session_expires_at).getTime() > Date.now();

  return <main className="dashboard-shell">
    <header className="dash-header"><Link href="/dashboard" className="brand"><BrandMark/> SecureView</Link><Link href="/dashboard" className="text-button">Voltar ao painel</Link></header>
    <section className="dash-welcome"><div><div className="eyebrow">APARELHO VISUALIZADOR</div><h1>Conectar a uma câmera</h1><p className="muted">Digite o código exibido no aparelho transmissor.</p></div></section>
    {!query.request ? <><ReconnectEntry/><section className="dash-panel" style={{ maxWidth: 520 }}>
      <h2>Inserir código</h2><form action={requestCameraAccess} className="auth-form"><label htmlFor="code">Código de quatro dígitos</label><input id="code" name="code" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} required placeholder="0000"/><button className="primary-button">Solicitar acesso</button></form>
      {query.error && <div className="notice error" style={{ marginTop: 14 }}>Código inválido, expirado ou já utilizado.</div>}
    </section></> : pairing?.request_status === "approved" && pairing.requester_id === user.id && sessionActive ? <SessionPeer sessionId={pairing.session_id} peerId={pairing.owner_id} userId={user.id} role="viewer" requestId={query.request}/> :
      pairing?.request_status === "pending" ? <PairingWaiter requestId={query.request!} /> :
      <section className="dash-panel" style={{ maxWidth: 520 }}><div className="notice error">A sessão anterior não está mais disponível. Peça um novo código ao aparelho transmissor e insira abaixo.</div><h2>Entrar com outro código</h2><form action={requestCameraAccess} className="auth-form"><label htmlFor="code-again">Código de quatro dígitos</label><input id="code-again" name="code" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} required placeholder="0000"/><button className="primary-button">Solicitar acesso</button></form></section>}
    <p className="dash-footer">O vídeo só será exibido após a aprovação do proprietário e o início da conexão neste aparelho.</p>
  </main>;
}
