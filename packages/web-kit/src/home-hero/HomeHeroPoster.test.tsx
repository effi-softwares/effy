import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HomeHeroPoster, HomeHeroPosterSkeleton, type HomeHeroPosterSlide } from "./index";

const slide: HomeHeroPosterSlide = {
  eyebrow: "This week", headline: "Fresh fruit, picked this morning", supporting: "From local growers", button: "Shop fruit",
  ground: "#047857", ink: "light", glyph: "apple", picture: null,
};

describe("HomeHeroPoster (126)", () => {
  it("says the slide's words in reading order, the button leading where it says", () => {
    render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={slide} href="/aisles/fruit" />);
    expect(screen.getByRole("heading", { name: slide.headline })).toBeInTheDocument();
    expect(screen.getByText("This week")).toBeInTheDocument();
    expect(screen.getByText("From local growers")).toBeInTheDocument();
    expect(screen.getByTestId("home-hero-button")).toHaveAttribute("href", "/aisles/fruit");
  });

  it("puts the colour under everything and the chosen ink on the words", () => {
    render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={{ ...slide, ground: "#F59E0B", ink: "dark" }} />);
    expect(screen.getByTestId("home-hero-poster").style.background).toBe("rgb(245, 158, 11)");
    expect(screen.getByRole("heading").style.color).toBe("rgb(9, 9, 11)");
  });

  it("⚠ the headline breaks between words only, three lines at most", () => {
    render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={slide} />);
    const h = screen.getByRole("heading");
    expect(h.style.wordBreak).toBe("normal");
    expect(h.style.overflowWrap).toBe("normal");
    expect(h.style.getPropertyValue("-webkit-line-clamp")).toBe("3");
  });

  it("draws the glyph without a picture, and the picture's copies with one", () => {
    const { rerender } = render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={slide} />);
    expect(screen.getByTestId("home-hero-glyph")).toContainElement(screen.getByTestId("glyph-icon"));
    rerender(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={{ ...slide, picture: { url: "https://media.example.test/promotions/home-hero-s/a.png", widths: [160, 320], width: 1000, height: 800 } }} />);
    const img = screen.getByTestId("home-hero-picture");
    expect(img).toHaveAttribute("srcset", expect.stringContaining("renditions/promotions/home-hero-s/a/w320.webp 320w"));
  });

  it("no destination, no button; the phone preview shows effy. or the address and the search", () => {
    const { rerender } = render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={{ ...slide, button: null }} size="phone" />);
    expect(screen.queryByText("Shop fruit")).toBeNull();
    expect(screen.getByText("effy.")).toBeInTheDocument();
    expect(screen.getByText("Search groceries and more")).toBeInTheDocument();
    rerender(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={slide} size="phone" place="12 Smith St" />);
    expect(screen.getByText("12 Smith St")).toBeInTheDocument();
  });

  it("⚠ draws nothing where the picture goes until it has loaded, then fades it in (never a placeholder square)", () => {
    render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={{ ...slide, picture: { url: "https://media.example.test/promotions/home-hero-s/a.png", widths: [], width: 1000, height: 1000 } }} />)
    const img = screen.getByTestId("home-hero-picture")
    expect(img.style.opacity).toBe("0")
    expect(img).toHaveAttribute("data-state", "waiting")
    fireEvent.load(img)
    expect(img.style.opacity).toBe("1")
    expect(img.style.transform).toBe("none")
  })

  it("draws the picture under the words, at its full size whatever the page's image rules", () => {
    render(<HomeHeroPoster glyph={<svg data-testid="glyph-icon" />} slide={{ ...slide, picture: { url: "https://media.example.test/p/a.png", widths: [], width: 1000, height: 1000 } }} size="phone" />)
    const picture = screen.getByTestId("home-hero-picture")
    expect(picture.style.zIndex).toBe("-1")
    expect(picture.style.maxWidth).toBe("none")
  })

  it("the skeleton is the poster's own shape", () => {
    render(<HomeHeroPosterSkeleton />);
    expect(screen.getByTestId("home-hero-skeleton").querySelectorAll(".ef-bone").length).toBe(5);
  });

  it("never imports the category icon set: it would ship every icon in the website's Home first load", () => {
    const source = readFileSync(join(__dirname, "HomeHeroPoster.tsx"), "utf8");
    expect(source).not.toMatch(/from ["'][^"']*category-icon["']/);
  });
});
