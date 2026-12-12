import { processIntakeOnce, type IntakeStore } from "../application/intake-processing.ts";
import { intakeConfiguration, processingFailure } from "./intake-configuration.ts";
import { GroqPocClient, MetaPocClient } from "./poc-providers.ts";

type Config = NonNullable<ReturnType<typeof intakeConfiguration>>;
function stillEnabled(config: Config) {
  try {
    const current = intakeConfiguration(process.env);
    return current !== null && current.userId === config.userId && current.WHATSAPP_TEST_RECIPIENT === config.WHATSAPP_TEST_RECIPIENT;
  } catch { return false; }
}
export async function openIntakeStore(config: Config): Promise<IntakeStore> {
  // Importing a disabled webhook never constructs a database client.
  const [{ prisma }, { PrismaIntakeStore }] = await Promise.all([
    import("../../../lib/prisma.ts"), import("./prisma-intake-store.ts"),
  ]);
  return new PrismaIntakeStore(prisma, config.userId, () => stillEnabled(config));
}
export async function runIntake(config: Config, store: IntakeStore) {
  const meta = new MetaPocClient(config.meta), groq = new GroqPocClient(config.groq);
  await processIntakeOnce({ store, enabled: () => stillEnabled(config), classify: processingFailure,
    providers: {
      transcribe: async (mediaId) => (await groq.transcribe(await meta.downloadAudio(mediaId))).text,
      extract: async (text) => (await groq.extract(text)).value,
      send: async (body, lastInboundAt) => meta.sendPreview(body, config.WHATSAPP_TEST_RECIPIENT, lastInboundAt),
    },
  });
}
