import { z } from "zod";

// HTML email input syntax for a single address.
const emailPattern = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export const profileInputSchema = z.object({
  name: z.string({ required_error: "Enter a company name." })
    .trim()
    .min(1, "Enter a company name.")
    .max(120, "Use at most 120 characters."),
  contactName: z.string({ required_error: "Enter a full name." })
    .trim()
    .min(1, "Enter a full name.")
    .max(120, "Use at most 120 characters."),
  email: z.string()
    .trim()
    .max(254, "Use at most 254 characters.")
    .refine((value) => value === "" || emailPattern.test(value), "Enter one valid email address.")
    .nullable()
    .transform((value) => value || null),
  phone: z.string()
    .trim()
    .max(40, "Use at most 40 characters.")
    .nullable()
    .transform((value) => value || null),
});
