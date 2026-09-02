import { z } from "zod";

const targetSchema = z
  .object({
    role: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    label: z.string().min(1).optional(),
    text: z.string().min(1).optional(),
    testId: z.string().min(1).optional(),
  })
  .refine((value) => Object.values(value).some(Boolean), {
    message: "target 至少需要 role/name、label、text 或 testId 中的一项",
  });

const strategySchema = z.enum(["semantic", "semantic_then_vision"]);

const commonStepSchema = z.object({
  id: z.string().min(1),
  strategy: strategySchema.optional(),
});

const navigateStepSchema = commonStepSchema.extend({
  action: z.literal("navigate"),
  path: z.string().startsWith("/"),
});

const clickStepSchema = commonStepSchema.extend({
  action: z.literal("click"),
  target: targetSchema,
});

const fillStepSchema = commonStepSchema.extend({
  action: z.literal("fill"),
  target: targetSchema,
  value: z.string(),
});

const expectVisibleStepSchema = commonStepSchema.extend({
  action: z.literal("expect_visible"),
  target: targetSchema,
});

const screenshotStepSchema = commonStepSchema.extend({
  action: z.literal("screenshot"),
  name: z.string().min(1),
});

export const testCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]*$/, "id 只能包含小写字母、数字、点和连字符"),
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string().min(1)).min(1),
  environment: z.string().min(1),
  variables: z.record(z.string(), z.string()).default({}),
  steps: z
    .array(z.discriminatedUnion("action", [navigateStepSchema, clickStepSchema, fillStepSchema, expectVisibleStepSchema, screenshotStepSchema]))
    .min(1),
});

export type TestCase = z.infer<typeof testCaseSchema>;
export type TestStep = TestCase["steps"][number];
export type Target = z.infer<typeof targetSchema>;
export type Strategy = z.infer<typeof strategySchema>;
