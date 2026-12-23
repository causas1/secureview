"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function PairingWaiter({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState("Aguardando aprovação no aparelho-câmera…");
  useEffect(() => {
    const supabase = createClient();
    let active = true;
    const check = async () => {
      const { data, error } = await supabase.rpc("get_pairing_request_status", { p_request_id: requestId });
      if (!active || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      const value = row?.request_status;
      if (value === "approved") {
        setStatus("Acesso aprovado. Abrindo conexão…");
        router.refresh();
      } else if (value === "rejected" || value === "expired") {
        setStatus("Solicitação recusada ou expirada. Gere um novo código.");
        router.refresh();
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 1800);
    return () => { active = false; window.clearInterval(timer); };
  }, [requestId, router]);
  return <div className="notice success" role="status">{status}</div>;
}
