import { memo } from "react";
import { Hero } from "./Hero";
import { About } from "./About";
import { Macintosh } from "./Macintosh";
import { Work } from "./Work";
import { Other } from "./Other";
import { BitsAndPieces } from "./BitsAndPieces";
import { Photos } from "./Photos";
import { WallSection } from "../wall/DoodleWall";
import { SectionTransition } from "./SectionTransition";
import { Keypad } from "./Keypad";
import { Footer } from "./Footer";

export const PortfolioSections = memo(function PortfolioSections() {
  return (
    <main
      style={{
        position: "relative",
        zIndex: 10,
        pointerEvents: "none",
      }}
    >
      <Hero />
      <About />
      <Macintosh />
      <Work />
      <Other />
      <BitsAndPieces />
      <Photos />
      <WallSection />
      <SectionTransition />
      <Keypad />
      <Footer />
    </main>
  );
});
