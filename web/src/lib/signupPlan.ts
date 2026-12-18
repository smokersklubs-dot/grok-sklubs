/** Read the offer before any sign-up method can run. The server validates availability and invitations. */
export function signupOffer(search: string) {
  const params = new URLSearchParams(search);
  const planInvite = params.get("plan_invite") || undefined;
  const wanted = params.get("plan") ?? "";
  const plan = !planInvite && /^[a-z0-9][a-z0-9-]{1,39}$/.test(wanted) ? wanted : undefined;
  return { planInvite, plan, acceptTerms: false };
}
