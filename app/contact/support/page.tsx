import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import SupportForm from "@/components/SupportForm";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";

/** The website twin of the app's Settings → Contact support (POST /api/support). */
export async function generateMetadata() {
  const brand = await currentBrand();
  return pageMetadata({
    brand,
    title: "Contact support — White Glove Itineraries",
    description: "Tell us something is broken, share an idea or your opinion, and attach a photo if it helps.",
    path: "/contact/support",
  });
}

export default async function SupportPage() {
  return (
    <main className="min-h-screen bg-[var(--cream)]">
      <Navbar />
      <section className="wg-page-hero border-b border-[var(--gold-light)] px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-[family-name:var(--font-display)] text-4xl leading-tight text-[var(--navy)] sm:text-5xl">Contact support</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">Tell us something is broken, share an idea or your opinion. Attach a photo if it helps.</p>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-5 py-10 sm:px-8">
        <SupportForm />
        <p className="mt-6 text-xs leading-6 text-stone-500">We keep your message, any photo, and the browser details you choose to include only to answer you, and delete them after 180 days.</p>
      </section>
      <Footer />
    </main>
  );
}
