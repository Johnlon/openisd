import {z} from 'zod';

const bridgeProjectionResult = z.object({
  openisd: z.string().nullable(),
  wdr: z.string().nullable(),
  errors: z.array(z.object({level: z.string(), field: z.string(), message: z.string()})),
});

export function parseBridgeProjectionResult(text: string) {
  return bridgeProjectionResult.parse(JSON.parse(text));
}
