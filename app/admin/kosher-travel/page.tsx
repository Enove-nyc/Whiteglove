import AdminNavLink from "@/components/AdminNavLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { currentAdmin } from "@/lib/admin-current";
import { ADMIN_SECTIONS } from "@/lib/admin-nav";
import { canOpen } from "@/lib/admin-permissions";
import { KOSHER_SITE_PREFIX } from "@/lib/kosher-site-archive";

export const dynamic = "force-dynamic";

const GROUPS = ["Review", "Pages", "Directory", "Promotions", "Partners", "Website text", "More"];

/**
 * The closed Kosher Travel catalog, one door. The routes and the data stay.
 * The daily menu does not list them.
 */
export default async function ArchivePage() {
  const { areas } = await currentAdmin();
  const section = ADMIN_SECTIONS.find((item) => item.href === "/admin/kosher-travel");
  const catalog = (section?.catalog ?? []).filter((item) => canOpen(areas, item.href));

  return (
    <div className="pb-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          eyebrow="White Glove admin"
          title="Archive"
          description="The closed Kosher Travel catalog. Nothing here is on the public site."
        />
        <a
          href={KOSHER_SITE_PREFIX}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4"
        >
          Kosher Travel site
        </a>
      </header>

      {GROUPS.map((group) => {
        const items = catalog.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="mt-8">
            <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">{group}</h2>
            <ul className="mt-3 divide-y divide-[var(--cream-deep)] overflow-hidden rounded-xl border border-[var(--gold-light)] bg-[#FFFDFC]">
              {items.map((item) => (
                <li key={item.href}>
                  <AdminNavLink href={item.href} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm hover:bg-[var(--cream-deep)]">
                    <span className="font-semibold text-[var(--navy)]">{item.label}</span>
                    <span className="hidden text-stone-500 sm:inline">{item.blurb}</span>
                  </AdminNavLink>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
