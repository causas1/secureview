import Link from "next/link";
import { Camera, ShieldCheck, RadioTower, Smartphone, LockKeyhole, ArrowUpRight, CheckCircle2 } from "lucide-react";

const features = [
  { icon: ShieldCheck, title: "Acesso aprovado por você", text: "O aparelho que transmite precisa aprovar cada novo visualizador. Nenhuma conexão silenciosa." },
  { icon: LockKeyhole, title: "Sessões temporárias", text: "Pareamento com validade limitada, possibilidade de revogar acessos e encerrar sessões." },
  { icon: RadioTower, title: "Transmissão em tempo real", text: "Conexão entre aparelhos planejada com WebRTC e sinalização autenticada." },
];

export default function Home() {
  return <main>
    <header className="shell home-header"><Link href="/" className="brand"><span className="brand-mark"><Camera size={19}/></span> SecureView</Link><nav><a href="#recursos">Recursos</a><a href="#como-funciona">Como funciona</a><Link href="/login" className="nav-login">Entrar <ArrowUpRight size={15}/></Link></nav></header>
    <section className="shell home-hero">
      <div className="hero-copy"><div className="eyebrow"><span className="live-dot"/> MONITORAMENTO PRIVADO ENTRE SEUS DISPOSITIVOS</div><h1>Veja o que importa.<br/><span>Com você no controle.</span></h1><p>Uma central para conectar seus próprios aparelhos, com autorização explícita, sessões controladas e privacidade desde o início.</p><div className="hero-actions"><Link href="/login" className="primary-button hero-cta">Acessar minha central <ArrowUpRight size={17}/></Link><a href="#como-funciona" className="secondary-button">Entender como funciona</a></div><div className="trust-line"><CheckCircle2 size={16}/> Sem captura oculta. Sem acesso sem aprovação.</div></div>
      <div className="preview-card"><div className="preview-top"><div><span className="preview-kicker">PAINEL SECUREVIEW</span><strong>Visão geral</strong></div><span className="preview-state">AMBIENTE INICIAL</span></div><div className="camera-preview"><div className="camera-placeholder"><div className="camera-symbol"><Camera size={27}/></div><strong>Nenhuma câmera conectada</strong><span>Cadastre um dispositivo na sua central</span></div><div className="preview-overlay">PRÉVIA DE CÂMERA</div></div><div className="preview-stats"><div><span>Dispositivos</span><strong>—</strong></div><div><span>Sessões ativas</span><strong>—</strong></div><div><span>Segurança</span><strong className="safe-text">Protegida</strong></div></div></div>
    </section>
    <section id="recursos" className="shell feature-section"><div className="section-intro"><div className="eyebrow">FEITO COM PRIVACIDADE EM MENTE</div><h2>Controle em cada etapa.</h2><p>O acesso à câmera nunca deve acontecer sem transparência e consentimento.</p></div><div className="feature-grid">{features.map(({icon:Icon,title,text})=><article className="feature-card" key={title}><div className="feature-icon"><Icon size={22}/></div><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <section id="como-funciona" className="shell how-section"><div><div className="eyebrow">FLUXO DE CONEXÃO</div><h2>Dois aparelhos.<br/><span>Uma conexão autorizada.</span></h2><p className="muted">Cadastre o celular que será a câmera, faça o pareamento com o aparelho visualizador e aprove a solicitação diretamente no dispositivo transmissor.</p><Link href="/login" className="inline-link">Abrir minha central <ArrowUpRight size={16}/></Link></div><div className="steps"><div><span>01</span><section><strong>Cadastre os aparelhos</strong><p>Identifique o celular transmissor e o visualizador.</p></section></div><div><span>02</span><section><strong>Faça o pareamento</strong><p>Use um código temporário ou QR para iniciar o pedido.</p></section></div><div><span>03</span><section><strong>Aprove e conecte</strong><p>A câmera só inicia após permissão e aprovação visíveis.</p></section></div></div></section>
    <footer className="shell home-footer"><Link href="/" className="brand"><span className="brand-mark">S</span> SecureView</Link><span>Projeto em desenvolvimento · A privacidade começa pela autorização.</span><Link href="/login">Acessar conta</Link></footer>
  </main>;
}
