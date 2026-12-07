import AdminNavLink from "@/components/AdminNavLink";
import { CANONICAL_ORIGIN } from "@/lib/canonical-origin";
import { ADMIN_SECTIONS } from "@/lib/admin-nav";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

function Card({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <AdminNavLink
      href={href}
      className="group flex flex-col rounded-xl border border-[var(--gold-light)] bg-[#FFFDFC] p-5 transition hover:border-[var(--gold)]"
    >
      <span className="font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)]">{title}</span>
      <span className="mt-2 text-sm leading-6 text-stone-600">{detail}</span>
    </AdminNavLink>
  );
}

export default function AdminSettingsPage() {
  const section = ADMIN_SECTIONS.find((item) => item.href === "/admin/settings");
  const children = section?.children ?? [];
  const catalog = section?.catalog ?? [];
  const groups = ["Partners", "Website text", "More"];

  return (
    <>
      <header>
        <PageHeader eyebrow="White Glove admin" title="Settings" description="Access, connections, passwords, and money." />
      </header>

      <section className="mt-8">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {children.map((item) => (
            <li key={item.href}>
              <Card href={item.href} title={item.label} detail={item.blurb} />
            </li>
          ))}
        </ul>
      </section>

      {groups.map((group) => {
        const items = catalog.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="mt-10">
            <h2 className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">{group}</h2>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <li key={item.href}>
                  <Card href={item.href} title={item.label} detail={item.blurb} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <p className="mt-10 text-sm text-stone-500">
        <a href={CANONICAL_ORIGIN} className="underline decoration-[var(--gold)] underline-offset-4">
          View site
        </a>
      </p>
    </>
  );
}
