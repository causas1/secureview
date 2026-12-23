import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requestCameraAccess } from "./actions";

type Props = { searchParams: Promise<{ error?: string; requested?: string }> };

export default async function ConnectPage({ searchParams }: Props) {
  const query = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <main className="dashboard-shell">
    <header className="dash-header"><Link href="/dashboard" className="brand"><span className="brand-mark">S</span> SecureView</Link><Link href="/dashboard" className="text-button">Voltar ao painel</Link></header>
    <section className="dash-welcome"><div><div className="eyebrow">APARELHO VISUALIZADOR</div><h1>Conectar a uma câmera</h1><p className="muted">Digite o código exibido no aparelho que está transmitindo.</p></div></section>
    {query.requested ? <div className="notice success">Pedido enviado. O proprietário precisa aprovar o acesso no aparelho da câmera.</div> : <section className="dash-panel" style={{ maxWidth: 520 }}>
      <h2>Inserir código</h2><form action={requestCameraAccess} className="auth-form"><label htmlFor="code">Código de seis dígitos</label><input id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required placeholder="000000"/><button className="primary-button">Solicitar acesso</button></form>
      {query.error && <div className="notice error" style={{ marginTop: 14 }}>{query.error === "code" ? "Digite um código válido de seis dígitos." : "Código inválido, expirado ou já utilizado."}</div>}
    </section>}
    <p className="dash-footer">Enviar um pedido não ativa a câmera. O proprietário precisa aprovar a solicitação.</p>
  </main>;
}
