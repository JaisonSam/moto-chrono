-- Restrict trigger-only SECURITY DEFINER function so it cannot be invoked via REST RPC.
revoke all on function public.handle_new_user() from public, anon, authenticated;
