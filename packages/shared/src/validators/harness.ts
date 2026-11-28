import { z } from "zod";
import {
  HARNESS_EDIT_STATUSES,
  HARNESS_EVAL_METRICS,
} from "../types/harness.js";

const identifierListSchema = z.array(z.string().trim().min(1)).max(100).optional().default([]);

export const harnessEvidenceSchema = z.object({
  runIds: identifierListSchema,
  issueIds: identifierListSchema,
  artifactIds: identifierListSchema,
  notes: z.array(z.string().trim().min(1).max(2000)).max(50).optional().default([]),
});

export const snapshotHarnessVersionSchema = z.object({
  agentId: z.string().uuid(),
  name: z.string().trim().min(1).max(200).optional(),
  model: z.string().trim().max(200).optional().nullable(),
});

export const createHarnessVersionSchema = z.object({
  parentVersionId: z.string().uuid(),
  name: z.string().trim().min(1).max(200).optional(),
  model: z.string().trim().max(200).optional().nullable(),
  config: z.record(z.string(), z.unknown()),
});

export const proposeHarnessEditSchema = z.object({
  candidateVersionId: z.string().uuid(),
  baselineVersionId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(1).max(300),
  rootCause: z.string().trim().min(1).max(8000),
  rationale: z.string().trim().min(1).max(8000),
  predictedOutcome: z.string().trim().min(1).max(8000),
  model: z.string().trim().max(200).optional().nullable(),
  taskContext: z.string().trim().max(8000).optional().nullable(),
  evidence: harnessEvidenceSchema.optional(),
});

export const harnessEditDecisionSchema = z.object({
  note: z.string().trim().max(4000).optional().nullable(),
});

export const harnessEvalTaskSchema = z.object({
  id: z.string().trim().min(1).max(120),
  name: z.string().trim().max(200).optional(),
  prompt: z.string().trim().min(1).max(12000),
  weight: z.number().positive().max(100).optional(),
});

export const createHarnessEvalSuiteSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  metric: z.enum(HARNESS_EVAL_METRICS).default("pass_rate"),
  heldOut: z.boolean().optional().default(true),
  tasks: z.array(harnessEvalTaskSchema).min(1).max(200),
  baselineScore: z.number().min(0).max(1).optional().nullable(),
});

export const recordHarnessEvaluationSchema = z.object({
  suiteId: z.string().uuid(),
  model: z.string().trim().max(200).optional().nullable(),
  results: z
    .array(
      z.object({
        taskId: z.string().trim().min(1).max(120),
        passed: z.boolean().optional(),
        score: z.number().min(0).max(1).optional(),
        notes: z.string().trim().max(2000).optional(),
      }),
    )
    .min(1)
    .max(200),
  summary: z.string().trim().max(4000).optional().nullable(),
});

export const listHarnessEditsQuerySchema = z.object({
  status: z.enum(HARNESS_EDIT_STATUSES).optional(),
  harnessKey: z.string().trim().min(1).max(300).optional(),
});

export const listHarnessVersionsQuerySchema = z.object({
  agentId: z.string().uuid().optional(),
  harnessKey: z.string().trim().min(1).max(300).optional(),
});

export type HarnessEvidenceInput = z.infer<typeof harnessEvidenceSchema>;
export type SnapshotHarnessVersion = z.infer<typeof snapshotHarnessVersionSchema>;
export type CreateHarnessVersion = z.infer<typeof createHarnessVersionSchema>;
export type ProposeHarnessEdit = z.infer<typeof proposeHarnessEditSchema>;
export type HarnessEditDecision = z.infer<typeof harnessEditDecisionSchema>;
export type CreateHarnessEvalSuite = z.infer<typeof createHarnessEvalSuiteSchema>;
export type RecordHarnessEvaluation = z.infer<typeof recordHarnessEvaluationSchema>;
export type ListHarnessEditsQuery = z.infer<typeof listHarnessEditsQuerySchema>;
export type ListHarnessVersionsQuery = z.infer<typeof listHarnessVersionsQuerySchema>;
