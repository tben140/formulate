import { handleSubscribe, type SubscribeEnv } from "./routes/subscribe";

export { RateLimiter } from "./rate-limiter";

const worker = { fetch: handleSubscribe } satisfies ExportedHandler<SubscribeEnv>;

export { worker as default };
