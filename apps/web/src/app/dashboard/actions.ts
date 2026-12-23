"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function registerDevice(formData: FormData) {
  const label = String(formData.get("label") ?? "").trim().slice(0, 80);
  const kind = String(formData.get("kind") ?? "viewer");
  if (!label || !["camera", "viewer"].includes(kind)) redirect("/dashboard?error=device");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: device, error } = await supabase.from("devices").insert({
    user_id: user.id,
    label,
    platform: "web",
    user_agent_family: kind,
    last_seen_at: new Date().toISOString(),
  }).select("id").single();
  if (error || !device) redirect("/dashboard?error=save");
  if (kind === "camera") {
    const { error: cameraError } = await supabase.from("cameras").insert({
      owner_id: user.id,
      device_id: device.id,
      name: label,
      status: "offline",
    });
    if (cameraError) redirect("/dashboard?error=camera");
  }
  revalidatePath("/dashboard");
  redirect("/dashboard?added=1");
}
