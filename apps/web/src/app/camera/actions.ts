"use server";

import { createHash, randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createPairingSession(formData: FormData) {
  const cameraId = String(formData.get("camera_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(cameraId)) redirect("/dashboard?error=camera");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: sessionId, error: sessionError } = await supabase.rpc("create_camera_session", { p_camera_id: cameraId });
  if (sessionError || !sessionId) redirect(`/camera/${cameraId}?error=session`);

  const code = String(randomInt(100000, 1000000));
  const codeHash = createHash("sha256").update(code).digest("hex");
  const { error: codeError } = await supabase.rpc("create_pairing_code", {
    p_session_id: sessionId,
    p_code_hash: codeHash,
  });
  if (codeError) redirect(`/camera/${cameraId}?error=code`);

  redirect(`/camera/${cameraId}?session=${sessionId}&code=${code}`);
}

export async function reviewPairingRequest(formData: FormData) {
  const requestId = String(formData.get("request_id") ?? "");
  const cameraId = String(formData.get("camera_id") ?? "");
  const sessionId = String(formData.get("session_id") ?? "");
  const approve = String(formData.get("decision") ?? "") === "approve";
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || !/^[0-9a-f-]{36}$/i.test(cameraId) || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
    redirect("/dashboard?error=request");
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase.rpc("review_pairing_request", {
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) redirect(`/camera/${cameraId}?error=review`);
  revalidatePath(`/camera/${cameraId}`);
  redirect(`/camera/${cameraId}?session=${sessionId}&reviewed=1`);
}
