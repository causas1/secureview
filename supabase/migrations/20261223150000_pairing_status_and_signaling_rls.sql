create or replace function public.get_pairing_request_status(p_request_id uuid)
returns table (session_id uuid, camera_id uuid, owner_id uuid, requester_id uuid, request_status public.pairing_request_status, session_expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  return query
  select pr.session_id, s.camera_id, s.owner_id, pr.requester_id, pr.status, s.expires_at
  from public.pairing_requests pr join public.camera_sessions s on s.id = pr.session_id
  where pr.id = p_request_id and (pr.requester_id = auth.uid() or s.owner_id = auth.uid()) and s.expires_at > now();
end;
$$;
revoke all on function public.get_pairing_request_status(uuid) from public;
grant execute on function public.get_pairing_request_status(uuid) to authenticated;

drop policy if exists "signals visible to participants" on public.signaling_messages;
create policy "signals visible to participants" on public.signaling_messages for select to authenticated
using (
  (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()))
  and exists (select 1 from public.session_participants p
    where p.session_id = signaling_messages.session_id
      and p.user_id = (select auth.uid()) and p.revoked_at is null)
);
