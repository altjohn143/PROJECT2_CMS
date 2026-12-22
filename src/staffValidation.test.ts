import { expect, it } from "vitest";
import { validateStaff } from "./staffValidation";

function check(role = "editor", desks = ["news"], name = "  María   Li ", email = " m.li+news@staff.example.ph ") {
  const form = new FormData();
  form.set("name", name);
  form.set("email", email);
  form.set("role", role);
  desks.forEach(id => form.append("desks", id));
  return validateStaff(form, [{ _id: "news" }]);
}

it("normalizes names and accepts custom Workspace domains", () => {
  expect(check()).toEqual({
    data: { name: "María Li", email: "m.li+news@staff.example.ph", role: "editor", desks: ["news"] },
    errors: {},
  });
});

it.each(["", "  ", "unknown"])("rejects missing or invalid fields including role '%s'", role => {
  expect(check(role, [], "  ", " ").errors).toMatchObject({
    name: expect.any(String), email: expect.any(String), role: expect.any(String),
  });
});

it("rejects malformed addresses and invalid names", () => {
  expect(check("admin", [], "123", "a@@example.org").errors).toMatchObject({
    name: expect.any(String), email: expect.any(String),
  });
});

it.each(["layout", "editor"])("requires a desk for %s", role => {
  expect(check(role, []).errors.desks).toBeTruthy();
  expect(check(role).errors).toEqual({});
});

it.each(["management", "admin"])("allows no desks for %s but checks selections", role => {
  expect(check(role, []).errors).toEqual({});
  expect(check(role, ["unknown"]).errors.desks).toBeTruthy();
  expect(check(role, ["news", "news"]).errors.desks).toBeTruthy();
});
