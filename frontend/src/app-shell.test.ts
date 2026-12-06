/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import html from "../index.html?raw";

describe("index.html", () => {
  it("is Hungarian", () => {
    expect(html).toMatch(/<html[^>]*\slang="hu"/);
    expect(html).toContain("<title>Étkezésterv</title>");
  });
});
