import { z } from "zod";

const emailFormat = z.string().email();
export type StaffErrors = Partial<Record<"name" | "email" | "role" | "desks", string>>;

export function validateStaff(form: FormData, available: { _id: string }[]) {
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(form.get("email") ?? "").trim();
  const role = String(form.get("role") ?? "");
  const desks = form.getAll("desks").map(String);
  const errors: StaffErrors = {};

  if (!name) errors.name = "Enter a full name.";
  else if (name.length < 2 || name.length > 120 || !/\p{L}/u.test(name))
    errors.name = "Use 2–120 characters and include a letter.";
  if (!email) errors.email = "Enter a Google email address.";
  else if (!emailFormat.safeParse(email).success)
    errors.email = "Enter a valid email address, such as name@example.org.";
  if (!["editor", "layout", "management", "admin"].includes(role))
    errors.role = "Select a valid account role.";
  if (["editor", "layout"].includes(role) && !desks.length)
    errors.desks = "Select at least one desk for this role.";
  else if (desks.length > 20) errors.desks = "Select up to 20 desks.";
  else if (new Set(desks).size !== desks.length || desks.some(id => !available.some(d => d._id === id)))
    errors.desks = "Choose distinct desks from the list.";

  return { data: { name, email, role, desks }, errors };
}
