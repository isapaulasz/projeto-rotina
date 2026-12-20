/**
 * Worker Cloudflare (fase 7).
 *
 * fetch     → API em /api, health em /health, webhook em /bot/<segredo> e
 *             assets do PWA (configurados no wrangler.toml).
 * scheduled → Cron Trigger por minuto chamando verificarVencidas() do core.
 */
import { type EnvWorker, criarAmbiente, rodarCiclo } from "./ambiente.js";

export default {
  async fetch(request: Request, env: EnvWorker): Promise<Response> {
    const ambiente = await criarAmbiente(env);
    return ambiente.app.fetch(request, env);
  },
  async scheduled(
    _controller: ScheduledController,
    env: EnvWorker,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(rodarCiclo(env));
  },
};
