import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import LoginPage from "./page";

test("renders a plain POST form and keeps an allowlisted return path", async () => {
  const page = await LoginPage({ searchParams: Promise.resolve({ returnTo: "/company-setup", error: "credentials" }) });
  const { container } = render(page);
  expect(screen.getByRole("heading", { name: "Sign in to Kino" })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("The username or password was incorrect.");
  expect(screen.getByLabelText("Username")).toHaveAttribute("autocomplete", "username");
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  const form = screen.getByRole("button", { name: "Sign in" }).closest("form");
  expect(form).toHaveAttribute("action", "/api/auth/login");
  expect(form).toHaveAttribute("method", "post");
  expect(container.querySelector('input[name="returnTo"]')).toHaveValue("/company-setup");
});

test("uses the default return path and ignores unknown error text", async () => {
  const page = await LoginPage({
    searchParams: Promise.resolve({ returnTo: "https://other.example", error: "fake error text" }),
  });
  const { container } = render(page);
  expect(container.querySelector('input[name="returnTo"]')).toHaveValue("/month-end-review");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
