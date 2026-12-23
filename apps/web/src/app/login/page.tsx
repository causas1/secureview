import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signIn, signUp } from "./actions";

type Props = { searchParams: Promise<{ error?: string; check_email?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect("/dashboard");

  const params = await searchParams;
  const errors: Record<string, string> = {
    invalid: "Informe um e-mail válido e uma senha com pelo menos 8 caracteres.",
    credentials: "E-mail ou senha incorretos.",
    signup: "Não foi possível criar a conta. Confira o e-mail e tente novamente.",
  };
  return <main className="auth-wrap">
    <Link href="/" className="brand"><BrandMark/> SecureView</Link>
    <section className="auth-card">
      <div className="eyebrow">ÁREA SEGURA</div>
      <h1>Acesse sua conta</h1>
      <p className="muted">Entre para gerenciar seus dispositivos e sessões privadas.</p>
      {params.check_email && <div className="notice success">Conta criada. Confira sua caixa de entrada para confirmar o e-mail antes de entrar.</div>}
      {params.error && <div className="notice error">{errors[params.error] ?? "Ocorreu um erro. Tente novamente."}</div>}
      <form className="auth-form">
        <label htmlFor="email">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" placeholder="voce@exemplo.com" required />
        <label htmlFor="password">Senha</label>
        <input id="password" name="password" type="password" autoComplete="current-password" minLength={8} placeholder="Mínimo de 8 caracteres" required />
        <button className="primary-button" formAction={signIn}>Entrar na conta</button>
        <button className="secondary-button" formAction={signUp}>Criar conta</button>
      </form>
      <p className="fine-print">Ao continuar, você concorda em usar o SecureView somente em dispositivos próprios ou com autorização explícita. A câmera só funciona após permissão visível do navegador.</p>
    </section>
    <Link href="/" className="back-link">← Voltar ao início</Link>
  </main>;
}
