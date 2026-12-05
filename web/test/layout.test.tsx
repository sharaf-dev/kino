import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import RootLayout, { metadata } from "../app/layout";

test("renders the Kino document around its page content", () => {
  const markup = renderToStaticMarkup(
    <RootLayout>
      <main>Company setup</main>
    </RootLayout>,
  );
  const document = new DOMParser().parseFromString(markup, "text/html");

  expect(metadata.title).toBe("Kino");
  expect(document.documentElement.lang).toBe("en");
  expect(document.querySelector("main")?.textContent).toBe("Company setup");
});
