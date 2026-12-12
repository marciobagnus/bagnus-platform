import { createWhatsAppWebhookHandlers } from "./handlers.ts";
import { collectIntakeEvents, intakeConfiguration } from "../../../../modules/intake-assistant/infrastructure/intake-configuration.ts";
import type { IntakeStore } from "../../../../modules/intake-assistant/application/intake-processing.ts";

export type IntakeConfiguration = NonNullable<ReturnType<typeof intakeConfiguration>>;
export function createIntakeWebhookHandlers(deps: {
  env: () => NodeJS.ProcessEnv;
  open: (config: IntakeConfiguration) => Promise<IntakeStore>;
  enqueue: (work: () => Promise<void>) => void;
  run: (config: IntakeConfiguration, store: IntakeStore) => Promise<void>;
  now?: () => Date;
}) {
  return createWhatsAppWebhookHandlers({ env: deps.env, configure: intakeConfiguration,
    receive: async (payload, config) => {
      const now = (deps.now ?? (() => new Date()))();
      const events = collectIntakeEvents(payload, config, now);
      if (!events.length) return; // Delivery statuses don't need PostgreSQL.
      const store = await deps.open(config);
      await store.receive(events, now); // Durable, authenticated WHOLE batch before ACK.
      deps.enqueue(() => deps.run(config, store));
    },
  });
}
