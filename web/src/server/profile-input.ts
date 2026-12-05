import { z } from "zod";
import { profileInputSchema } from "../workspace/profile-validation";

export const createCompanySchema = profileInputSchema.extend({
  id: z.string().trim().uuid("Provide a new company ID."),
});

export const editCompanySchema = profileInputSchema.extend({
  version: z.number().int().positive().safe(),
});
