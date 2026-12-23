"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requestCameraAccess(formData: FormData) {
  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) redirect("/connect?error=code");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const codeHash = createHash("sha256").update(code).digest("hex");
  const { data: requestId, error } = await supabase.rpc("request_camera_access", { p_code_hash: codeHash });
  if (error || !requestId) redirect("/connect?error=expired");
  redirect(`/connect?request=${requestId}`);
}
