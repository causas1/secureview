"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function ReconnectEntry() {
  const router = useRouter();
  const [requestId, setRequestId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("secureview-last-approved-request-v1");
      if (saved && /^[0-9a-f-]{36}$/i.test(saved)) setRequestId(saved);
    } catch { /* Local storage is optional. */ }
  }, []);
  if (!requestId) return null;
  return <section className="dash-panel" style={{ maxWidth: 520, marginBottom: 16 }}>
    <div className="eyebrow">SESSÃO ANTERIOR</div>
    <h2>Voltar à transmissão</h2>
    <p className="muted">Se você saiu da página ou perdeu a conexão, tente reentrar na sessão já aprovada.</p>
    <button className="primary-button" type="button" onClick={() => router.push("/connect?request=" + encodeURIComponent(requestId))}>Reentrar na transmissão</button>
  </section>;
}
