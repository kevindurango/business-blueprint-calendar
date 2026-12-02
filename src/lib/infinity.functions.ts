import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  title: z.string().min(1).max(200),
  type: z.string().min(1).max(120),
  speaker: z.string().max(200).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(2000).optional(),
  url: z.string().url().optional(),
});

/** Push a newly created calendar event to the Start Infinity board. */
export const createInfinityEventFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data }) => {
    const { createInfinityEvent } = await import("@/lib/infinity.server");
    try {
      return { ok: true as const, ...(await createInfinityEvent(data)) };
    } catch (error) {
      console.error("[infinity] sync failed", error);
      return { ok: false as const, error: (error as Error).message };
    }
  });
