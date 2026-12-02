import { z } from "zod";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, "Choose a valid date");
export const teamEntrySchema = z.object({
  id: z.string().min(1).max(200).optional(),
  kind: z.enum(["birthday", "leave", "travel"]),
  name: z.string().trim().min(1, "Enter a name").max(150),
  start: date,
  end: date,
  note: z.string().trim().max(1000),
  location: z.string().trim().max(250),
  ownerId: z.string().uuid().optional(),
}).refine((v) => v.end >= v.start, { message: "End date must be on or after start date", path: ["end"] })
  .refine((v) => (Date.parse(v.end) - Date.parse(v.start)) / 86400000 <= 365, { message: "Choose a range of up to one year", path: ["end"] });
export type TeamEntryInput = z.infer<typeof teamEntrySchema>;