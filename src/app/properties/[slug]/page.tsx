import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAllSlugs, getPropertyBySlug, getRelated } from "@/lib/properties";
import { Gallery } from "@/components/Gallery";
import { InquiryForm } from "@/components/InquiryForm";
import { Price } from "@/components/Price";
import { PropertyCard } from "@/components/PropertyCard";
import { Reveal } from "@/components/Reveal";
import {
  BedIcon,
  BathIcon,
  PinIcon,
  CheckIcon,
  ArrowIcon,
  KeyIcon,
  SparkleIcon,
  BellIcon,
  StarIcon,
  TagIcon,
  CalendarIcon,
  ShieldIcon,
} from "@/components/icons";
import { SITE } from "@/lib/site";
import { T } from "@/lib/i18n";
import { Map } from "@/components/Map";
import { coordFor } from "@/lib/geo";
import { RATE_KINDS, rateOf } from "@/lib/rates";
import { BASE_URL, resolveSeo, toMetadata, villaSeoDefaults } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";

const RATE_LABEL = { daily: "filters.rateDaily", monthly: "filters.rateMonthly", yearly: "filters.rateYearly" } as const;

export function generateStaticParams() {
  return getAllSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = getPropertyBySlug(slug);
  if (!p) return { title: "Villa not found" };
  const path = `/properties/${slug}`;
  return toMetadata(path, resolveSeo(path, villaSeoDefaults(p)));
}

export default async function PropertyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = getPropertyBySlug(slug);
  if (!p) notFound();
  const related = getRelated(p, 3);

  const facts = [
    p.bedrooms != null && { icon: BedIcon, label: "detail.bedrooms" as const, value: p.bedrooms },
    p.bathrooms != null && { icon: BathIcon, label: "detail.bathrooms" as const, value: p.bathrooms },
    { icon: PinIcon, label: "detail.area" as const, value: p.area },
    { icon: CheckIcon, label: "detail.type" as const, value: p.type },
  ].filter(Boolean) as {
    icon: typeof BedIcon;
    label: "detail.bedrooms" | "detail.bathrooms" | "detail.area" | "detail.type";
    value: string | number;
  }[];

  const primary = rateOf(p);
  const allRates = RATE_KINDS.map((k) => rateOf(p, k)).filter((r) => r !== null);

  const descParas = p.description ? p.description.split("\n\n").filter(Boolean) : [];
  const [lat, lng] = coordFor(p);

  const services = [
    { icon: KeyIcon, k: "detail.svc1" as const },
    { icon: SparkleIcon, k: "detail.svc2" as const },
    { icon: CheckIcon, k: "detail.svc3" as const },
    { icon: StarIcon, k: "detail.svc4" as const },
    { icon: BellIcon, k: "detail.svc5" as const },
    { icon: CalendarIcon, k: "detail.svc6" as const },
  ];
  const goodToKnow = [
    { icon: TagIcon, t: "detail.g1t" as const, d: "detail.g1d" as const },
    { icon: PinIcon, t: "detail.g2t" as const, d: "detail.g2d" as const },
    { icon: CalendarIcon, t: "detail.g3t" as const, d: "detail.g3d" as const },
    { icon: ShieldIcon, t: "detail.g4t" as const, d: "detail.g4d" as const },
  ];

  return (
    <>
      <JsonLd
        data={{
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Villas", item: `${BASE_URL}/properties` },
            { "@type": "ListItem", position: 2, name: p.name, item: `${BASE_URL}/properties/${p.slug}` },
          ],
        }}
      />
      <div className="container-x pt-28 lg:pt-36">
        {/* breadcrumb + title */}
        <Reveal>
          <nav className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Link href="/" className="hover:text-ink"><T k="detail.home" /></Link>
            <span>/</span>
            <Link href="/properties" className="hover:text-ink"><T k="detail.villas" /></Link>
            <span>/</span>
            <Link href={`/properties?area=${encodeURIComponent(p.area)}`} className="hover:text-ink">{p.area}</Link>
          </nav>
          <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="max-w-3xl font-display text-4xl tracking-tight lg:text-6xl">{p.name}</h1>
              <p className="mt-3 flex items-center gap-2 text-muted">
                <PinIcon className="h-4 w-4" /> {p.address || `${p.area}, Bali`}
              </p>
            </div>
            <div className="shrink-0 lg:text-right">
              {primary && <span className="mr-2 text-sm text-muted"><T k="common.from" /></span>}
              <Price idr={primary?.amount ?? null} period={primary?.kind} className="font-display text-3xl text-ink" suffixClassName="text-sm" />
            </div>
          </div>
        </Reveal>

        {/* gallery */}
        <Reveal delay={0.05}>
          <Gallery images={p.images} name={p.name} />
        </Reveal>

        {/* body grid */}
        <div className="grid gap-12 py-14 lg:grid-cols-12 lg:py-20">
          <div className="lg:col-span-7">
            {/* key facts */}
            <div className="grid grid-cols-2 gap-4 border-b border-ink/10 pb-10 sm:grid-cols-4">
              {facts.map((f) => (
                <div key={f.label}>
                  <f.icon className="h-6 w-6 text-muted" />
                  <p className="mt-3 font-display text-2xl text-ink">{f.value}</p>
                  <p className="text-sm text-muted"><T k={f.label} /></p>
                </div>
              ))}
            </div>

            {/* description — always shown, with a graceful fallback when we have no copy */}
            <div className="border-b border-ink/10 py-10">
              <h2 className="mb-5 font-display text-3xl"><T k="detail.about" /></h2>
              <div className="space-y-4 leading-relaxed text-ink-soft">
                {descParas.length > 0 ? (
                  descParas.map((para, i) => <p key={i}>{para}</p>)
                ) : (
                  <p><T k="detail.aboutFallback" vars={{ area: p.area }} /></p>
                )}
              </div>
            </div>

            {/* features */}
            {p.features.length > 0 && (
              <div className="border-b border-ink/10 py-10">
                <h2 className="mb-6 font-display text-3xl"><T k="detail.features" /></h2>
                <ul className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-center gap-2.5 text-sm">
                      <CheckIcon className="h-4 w-4 shrink-0 text-ink" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* concierge & extras */}
            <div className="border-b border-ink/10 py-10">
              <h2 className="font-display text-3xl"><T k="detail.svc" /></h2>
              <p className="mb-6 mt-2 text-sm text-muted"><T k="detail.svcNote" /></p>
              <ul className="grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
                {services.map((s) => (
                  <li key={s.k} className="flex items-center gap-3 text-sm">
                    <s.icon className="h-5 w-5 shrink-0 text-ink" />
                    <T k={s.k} />
                  </li>
                ))}
              </ul>
            </div>

            {/* good to know */}
            <div className="border-b border-ink/10 py-10">
              <h2 className="mb-6 font-display text-3xl"><T k="detail.good" /></h2>
              <div className="grid gap-px border border-ink/10 bg-ink/10 sm:grid-cols-2">
                {goodToKnow.map((g) => (
                  <div key={g.t} className="bg-cream p-5">
                    <g.icon className="h-6 w-6 text-ink" />
                    <h3 className="mt-3 font-display text-lg"><T k={g.t} /></h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted"><T k={g.d} /></p>
                  </div>
                ))}
              </div>
            </div>

            {/* location */}
            <div className="py-10">
              <h2 className="mb-2 font-display text-3xl"><T k="detail.location" /></h2>
              <p className="mb-6 flex items-center gap-2 text-sm text-muted">
                <PinIcon className="h-4 w-4 shrink-0" />
                <T k="detail.locationNote" vars={{ area: p.area }} />
              </p>
              <Map
                markers={[{ lat, lng, label: p.name }]}
                center={[lat, lng]}
                zoom={14}
                circle
                className="h-[55vh] min-h-[340px] w-full border border-ink/10"
              />
            </div>
          </div>

          {/* sticky enquiry */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <div className="rounded-none border border-sand-200 bg-cream p-6 shadow-xl shadow-ink/5">
                <div className="mb-5 flex items-baseline justify-between">
                  <div>
                    {primary && <span className="mr-2 text-sm text-muted"><T k="common.from" /></span>}
                    <Price idr={primary?.amount ?? null} period={primary?.kind} className="font-display text-2xl text-ink" suffixClassName="text-xs" />
                  </div>
                  <span className="rounded-none bg-sand px-3 py-1 text-xs font-medium">{p.type}</span>
                </div>
                {allRates.length > 1 && (
                  <dl className="mb-5 grid grid-cols-3 gap-px border border-ink/10 bg-ink/10 text-center">
                    {allRates.map((r) => (
                      <div key={r.kind} className="bg-cream px-2 py-3">
                        <dt className="text-[10px] uppercase tracking-[0.14em] text-muted"><T k={RATE_LABEL[r.kind]} /></dt>
                        <dd className="mt-1 text-sm font-medium text-ink">
                          <Price idr={r.amount} period={r.kind} suffixClassName="hidden" />
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                <InquiryForm
                  propertyName={p.name}
                  propertySlug={p.slug}
                  airbnbUrl={p.url?.includes("airbnb.com/rooms") ? p.url : undefined}
                />
                <p className="mt-4 text-center text-xs text-muted">
                  <T k="detail.call" vars={{phone: SITE.phoneOffice}} />
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* related */}
      {related.length > 0 && (
        <section className="bg-cream">
          <div className="container-x py-16 lg:py-24">
            <div className="mb-10 flex items-end justify-between">
              <h2 className="font-display text-3xl tracking-tight lg:text-4xl"><T k="detail.also" /></h2>
              <Link href="/properties" className="group inline-flex items-center gap-2 text-sm font-medium">
                <T k="detail.all" /> <ArrowIcon className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((r) => (
                <PropertyCard key={r.slug} p={r} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
