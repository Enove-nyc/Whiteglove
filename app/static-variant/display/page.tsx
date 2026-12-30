import DisplaySettings from "@/components/DisplaySettings";
import LanguageSwitch from "@/components/LanguageSwitch";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export const metadata = { title: "Display", robots: { index: false, follow: false } };

/** Prerendered twin of /display for signed-out visitors on White Glove Itineraries. */
export default function DisplayVariantPage() {
  return (
    <>
      <Navbar brand="itineraries" />
      <main id="main-content" className="mx-auto w-full max-w-xl px-5 py-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <h1 className="font-[family-name:var(--font-display)] text-4xl text-[var(--navy)]">Display</h1>
          <LanguageSwitch />
        </div>
        <DisplaySettings />
      </main>
      <Footer />
    </>
  );
}
