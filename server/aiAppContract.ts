import { z } from 'zod'

export const AI_CONTRACT = 'jenfu.ai-app.v1' as const
export const AI_APP = 'orgmaster' as const
export class AiAppError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
export const uuid = z.string().uuid()
export const invokeSchema = z.object({ contractVersion: z.literal(AI_CONTRACT), requestId: uuid,
  operation: z.string().regex(/^[a-z][a-z0-9_.]*$/), input: z.record(z.string(), z.unknown()), operationId: uuid.optional() }).strict()
export const handoffSchema = z.object({ contractVersion: z.literal(AI_CONTRACT), appKey: z.literal(AI_APP), environment: z.string().min(1),
  connectionId: uuid, connectionGeneration:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  principal: z.object({ principalId: z.string().min(1), employeeId: z.string().min(1), identityIssuer: z.string().min(1), identitySubject: z.string().min(1) }).strict(),
  loginSource: z.enum(['portal','projed']),
  authEpoch: z.number().int().nonnegative(), authentication: z.object({ authenticatedAt: z.string().datetime(), assuranceLevel: z.enum(['aal1','aal2']), context: z.unknown() }),
  expiresAt: z.string().datetime(),
}).strict()
export type AiHandoff = z.infer<typeof handoffSchema>
export const pageSchema = z.object({ cursor: z.string().max(4096).optional(), pageSize: z.number().int().min(1).max(200).default(100) }).strict()
export const recordSchema = z.object({ id: z.string().min(1).max(200) }).strict()

export function validated<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new AiAppError(400, 'invalid_request')
  return parsed.data
}
