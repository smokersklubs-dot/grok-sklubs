import { useStore } from "../store";

/**
 * Prod audit P9: some hints are for whoever runs the server (MAIL_DOMAIN in .env, METRICS_TOKEN, Agent Reach's channel
 * list). On a hosted server they are shown to its operators only, never to customers; a self-hosted server's owner runs
 * it, so they stay there.
 */
export function operatorHints(): boolean {
  const hosted = useStore.getState().hosted;
  return !hosted || hosted.operator;
}
